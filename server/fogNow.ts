import { STATIONS } from "../shared/stations";
import { addHours, hoursBetween } from "../shared/time";
import type { FogNowResponse, Reading, Station } from "../shared/types";

const HOURS = 24;
const IST_OFFSET_MS = 5.5 * 3_600_000;
/** How long a reading stands for its town. Offices report every 3 hours and arrive late. */
const HOLD_H = { airport: 1.5, office: 3.5 };

/** Every whole hour in India for the last day, then this moment. */
function hourMarks(now: string): string[] {
  const hour = 3_600_000;
  const last = new Date(Math.floor((Date.parse(now) + IST_OFFSET_MS) / hour) * hour - IST_OFFSET_MS).toISOString();
  const marks = Array.from({ length: HOURS }, (_, i) => addHours(last, i + 1 - HOURS));
  return hoursBetween(last, now) > 1 / 60 ? [...marks, now] : marks;
}

/** What each town could see, hour by hour, so last night's fog can be played back. */
export function fogTimeline(readings: Reading[], now: string): FogNowResponse {
  const marks = hourMarks(now);
  const byStation = new Map<string, Reading[]>();
  for (const r of readings) byStation.set(r.stationId, [...(byStation.get(r.stationId) ?? []), r]);
  // Airports come first in the list, so a town with both shows the airport's position.
  const towns = new Map<string, Station[]>();
  for (const station of STATIONS) towns.set(station.city, [...(towns.get(station.city) ?? []), station]);

  const places = [...towns.values()].flatMap((stations) => {
    const seen = marks.map((mark): [number, number] | null => {
      let best: Reading | null = null;
      for (const { id, kind } of stations) {
        for (const r of byStation.get(id) ?? []) {
          const age = hoursBetween(r.observedAt, mark);
          if (age >= 0 && age <= HOLD_H[kind] && (!best || r.observedAt > best.observedAt)) best = r;
        }
      }
      return best && [best.visibilityM, Math.round(hoursBetween(best.observedAt, mark) * 60)];
    });
    return seen.some(Boolean) ? [{ ...stations[0]!, seen }] : [];
  });
  return { marks, places };
}
