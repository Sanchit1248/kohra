import { READING_MAX_AGE_MIN } from "../shared/fogRules";
import { addHours, hoursBetween } from "../shared/time";
import type { Reading } from "../shared/types";
import { fetchReadings } from "./providers";
import type { Store } from "./store";

const KEEP_HOURS = 30;

/** Uses saved readings, and goes to the source if the collector has fallen behind. */
export async function currentReadings(store: Store, now: string, fetchLive = fetchReadings): Promise<Reading[]> {
  const saved = await store.recentReadings(addHours(now, -KEEP_HOURS)).catch((error) => {
    console.error("Could not read saved readings", error);
    return [] as Reading[];
  });
  if (isCurrent(saved, now)) return saved;
  const live = await fetchLive(KEEP_HOURS).catch(() => null);
  if (!live) return saved;
  await store.putReadings(live).catch(() => undefined);
  return live;
}

/** Runs every 30 minutes. The first run fills in the last 30 hours. */
export async function collect(store: Store, now: string, fetchLive = fetchReadings): Promise<number> {
  const saved = await store.recentReadings(addHours(now, -KEEP_HOURS));
  const readings = await fetchLive(isCurrent(saved, now) ? 3 : KEEP_HOURS);
  await store.putReadings(readings);
  return readings.length;
}

function isCurrent(readings: Reading[], now: string): boolean {
  const newest = readings.reduce((a, r) => (r.observedAt > a ? r.observedAt : a), "");
  const oldest = readings.reduce((a, r) => (r.observedAt < a ? r.observedAt : a), "9");
  return newest !== "" && hoursBetween(newest, now) * 60 <= READING_MAX_AGE_MIN && hoursBetween(oldest, now) >= 24;
}
