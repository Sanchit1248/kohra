import { cumulativeKm, distanceKm } from "../shared/geo";
import type { LonLat, RoadStop } from "../shared/types";
import data from "./data/stops.json";

/** Latitude, longitude, name, and 1 if OpenStreetMap lists it as open all day and night. */
type StopRow = [number, number, string, number];

const SAMPLE_KM = 0.2;
const CELL_DEG = 0.01;
/** Pumps stand back from the road, but one this far off is on some other road. */
const MAX_OFF_ROAD_M = 130;
/** Map lines aren't exact, so a pump this close counts whichever side it is drawn on. */
const ON_ROAD_M = 20;
/** One per this many km is plenty. */
const KEEP_EVERY_KM = 4;

const cell = (lon: number, lat: number) => `${Math.floor(lon / CELL_DEG)},${Math.floor(lat / CELL_DEG)}`;

/** Fuel pumps on the left of the road, which is the side you drive on, in the order you pass them. */
export function stopsAlong(geometry: LonLat[], rows = data as StopRow[]): RoadStop[] {
  const samples: { at: LonLat; km: number; east: number; north: number }[] = [];
  const grid = new Map<string, number[]>();
  const line = cumulativeKm(geometry);
  for (let i = 1; i < geometry.length; i++) {
    const [a, b] = [geometry[i - 1]!, geometry[i]!];
    const km = line[i]! - line[i - 1]!;
    if (km === 0) continue;
    const east = ((b[0] - a[0]) * Math.cos((a[1] * Math.PI) / 180) * 111.32) / km;
    const north = ((b[1] - a[1]) * 111.32) / km;
    const steps = Math.ceil(km / SAMPLE_KM);
    for (let s = 0; s < steps; s++) {
      const at: LonLat = [a[0] + ((b[0] - a[0]) * s) / steps, a[1] + ((b[1] - a[1]) * s) / steps];
      const key = cell(...at);
      const index = samples.push({ at, km: line[i - 1]! + (km * s) / steps, east, north }) - 1;
      const inCell = grid.get(key);
      if (inCell) inCell.push(index);
      else grid.set(key, [index]);
    }
  }

  const found: RoadStop[] = [];
  for (const [lat, lon, name, allDay] of rows) {
    let nearest: (typeof samples)[number] | null = null;
    let best = 0.5;
    for (const dx of [-1, 0, 1]) {
      for (const dy of [-1, 0, 1]) {
        for (const i of grid.get(cell(lon + dx * CELL_DEG, lat + dy * CELL_DEG)) ?? []) {
          const away = distanceKm(samples[i]!.at, [lon, lat]);
          if (away < best) [best, nearest] = [away, samples[i]!];
        }
      }
    }
    if (!nearest) continue;
    const x = (lon - nearest.at[0]) * Math.cos((lat * Math.PI) / 180) * 111_320;
    const y = (lat - nearest.at[1]) * 111_320;
    /** Metres to the left of the direction of travel; negative is the far side. */
    const left = nearest.east * y - nearest.north * x;
    if (left < -ON_ROAD_M || left > MAX_OFF_ROAD_M) continue;
    const ahead = nearest.east * x + nearest.north * y;
    found.push({ name, km: Math.round(nearest.km + ahead / 1000), lat, lon, allDay: allDay === 1 });
  }

  found.sort((a, b) => a.km - b.km);
  // Within each few km keep the last one, since that is the one nearest the fog.
  return found.filter((stop, i) => !found[i + 1] || Math.floor(found[i + 1]!.km / KEEP_EVERY_KM) !== Math.floor(stop.km / KEEP_EVERY_KM));
}
