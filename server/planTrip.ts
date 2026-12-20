import { assessFog, NEAR_STATION_KM, READING_MAX_AGE_MIN, SAME_HOUR_H, type PlaceReading } from "../shared/fogRules";
import { cityName } from "../shared/cities";
import { byDistance, cumulativeKm, distanceKm, pointAtKm, thinLine } from "../shared/geo";
import { STATIONS } from "../shared/stations";
import type { Words } from "../shared/lang";
import { addHours, addMs, hoursBetween } from "../shared/time";
import type {
  DepartureOption,
  LonLat,
  Place,
  PointForecast,
  Reading,
  RiskSummary,
  Route,
  Station,
  Stretch,
  TripPlan,
  TripRequest,
} from "../shared/types";
import { UserError, type Providers } from "./providers";
import { stopsAlong } from "./stops";

const STRETCH_KM = 20;
const MAX_TRIP_KM = 1000;
/** Closer than this, two places are the same place. */
const SAME_PLACE_KM = 1;
export const LATER_HOURS = 6;
export const MAX_LEAD_H = 16;
/** A day-earlier reading may be this far from the exact time. Offices report every 3 hours. */
const DAY_EARLIER_SLACK_H = { airport: SAME_HOUR_H, office: 1.5 };

const HOUR_MS = 3_600_000;

export interface RoadSection {
  fromKm: number;
  toKm: number;
  mid: LonLat;
}

export function splitRoad(geometry: LonLat[]): RoadSection[] {
  const cumulative = cumulativeKm(geometry);
  const total = cumulative[cumulative.length - 1]!;
  const count = Math.max(1, Math.round(total / STRETCH_KM));
  return Array.from({ length: count }, (_, i) => {
    const fromKm = (total * i) / count;
    const toKm = (total * (i + 1)) / count;
    return { fromKm, toKm, mid: pointAtKm(geometry, cumulative, (fromKm + toKm) / 2) };
  });
}

export function parseTripRequest(body: unknown, now: string): TripRequest {
  const input = (body ?? {}) as Record<string, unknown>;
  const origin = parsePlace(input.origin, { en: "start", hi: "शुरुआत की जगह" });
  const destination = parsePlace(input.destination, { en: "destination", hi: "मंज़िल" });
  const via = Array.isArray(input.via) ? input.via.slice(0, 3).map((p) => parsePlace(p, { en: "stop", hi: "रास्ते की जगह" })) : [];
  const stops = [origin, ...via, destination];
  for (const [i, place] of stops.slice(1).entries()) {
    const before = stops[i]!;
    if (distanceKm([before.lon, before.lat], [place.lon, place.lat]) >= SAME_PLACE_KM) continue;
    throw new UserError(
      via.length > 0
        ? {
            en: `${cityName(place.name, "en")} is in your trip twice in a row. Remove one of them.`,
            hi: `${cityName(place.name, "hi")} आपके सफ़र में लगातार दो बार है। एक को हटाएँ।`,
          }
        : {
            en: "You start and end at the same place. Choose a different destination.",
            hi: "शुरुआत और मंज़िल एक ही जगह है। दूसरी मंज़िल चुनें।",
          },
    );
  }
  return { origin, destination, via, departAt: parseDeparture(input.departAt, now) };
}

export function parseDeparture(value: unknown, now: string): string {
  const departMs = typeof value === "string" ? Date.parse(value) : Number.NaN;
  if (!Number.isFinite(departMs)) throw new UserError({ en: "Choose when you want to leave.", hi: "निकलने का समय चुनें।" });
  const departAt = new Date(departMs).toISOString();
  const lead = hoursBetween(now, departAt);
  if (lead < -0.5) throw new UserError({ en: "That time has already passed. Choose a later one.", hi: "यह समय निकल चुका है। बाद का समय चुनें।" });
  if (lead > MAX_LEAD_H) {
    throw new UserError({
      en: `We can only look ${MAX_LEAD_H} hours ahead. Check again closer to the trip.`,
      hi: `हम सिर्फ़ ${MAX_LEAD_H} घंटे आगे तक देख सकते हैं। सफ़र के करीब आने पर दोबारा जाँचें।`,
    });
  }
  return departAt;
}

