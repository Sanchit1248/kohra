/**
 * Rebuilds two real nights from last winter: npm run replay
 * Each plan only sees airport readings from before its "as of" moment and the forecast issued a day ahead.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { buildPlan, splitRoad } from "../server/planTrip";
import { routeWithOsrm } from "../server/providers";
import { addHours } from "../shared/time";
import type { PointForecast, ReplayNight, Route } from "../shared/types";
import { ARCHIVED, ARCHIVED_STATIONS, archivedReadings } from "./archive";

const file = (name: string) => new URL(`./data/${name}`, import.meta.url);

async function cached<T>(name: string, load: () => Promise<T>): Promise<T> {
  if (existsSync(file(name))) return JSON.parse(readFileSync(file(name), "utf8"));
  const value = await load();
  writeFileSync(file(name), JSON.stringify(value));
  return value;
}

const places = [
  { name: "Delhi", lat: 28.614, lon: 77.209 },
  { name: "Agra", lat: 27.18, lon: 77.96 },
  { name: "Lucknow", lat: 26.847, lon: 80.946 },
];
const route = await cached<Route>("demo_route.json", () => routeWithOsrm(places));
const sections = splitRoad(route.geometry);
const readings = ARCHIVED.flatMap(archivedReadings);

async function forecastsFor(day: string): Promise<PointForecast[]> {
  const params = new URLSearchParams({
    latitude: sections.map((s) => s.mid[1].toFixed(2)).join(","),
    longitude: sections.map((s) => s.mid[0].toFixed(2)).join(","),
    start_date: addHours(`${day}T00:00:00Z`, -24).slice(0, 10),
    end_date: addHours(`${day}T00:00:00Z`, 24).slice(0, 10),
    hourly: "visibility_previous_day1,relative_humidity_2m_previous_day1",
    models: "ukmo_seamless",
    timezone: "UTC",
  });
  const response = await fetch(`https://previous-runs-api.open-meteo.com/v1/forecast?${params}`);
  if (!response.ok) throw new Error(`Open-Meteo answered ${response.status}`);
  const body = (await response.json()) as { hourly: Record<string, unknown[]> }[];
  return body.map(({ hourly }) => ({
    times: (hourly.time as string[]).map((t) => new Date(`${t}:00Z`).toISOString()),
    visibilityM: hourly.visibility_previous_day1 as (number | null)[],
    humidityPct: hourly.relative_humidity_2m_previous_day1 as (number | null)[],
  }));
}

const nights: { day: string; title: string; note: string; checks: [string, number][] }[] = [
  {
    day: "2025-12-23",
    title: "A night we would have caught", note: "Dense fog at both ends of the road around sunrise, and the evening check warned about it. It suggested 10 am, with fog still possible near Delhi. Visibility there was about 350 m by then, up from 150 m at 9 am.",
    checks: [["9 pm, the evening before", 8], ["3 am, two hours before", 2]],
  },
  {
    day: "2026-01-06",
    title: "A night the evening check missed", note: "The evening check saw no fog signs near Delhi. Visibility there fell to 100 m, and only the 3:30 am recheck caught it. The later times it suggested would still have met fog.",
    checks: [["9 pm, the evening before", 8], ["3 am, two hours before", 2], ["3:30 am, the next recheck", 1.5]],
  },
];

const out: ReplayNight[] = [];
for (const { checks, ...night } of nights) {
  const departAt = addHours(`${night.day}T00:00:00.000Z`, -0.5); // 5 am IST
  const forecasts = await cached(`replay_forecast_${night.day}.json`, () => forecastsFor(night.day));
  const frame = (label: string, hoursBefore: number) => {
    const asOf = addHours(departAt, -hoursBefore);
    return { label, asOf, plan: buildPlan({ route, sections, forecasts, readings, stations: ARCHIVED_STATIONS, departAt, now: asOf }) };
  };
  const hours = [0, 2, 4, 5, 6, 8].map((h) => addHours(departAt, h));
  out.push({
    ...night,
    departAt,
    frames: checks.map(([label, hours]) => frame(label, hours)),
    observed: ["VIDP", "VILK"].map((id) => ({
      city: ARCHIVED_STATIONS.find((s) => s.id === id)!.city,
      // The reading taken at that exact half hour.
      readings: hours.map((at) => ({
        at,
        visibilityM: readings.find((r) => r.stationId === id && r.observedAt === at)?.visibilityM ?? null,
      })),
    })),
  });
}

writeFileSync(new URL("../public/replay.json", import.meta.url), JSON.stringify(out));
for (const night of out) {
  console.log(night.day, night.observed.map((o) => `${o.city}: ${o.readings.map((r) => r.visibilityM).join(" ")}`));
  for (const f of night.frames) {
    console.log(" ", f.label, "| suggestion", f.plan.suggestion);
    for (const o of f.plan.options) console.log("   ", o.departAt, JSON.stringify(o.summary));
  }
}
