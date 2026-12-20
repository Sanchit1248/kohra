/**
 * Scores the evening-before check at eight towns, with and without their weather office: npm run score:offices
 * This is the only test we have of the rules away from the big airports.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { assessFog, type PlaceReading } from "../shared/fogRules";
import { distanceKm } from "../shared/geo";
import { STATION_BY_ID } from "../shared/stations";
import { addHours } from "../shared/time";
import type { Station } from "../shared/types";
import { officeVisibility } from "../server/offices";
import { averageHumidity, FORECAST_MODELS } from "../server/providers";

const file = (name: string) => new URL(`./data/${name}`, import.meta.url);
// Gorakhpur and Lucknow offices sit at an airport, so they aren't in the live list.
const beside = (id: string, city: string, lat: number, lon: number): Station => ({ id, city, lat, lon, kind: "office" });
const TOWNS: Station[] = [
  ...["42101", "42103", "42139", "42189", "42273", "42367"].map((id) => STATION_BY_ID.get(id)!),
  beside("42369", "Lucknow", 26.76, 80.89),
  beside("42379", "Gorakhpur", 26.74, 83.45),
];

/** Read directly, because the live parser skips the two offices above. */
function history(id: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const line of readFileSync(file(`office_${id}.csv`), "utf8").split("\n")) {
    const [, y, m, d, h, , message = ""] = line.split(",");
    const visibility = officeVisibility(message.trim().split(/\s+/)[3]?.slice(3, 5));
    if (message.startsWith("AAXX") && visibility !== null) out.set(new Date(Date.UTC(+y!, +m! - 1, +d!, +h!)).toISOString(), visibility);
  }
  return out;
}

type Values = (number | null)[];

async function forecast({ id, lat, lon }: Station): Promise<{ time: string[]; visibility: Values; humidity: Values }> {
  const saved = file(`office_forecast_${id}.json`);
  if (!existsSync(saved)) {
    const params = new URLSearchParams({
      latitude: String(lat), longitude: String(lon), start_date: "2025-12-10", end_date: "2026-02-10",
      hourly: "visibility_previous_day1,relative_humidity_2m_previous_day1", models: FORECAST_MODELS, timezone: "UTC",
    });
    const response = await fetch(`https://previous-runs-api.open-meteo.com/v1/forecast?${params}`);
    if (!response.ok) throw new Error(`Open-Meteo answered ${response.status}`);
    writeFileSync(saved, await response.text());
  }
  const { hourly } = JSON.parse(readFileSync(saved, "utf8"));
  return {
    time: hourly.time,
    visibility: hourly.visibility_previous_day1_ukmo_seamless,
    humidity: averageHumidity(hourly.relative_humidity_2m_previous_day1_ukmo_seamless, hourly.relative_humidity_2m_previous_day1_ecmwf_ifs025),
  };
}

const tally = () => ({ warned: 0, right: 0, dense: 0, likely: 0, likelyRight: 0, likelyDense: 0 });
const pct = (a: number, b: number) => (b ? Math.round((100 * a) / b) : null);
const result = { without: tally(), with: tally(), neighbour: tally() };
const totals = { reports: 0, dense: 0, neighbourDense: 0 };
const histories = new Map(TOWNS.map((t) => [t.id, history(t.id)]));

for (const town of TOWNS) {
  const seen = histories.get(town.id)!;
  // The nearest other town we have history for, if it is close enough to be used for this road.
  const other = TOWNS.filter((t) => t !== town && distanceKm([t.lon, t.lat], [town.lon, town.lat]) <= 50)[0];
  const hourly = await forecast(town);
  hourly.time.forEach((t, i) => {
    const arriveAt = new Date(`${t}:00Z`).toISOString();
    const actual = seen.get(arriveAt);
    const before = addHours(arriveAt, -24);
    const visibility = hourly.visibility[i] ?? null;
    const humidity = hourly.humidity[i] ?? null;
    if (actual === undefined || !seen.has(before) || visibility === null || humidity === null) return;
    const dense = actual <= 200;
    const fog = actual <= 1000;
    totals.reports++;
    totals.dense += +dense;
    const check = (into: ReturnType<typeof tally>, from: Station | null) => {
      const reading = from && histories.get(from.id)!.get(before);
      const dayEarlier: PlaceReading | null = from && reading !== undefined && reading !== null ? { place: from, visibilityM: reading, observedAt: before } : null;
      const { level } = assessFog({ now: addHours(arriveAt, -10), arriveAt, stationDistanceKm: from ? 0 : 999, latestReading: null, dayEarlier, forecastVisibilityM: visibility, forecastHumidityPct: humidity });
      if (level === "HIGH" || level === "POSSIBLE") { into.warned++; into.right += +fog; into.dense += +dense; }
      if (level === "HIGH") { into.likely++; into.likelyRight += +fog; into.likelyDense += +dense; }
    };
    check(result.without, null);
    check(result.with, town);
    if (other && histories.get(other.id)!.has(before)) {
      totals.neighbourDense += +dense;
      check(result.neighbour, other);
    }
  });
}

const row = (t: ReturnType<typeof tally>, dense: number) => ({
  denseWarnedPct: pct(t.dense, dense), warningsRightPct: pct(t.right, t.warned), denseLikelyPct: pct(t.likelyDense, dense), likelyRightPct: pct(t.likelyRight, t.likely),
});
const out = { towns: TOWNS.map((t) => t.city), reports: totals.reports, dense: totals.dense, without: row(result.without, totals.dense), with: row(result.with, totals.dense) };
console.log(out);
console.log("using only a town about 30 km away (Patiala and Ambala):", { dense: totals.neighbourDense, ...row(result.neighbour, totals.neighbourDense) });
writeFileSync(new URL("../src/accuracyOffices.json", import.meta.url), `${JSON.stringify(out, null, 2)}\n`);
