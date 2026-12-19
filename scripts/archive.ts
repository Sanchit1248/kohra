import { readFileSync } from "node:fs";
import { STATIONS } from "../shared/stations";
import type { PointForecast, Reading, Station } from "../shared/types";

export const ARCHIVED = ["VIDP", "VILK", "VEPT", "VEBN", "VIJP", "VIAR"];
export const ARCHIVED_STATIONS: Station[] = STATIONS.filter((s) => ARCHIVED.includes(s.id));

const path = (name: string) => new URL(`./data/${name}`, import.meta.url);
const utc = (text: string) => new Date(`${text.replace(" ", "T")}:00Z`).toISOString();

/** Airport visibility, Iowa Environmental Mesonet. Miles in the file, metres out. */
export function archivedReadings(id: string): Reading[] {
  return readFileSync(path(`obs_${id}.csv`), "utf8")
    .split(/\r?\n/)
    .slice(1)
    .flatMap((line) => {
      const [stationId, valid, vsby] = line.split(",");
      const miles = Number.parseFloat(vsby ?? "");
      if (!stationId || !valid || !Number.isFinite(miles)) return [];
      return [{ stationId, observedAt: utc(valid), visibilityM: Math.round(miles * 1609.34) }];
    });
}

/** What the forecast said a day ahead, Open-Meteo previous runs. */
export function dayBeforeForecast(id: string): PointForecast {
  const { hourly } = JSON.parse(readFileSync(path(`uk_${id}.json`), "utf8"));
  return {
    times: hourly.time.map(utc),
    visibilityM: hourly.visibility_previous_day1,
    humidityPct: hourly.relative_humidity_2m_previous_day1,
  };
}
