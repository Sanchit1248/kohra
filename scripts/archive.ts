import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { averageHumidity } from "../server/providers";
import { STATIONS } from "../shared/stations";
import type { LonLat, PointForecast, Reading, Station } from "../shared/types";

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

/** One report from the training data, with what the two forecasts said a day earlier. */
export interface FogRow {
  winter: string;
  kind: "ground" | "airport";
  station: string;
  time: string;
  fog: boolean;
  dense: boolean;
  ukVisibilityM: number;
  ukHumidity: number;
  ecmwfHumidity: number;
}

const table = (text: string) => {
  const [head, ...lines] = text.trim().split(/\r?\n/);
  const names = head!.split(",");
  return lines.map((line) => Object.fromEntries(line.split(",").map((value, i) => [names[i]!, value])) as Record<string, string>);
};

/** Built by scripts/training/build_dataset.py. */
export const FOG_ROWS: FogRow[] = table(gunzipSync(readFileSync(path("fog_rows.csv.gz"))).toString("utf8")).map((r) => ({
  winter: r.winter!,
  kind: r.kind as FogRow["kind"],
  station: r.station!,
  time: new Date(r.time!).toISOString(),
  fog: r.fog === "1",
  dense: r.dense === "1",
  ukVisibilityM: Number(r.uk_visibility_m),
  ukHumidity: Number(r.uk_humidity),
  ecmwfHumidity: Number(r.ecmwf_humidity),
}));

/** Where each weather station in the training data is. Longitude first. */
export const STATION_POSITIONS = new Map<string, LonLat>(
  table(readFileSync(new URL("./training/stations.csv", import.meta.url), "utf8")).map((r) => [r.station!, [Number(r.lon), Number(r.lat)]]),
);

/** What the forecasts said a day ahead, Open-Meteo previous runs. */
export function dayBeforeForecast(id: string): PointForecast {
  const { hourly } = JSON.parse(readFileSync(path(`uk_${id}.json`), "utf8"));
  const times: string[] = hourly.time.map(utc);
  const ecmwf = new Map(FOG_ROWS.filter((r) => r.station === id).map((r) => [r.time, r.ecmwfHumidity]));
  return {
    times,
    visibilityM: hourly.visibility_previous_day1,
    humidityPct: averageHumidity(
      hourly.relative_humidity_2m_previous_day1,
      times.map((t) => ecmwf.get(t) ?? null),
    ),
  };
}
