import type { LonLat, PointForecast } from "../shared/types";
import { fetchForecast } from "./providers";

const KEEP_MS = 60 * 60_000;
/** If the forecast service is down, a forecast this old is still better than none. */
const FALLBACK_MS = 6 * 60 * 60_000;
const MAX_POINTS = 2000;

/**
 * Remembers forecasts for an hour, so repeat trips don't use up the free daily limit.
 * If the service fails, uses older ones, and null for points it has never seen.
 */
export function cachedForecast(load = fetchForecast, clock = Date.now) {
  const saved = new Map<string, { at: number; value: PointForecast }>();
  const key = (p: LonLat) => `${p[0].toFixed(2)},${p[1].toFixed(2)}`;
  return async (points: LonLat[]): Promise<(PointForecast | null)[]> => {
    const recall = (p: LonLat, maxAgeMs: number) => {
      const hit = saved.get(key(p));
      return hit && clock() - hit.at < maxAgeMs ? hit.value : null;
    };
    const fresh = (p: LonLat) => recall(p, KEEP_MS);
    const known = points.map(fresh);
    const missing = points.filter((_, i) => !known[i]);
    let loaded: (PointForecast | null)[];
    try {
      loaded = await load(missing);
    } catch (error) {
      const older = points.map((p) => recall(p, FALLBACK_MS));
      console.warn(`Forecast failed, using older ones for ${older.filter(Boolean).length} of ${points.length} points:`, (error as Error).message);
      return older;
    }
    if (saved.size > MAX_POINTS) saved.clear();
    const results = new Map<string, PointForecast | null>();
    missing.forEach((p, i) => {
      const value = loaded[i] ?? null;
      results.set(key(p), value);
      if (value) saved.set(key(p), { at: clock(), value });
    });
    return points.map((p, i) => known[i] ?? results.get(key(p)) ?? null);
  };
}
