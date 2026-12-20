import { assessFog } from "../shared/fogRules";
import { cumulativeKm, distanceKm, nearestStation, pointAtKm, thinLine } from "../shared/geo";
import { STATIONS } from "../shared/stations";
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

const STRETCH_KM = 20;
const MAX_TRIP_KM = 1000;
/** Closer than this, two places are the same place. */
const SAME_PLACE_KM = 1;
export const LATER_HOURS = 6;
export const MAX_LEAD_H = 16;
/** A "same hour last night" reading may be this far from the exact time. */
const SAME_HOUR_SLACK_H = 0.75;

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
  const origin = parsePlace(input.origin, "start");
  const destination = parsePlace(input.destination, "destination");
  const via = Array.isArray(input.via) ? input.via.slice(0, 3).map((p) => parsePlace(p, "stop")) : [];
  const stops = [origin, ...via, destination];
  for (const [i, place] of stops.slice(1).entries()) {
    const before = stops[i]!;
    if (distanceKm([before.lon, before.lat], [place.lon, place.lat]) >= SAME_PLACE_KM) continue;
    throw new UserError(
      via.length > 0 ? `${place.name} is in your trip twice in a row. Remove one of them.` : "You start and end at the same place. Choose a different destination.",
    );
  }
  const departMs = typeof input.departAt === "string" ? Date.parse(input.departAt) : Number.NaN;
  if (!Number.isFinite(departMs)) throw new UserError("Choose when you want to leave.");
  const departAt = new Date(departMs).toISOString();
  const lead = hoursBetween(now, departAt);
  if (lead < -0.5) throw new UserError("That time has already passed. Choose a later one.");
  if (lead > MAX_LEAD_H) throw new UserError(`We can only look ${MAX_LEAD_H} hours ahead. Check again closer to the trip.`);
  return { origin, destination, via, departAt };
}

function parsePlace(value: unknown, label: string): Place {
  const place = (value ?? {}) as Record<string, unknown>;
  const lat = Number(place.lat);
  const lon = Number(place.lon);
  if (typeof place.name !== "string" || !place.name.trim() || !Number.isFinite(lat) || !Number.isFinite(lon)) {
    throw new UserError(`Choose a ${label} from the list.`);
  }
  if (lat < 6 || lat > 37.5 || lon < 68 || lon > 98) throw new UserError("We only cover road trips in India.");
  return { name: place.name.trim().slice(0, 80), lat, lon };
}

export async function planTrip(request: TripRequest, providers: Providers, now: string): Promise<TripPlan> {
  const points = [request.origin, ...(request.via ?? []), request.destination];
  const [route, readings] = await Promise.all([
    providers.route(points),
    // Without readings the plan still works; affected stretches say "not sure".
    providers.readings().catch(() => [] as Reading[]),
  ]);
  if (route.distanceKm > MAX_TRIP_KM) throw new UserError(`That trip is over ${MAX_TRIP_KM} km. Try it one day at a time.`, 422);
  const sections = splitRoad(route.geometry);
  const forecasts = await providers.forecast(sections.map((s) => s.mid)).catch((error) => {
    console.warn("Planning without a forecast:", (error as Error).message);
    return sections.map(() => null);
  });
  return buildPlan({ route, sections, forecasts, readings, departAt: request.departAt, now });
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
  const reporting = new Set(known.map((r) => r.stationId));
  const stations = (inputs.stations ?? STATIONS).filter((s) => reporting.has(s.id));
  const byStation = new Map<string, Reading[]>();
  for (const r of known) byStation.set(r.stationId, [...(byStation.get(r.stationId) ?? []), r]);

  const optionAt = (hours: number): DepartureOption => {
    const leave = addHours(departAt, hours);
    const stretches = sections.map((section, index): Stretch => {
      const share = (section.fromKm + section.toKm) / 2 / sections[sections.length - 1]!.toKm;
      const arriveAt = addMs(leave, share * route.durationMin * 60_000);
      const near = nearestStation(stations, section.mid);
      const mine = near ? (byStation.get(near.station.id) ?? []) : [];
      const forecast = forecastAt(forecasts[index] ?? null, arriveAt);
      const result = assessFog({
        now,
        arriveAt,
        stationCity: near?.station.city ?? null,
        stationDistanceKm: near?.km ?? null,
        latestReading: newest(mine),
        sameHourLastNightM: lowestAround(mine, addHours(arriveAt, -24)),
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
        nearestStation: near ? { id: near.station.id, city: near.station.city, distanceKm: Math.round(near.km) } : null,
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
export function lowestAround(readings: Reading[], at: string): number | null {
  const close = readings.filter((r) => Math.abs(hoursBetween(r.observedAt, at)) <= SAME_HOUR_SLACK_H);
  return close.length ? Math.min(...close.map((r) => r.visibilityM)) : null;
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
