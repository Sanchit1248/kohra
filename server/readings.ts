import { READING_MAX_AGE_MIN } from "../shared/fogRules";
import { OFFICE_IDS } from "../shared/stations";
import { addHours, hoursBetween } from "../shared/time";
import type { Reading } from "../shared/types";
import { fetchOfficeReadings } from "./offices";
import { fetchReadings } from "./providers";
import type { Store } from "./store";

const KEEP_HOURS = 30;
/** Offices report every 3 hours at most, and some reports arrive late. */
const OFFICE_CATCH_UP_HOURS = 7;

export interface Sources {
  airports(hours: number): Promise<Reading[]>;
  offices(hours: number): Promise<Reading[]>;
}

/** Someone is waiting, so give up quickly. */
const whileWaiting: Sources = { airports: fetchReadings, offices: (hours) => fetchOfficeReadings(hours) };
const inBackground: Sources = { airports: fetchReadings, offices: (hours) => fetchOfficeReadings(hours, 30_000, [10_000]) };

const isOffice = (r: Reading) => OFFICE_IDS.has(r.stationId);
const key = (r: Reading) => `${r.stationId}|${r.observedAt}`;

/** Uses saved readings, and goes to the source if the collector has fallen behind. */
export async function currentReadings(store: Store, now: string, sources = whileWaiting): Promise<Reading[]> {
  const saved = await store.recentReadings(addHours(now, -KEEP_HOURS)).catch((error) => {
    console.error("Could not read saved readings", error);
    return [] as Reading[];
  });
  if (isCurrent(saved.filter((r) => !isOffice(r)), now)) return saved;
  const live = await fromSources(sources, KEEP_HOURS, KEEP_HOURS);
  if (live.length === 0) return saved;
  await store.putReadings(live).catch((error) => console.error("Could not save readings", error));
  return [...new Map([...saved, ...live].map((r) => [key(r), r])).values()];
}

/** Runs every 30 minutes. Returns how many readings were new. */
export async function collect(store: Store, now: string, sources = inBackground): Promise<number> {
  const saved = await store.recentReadings(addHours(now, -KEEP_HOURS));
  const known = new Map(saved.map((r) => [key(r), r.visibilityM]));
  const readings = await fromSources(sources, KEEP_HOURS, goesBackADay(saved.filter(isOffice), now) ? OFFICE_CATCH_UP_HOURS : KEEP_HOURS);
  // Airports do send corrections, so a changed value counts as new.
  const fresh = readings.filter((r) => known.get(key(r)) !== r.visibilityM);
  await store.putReadings(fresh);
  return fresh.length;
}

/** One source failing must not cost us the other. */
async function fromSources(sources: Sources, airportHours: number, officeHours: number): Promise<Reading[]> {
  const results = await Promise.allSettled([sources.airports(airportHours), sources.offices(officeHours)]);
  return results.flatMap((result, i) => {
    if (result.status === "fulfilled") return result.value;
    console.warn(`No ${i === 0 ? "airport" : "weather office"} readings:`, (result.reason as Error).message);
    return [];
  });
}

function goesBackADay(readings: Reading[], now: string): boolean {
  return readings.some((r) => hoursBetween(r.observedAt, now) >= 24);
}

function isCurrent(readings: Reading[], now: string): boolean {
  return goesBackADay(readings, now) && readings.some((r) => hoursBetween(r.observedAt, now) * 60 <= READING_MAX_AGE_MIN);
}