function parsePlace(value: unknown, label: Words): Place {
  const place = (value ?? {}) as Record<string, unknown>;
  const lat = Number(place.lat);
  const lon = Number(place.lon);
  if (typeof place.name !== "string" || !place.name.trim() || !Number.isFinite(lat) || !Number.isFinite(lon)) {
    throw new UserError({ en: `Choose a ${label.en} from the list.`, hi: `सूची से ${label.hi} चुनें।` });
  }
  if (lat < 6 || lat > 37.5 || lon < 68 || lon > 98) {
    throw new UserError({ en: "We only cover road trips in India.", hi: "हम सिर्फ़ भारत के अंदर के सफ़र जाँचते हैं।" });
  }
  return { name: place.name.trim().slice(0, 80), lat, lon };
}

export async function planTrip(request: TripRequest, providers: Providers, now: string): Promise<TripPlan> {
  const points = [request.origin, ...(request.via ?? []), request.destination];
  const [route, readings] = await Promise.all([
    providers.route(points),
    // Without readings the plan still works; affected stretches say "not sure".
    providers.readings().catch(() => [] as Reading[]),
  ]);
  if (route.distanceKm > MAX_TRIP_KM) {
    throw new UserError(
      { en: `That trip is over ${MAX_TRIP_KM} km. Try it one day at a time.`, hi: `यह सफ़र ${MAX_TRIP_KM} किमी से लंबा है। एक बार में एक दिन का सफ़र जाँचें।` },
      422,
    );
  }
  const sections = splitRoad(route.geometry);
  const forecasts = await providers.forecast(sections.map((s) => s.mid)).catch((error) => {
    console.warn("Planning without a forecast:", (error as Error).message);
    return sections.map(() => null);
  });
  return { ...buildPlan({ route, sections, forecasts, readings, departAt: request.departAt, now }), stops: stopsAlong(route.geometry) };
}

interface PlanInputs {
  route: Route;
  sections: RoadSection[];
  forecasts: (PointForecast | null)[];
  readings: Reading[];
  departAt: string;
  now: string;
  stations?: Station[];
}

/** Everything after the network calls, so the live planner, trip watch and replay share it. */
export function buildPlan(inputs: PlanInputs): TripPlan {
  const { route, sections, forecasts, departAt, now } = inputs;
  // The replay must not see readings from its own future.
  const known = inputs.readings.filter((r) => r.observedAt <= now);
  const byStation = new Map<string, Reading[]>();
  for (const r of known) {
    const list = byStation.get(r.stationId);
    if (list) list.push(r);
    else byStation.set(r.stationId, [r]);
  }
  const stations = (inputs.stations ?? STATIONS).filter((s) => byStation.has(s.id));
  const around = sections.map((section) => {
    const sorted = byDistance(stations, section.mid);
    return { nearest: sorted[0] ?? null, near: sorted.filter((s) => s.km <= NEAR_STATION_KM).map((s) => s.station) };
  });
  /** The closest place that has the reading we need. Many weather offices stay silent overnight. */
  const firstWith = (near: Station[], find: (readings: Reading[], station: Station) => Reading | null): PlaceReading | null => {
    for (const station of near) {
      const found = find(byStation.get(station.id)!, station);
      if (found) return { ...found, place: { city: station.city, kind: station.kind } };
    }
    return null;
  };
  const latest = around.map(({ near }) =>
    firstWith(near, (readings) => {
      const last = newest(readings);
      return last && hoursBetween(last.observedAt, now) * 60 <= READING_MAX_AGE_MIN ? last : null;
    }),
  );

  const optionAt = (hours: number): DepartureOption => {
    const leave = addHours(departAt, hours);
    const stretches = sections.map((section, index): Stretch => {
      const share = (section.fromKm + section.toKm) / 2 / sections[sections.length - 1]!.toKm;
      const arriveAt = addMs(leave, share * route.durationMin * 60_000);
      const { nearest, near } = around[index]!;
      const forecast = forecastAt(forecasts[index] ?? null, arriveAt);
      const result = assessFog({
        now,
        arriveAt,
        stationDistanceKm: nearest?.km ?? null,
        latestReading: latest[index]!,
        dayEarlier: firstWith(near, (readings, station) => lowestAround(readings, addHours(arriveAt, -24), DAY_EARLIER_SLACK_H[station.kind])),
        forecastVisibilityM: forecast.visibilityM,
        forecastHumidityPct: forecast.humidityPct,
      });
      return {
        index,
        fromKm: Math.round(section.fromKm),
        toKm: Math.round(section.toKm),
        mid: { lat: round(section.mid[1]), lon: round(section.mid[0]) },
        arriveAt,
        ...result,
        nearestStation: nearest ? { id: nearest.station.id, city: nearest.station.city, distanceKm: Math.round(nearest.km) } : null,
      };
    });
    return { departAt: leave, stretches, summary: summarise(stretches) };
  };

  const options = Array.from({ length: LATER_HOURS + 1 }, (_, h) => optionAt(h));
  const requested = options[0]!;
  const forecastMissingKm = requested.stretches.reduce((sum, s, i) => (forecasts[i] ? sum : sum + s.toKm - s.fromKm), 0);
  return {
    distanceKm: Math.round(route.distanceKm),
    durationMin: Math.round(route.durationMin),
    geometry: thinLine(route.geometry, 0.25),
    routeProvider: route.provider,
    stretches: requested.stretches,
    summary: requested.summary,
    options,
    // With part of the forecast missing, a later time can look better only because we know less.
    suggestion: forecastMissingKm > 0 ? null : suggest(options),
    stops: [],
    forecastMissingKm,
    dataUpdatedAt: newest(known)?.observedAt ?? null,
    plannedAt: now,
  };
}

