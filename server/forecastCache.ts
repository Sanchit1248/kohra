import type { LonLat, PointForecast } from "../shared/types";
import { fetchForecast } from "./providers";

const KEEP_MS = 60 * 60_000;
const MAX_POINTS = 2000;

/** Remembers forecasts for an hour, so repeat trips don't use up the free daily limit. */
export function cachedForecast(load = fetchForecast, clock = Date.now) {
  const saved = new Map<string, { at: number; value: PointForecast }>();
  const key = (p: LonLat) => `${p[0].toFixed(2)},${p[1].toFixed(2)}`;
  return async (points: LonLat[]): Promise<(PointForecast | null)[]> => {
    const fresh = (p: LonLat) => {
      const hit = saved.get(key(p));
      return hit && clock() - hit.at < KEEP_MS ? hit.value : null;
    };
    const missing = points.filter((p) => !fresh(p));
    const loaded = await load(missing);
    if (saved.size > MAX_POINTS) saved.clear();
    const results = new Map<string, PointForecast | null>();
    missing.forEach((p, i) => {
      const value = loaded[i] ?? null;
      results.set(key(p), value);
      if (value) saved.set(key(p), { at: clock(), value });
    });
    return points.map((p) => results.get(key(p)) ?? fresh(p));
  };
}
