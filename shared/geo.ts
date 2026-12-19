import type { LonLat, Station } from "./types";

const rad = (deg: number) => (deg * Math.PI) / 180;

export function distanceKm(a: LonLat, b: LonLat): number {
  const h =
    Math.sin(rad(b[1] - a[1]) / 2) ** 2 +
    Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(rad(b[0] - a[0]) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/** Running distance at every vertex, starting at 0. */
export function cumulativeKm(line: LonLat[]): number[] {
  const out = [0];
  for (let i = 1; i < line.length; i++) out.push(out[i - 1]! + distanceKm(line[i - 1]!, line[i]!));
  return out;
}

export function pointAtKm(line: LonLat[], cumulative: number[], km: number): LonLat {
  const last = line.length - 1;
  if (km <= 0) return line[0]!;
  if (km >= cumulative[last]!) return line[last]!;
  let hi = 1;
  while (cumulative[hi]! < km) hi++;
  const a = line[hi - 1]!;
  const b = line[hi]!;
  const span = cumulative[hi]! - cumulative[hi - 1]!;
  const t = span === 0 ? 0 : (km - cumulative[hi - 1]!) / span;
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

/** The part of a line between two distances. */
export function sliceByKm(line: LonLat[], cumulative: number[], fromKm: number, toKm: number): LonLat[] {
  const inner = line.filter((_, i) => cumulative[i]! > fromKm && cumulative[i]! < toKm);
  return [pointAtKm(line, cumulative, fromKm), ...inner, pointAtKm(line, cumulative, toKm)];
}

/** Drops vertices closer than `minKm` to the last kept one, so the response stays small. */
export function thinLine(line: LonLat[], minKm: number): LonLat[] {
  if (line.length <= 2) return line;
  const out = [line[0]!];
  for (const p of line.slice(1, -1)) if (distanceKm(out[out.length - 1]!, p) >= minKm) out.push(p);
  out.push(line[line.length - 1]!);
  return out.map(([lon, lat]) => [Number(lon.toFixed(5)), Number(lat.toFixed(5))]);
}

export function nearestStation(stations: Station[], at: LonLat): { station: Station; km: number } | null {
  let best: { station: Station; km: number } | null = null;
  for (const station of stations) {
    const km = distanceKm(at, [station.lon, station.lat]);
    if (!best || km < best.km) best = { station, km };
  }
  return best;
}