/** Fewest "likely" km, then fewest "possible" km, then the earliest. */
export function suggest(options: DepartureOption[]): TripPlan["suggestion"] {
  const requested = options[0]!;
  let best = requested;
  for (const option of options) {
    const { highKm, possibleKm } = option.summary;
    if (highKm < best.summary.highKm || (highKm === best.summary.highKm && possibleKm < best.summary.possibleKm)) best = option;
  }
  if (best === requested) return null;
  return { departAt: best.departAt, highKm: best.summary.highKm, possibleKm: best.summary.possibleKm };
}

function summarise(stretches: Stretch[]): RiskSummary {
  const km = (level: Stretch["level"]) =>
    stretches.filter((s) => s.level === level).reduce((sum, s) => sum + s.toKm - s.fromKm, 0);
  return { highKm: km("HIGH"), possibleKm: km("POSSIBLE"), notSureKm: km("NOT_SURE"), noSignsKm: km("NO_SIGNS") };
}

function newest(readings: Reading[]): Reading | null {
  return readings.reduce<Reading | null>((a, b) => (!a || b.observedAt > a.observedAt ? b : a), null);
}

/** Lowest reading near a past moment, or null if nothing was reported around then. */
function lowestAround(readings: Reading[], at: string, slackH: number): Reading | null {
  const close = readings.filter((r) => Math.abs(hoursBetween(r.observedAt, at)) <= slackH);
  return close.reduce<Reading | null>((a, b) => (!a || b.visibilityM < a.visibilityM ? b : a), null);
}

/** The worse of the forecast hours either side of a moment, or nulls when either is missing. */
function forecastAt(forecast: PointForecast | null, at: string) {
  const around = (forecast?.times ?? []).flatMap((t, i) => (Math.abs(Date.parse(t) - Date.parse(at)) < HOUR_MS ? [i] : []));
  const worst = (values: (number | null)[] | undefined, pick: (...n: number[]) => number) => {
    const found = around.map((i) => values?.[i] ?? null);
    return found.length === 0 || found.includes(null) ? null : pick(...(found as number[]));
  };
  return { visibilityM: worst(forecast?.visibilityM, Math.min), humidityPct: worst(forecast?.humidityPct, Math.max) };
}

const round = (n: number) => Number(n.toFixed(4));
