import type { Evidence, Level } from "./types";
import { hoursBetween, istClock } from "./time";

/** Airport readings arrive in miles; 1010 m keeps a rounded "1 km" reading on the foggy side. */
export const FOG_READING_M = 1010;
export const FOG_FORECAST_M = 1000;
export const HUMID_PCT = 95;
/** Guess, not tested: how far a reading can speak for the road. */
export const NEAR_STATION_KM = 50;
/** Guess, not tested: how old a reading can be before we stop trusting it. */
export const READING_MAX_AGE_MIN = 90;
/** Inside this window the live reading outweighs the forecast. */
export const LIVE_WINDOW_H = 3;
/** A reading this close to the hour counts as "this hour". */
export const SAME_HOUR_H = 0.75;
/** Up to here, fog nearby right now still counts as one warning signal. */
export const FOGGY_NOW_WINDOW_H = 6;

export interface PlaceReading {
  /** "Agra airport" or "Bareilly weather office". */
  place: string;
  visibilityM: number;
  observedAt: string;
  /** Weather offices report a range, such as 50 to 200 m, not a number. */
  rough?: boolean;
}

export interface FogInput {
  now: string;
  arriveAt: string;
  /** Distance to the nearest place that reports visibility. */
  stationDistanceKm: number | null;
  /** The newest reading from the nearest place that has a recent one. */
  latestReading: PlaceReading | null;
  /** What the nearest place saw around the same clock time, one day before arrival. */
  dayEarlier: PlaceReading | null;
  forecastVisibilityM: number | null;
  forecastHumidityPct: number | null;
}

interface Rating {
  level: Level;
  reasons: string[];
}

export interface FogResult extends Rating {
  evidence: Evidence | null;
}

const below = (value: number | null, limit: number) => (value === null ? null : value <= limit);

/** "100 m", "1.8 km". */
export function formatVisibility(metres: number): string {
  if (metres < 50) return "under 50 m";
  if (metres < 950) return `${Math.round(metres / 50) * 50} m`;
  return `${(metres / 1000).toFixed(1).replace(/\.0$/, "")} km`;
}

const seenBy = ({ visibilityM, rough }: PlaceReading) => {
  const text = formatVisibility(visibilityM);
  return rough && !text.startsWith("under") ? `about ${text}` : text;
};

/** "at this hour a day earlier", or the real time when the reading was further off. */
function dayEarlierAt(reading: PlaceReading, arriveAt: string): string {
  const gap = Math.abs(hoursBetween(reading.observedAt, arriveAt) - 24);
  return gap <= SAME_HOUR_H ? "at this hour a day earlier" : `at ${istClock(reading.observedAt)} a day earlier`;
}

/**
 * Fixed rules, no model and no network. Missing data never counts as "no fog".
 * The evidence is in the README; run `npm run score` to repeat it.
 */
export function assessFog(input: FogInput): FogResult {
  const rating = rate(input);
  return { ...rating, evidence: evidenceFor(input, rating.level) };
}

const isNear = (input: FogInput) => input.stationDistanceKm !== null && input.stationDistanceKm <= NEAR_STATION_KM;

function isFresh(input: FogInput): boolean {
  if (!input.latestReading) return false;
  const ageMin = hoursBetween(input.latestReading.observedAt, input.now) * 60;
  return ageMin >= 0 && ageMin <= READING_MAX_AGE_MIN;
}

/** The lowest visibility among the readings that counted towards the rating. */
function evidenceFor(input: FogInput, level: Level): Evidence | null {
  if (level === "NOT_SURE") return null;
  const lead = hoursBetween(input.now, input.arriveAt);
  const found: Evidence[] = [];
  const add = (from: Evidence["from"], visibilityM: number | null | undefined) => {
    if (visibilityM !== null && visibilityM !== undefined) found.push({ from, visibilityM });
  };
  if (isNear(input) && isFresh(input) && lead <= FOGGY_NOW_WINDOW_H) add("now", input.latestReading?.visibilityM);
  if (isNear(input)) add("lastNight", input.dayEarlier?.visibilityM);
  add("forecast", input.forecastVisibilityM);

  const foggy = found.filter((e) => e.visibilityM <= (e.from === "forecast" ? FOG_FORECAST_M : FOG_READING_M));
  if (level !== "NO_SIGNS" && foggy.length === 0) return null;
  const live = found.find((e) => e.from === "now");
  if (level === "NO_SIGNS" && live && lead <= LIVE_WINDOW_H) return live;
  const pool = foggy.length > 0 ? foggy : found;
  return pool.reduce<Evidence | null>((a, b) => (!a || b.visibilityM < a.visibilityM ? b : a), null);
}

function rate(input: FogInput): Rating {
  const { now, arriveAt, latestReading, dayEarlier } = input;
  const near = isNear(input);

  const forecastFog = below(input.forecastVisibilityM, FOG_FORECAST_M);
  const humid = input.forecastHumidityPct === null ? null : input.forecastHumidityPct >= HUMID_PCT;
  const foggyDayEarlier = near ? below(dayEarlier?.visibilityM ?? null, FOG_READING_M) : null;

  const signals: string[] = [];
  if (forecastFog) signals.push(`Forecast visibility is ${formatVisibility(input.forecastVisibilityM!)}`);
  if (humid) signals.push(`Forecast humidity is ${Math.round(input.forecastHumidityPct!)}%`);
  if (foggyDayEarlier) signals.push(`${dayEarlier!.place} had ${seenBy(dayEarlier!)} ${dayEarlierAt(dayEarlier!, arriveAt)}`);

  if (!near) {
    if (forecastFog && humid) return { level: "HIGH", reasons: signals };
    if (signals.length > 0) return { level: "POSSIBLE", reasons: signals };
    return { level: "NOT_SURE", reasons: [noStationReason(input, forecastFog === null || humid === null)] };
  }

  const fresh = isFresh(input);
  const leadHours = hoursBetween(now, arriveAt);

  if (latestReading && fresh && leadHours <= LIVE_WINDOW_H) {
    const seen = `${latestReading.place} reported ${seenBy(latestReading)} at ${istClock(latestReading.observedAt)}`;
    if (latestReading.visibilityM <= FOG_READING_M || forecastFog) {
      return { level: "HIGH", reasons: [seen, ...signals] };
    }
    if (signals.length > 0) return { level: "POSSIBLE", reasons: [...signals, seen] };
    return { level: "NO_SIGNS", reasons: [seen] };
  }

  if (latestReading && fresh && leadHours <= FOGGY_NOW_WINDOW_H && latestReading.visibilityM <= FOG_READING_M) {
    signals.unshift(`${latestReading.place} already had ${seenBy(latestReading)} at ${istClock(latestReading.observedAt)}`);
  }
  if (signals.length >= 2) return { level: "HIGH", reasons: signals };
  if (signals.length === 1) return { level: "POSSIBLE", reasons: signals };

  if (forecastFog === null || humid === null || foggyDayEarlier === null) {
    return { level: "NOT_SURE", reasons: ["Some of the data for this stretch is missing"] };
  }
  return {
    level: "NO_SIGNS",
    reasons: [`Forecast is above 1 km and ${dayEarlier!.place} had no fog ${dayEarlierAt(dayEarlier!, arriveAt)}`],
  };
}

function noStationReason(input: FogInput, forecastMissing: boolean): string {
  if (forecastMissing) return "The forecast for this stretch is missing";
  if (input.stationDistanceKm === null) return "Nobody is reporting visibility near here";
  return `The nearest visibility reading is ${Math.round(input.stationDistanceKm)} km away`;
}
