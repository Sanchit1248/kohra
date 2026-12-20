/**
 * Rebuilds two real nights from last winter: npm run replay
 * Each plan only sees airport readings from before its "as of" moment and the forecast issued a day ahead.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { buildPlan, splitRoad } from "../server/planTrip";
import { averageHumidity, FORECAST_MODELS, routeWithOsrm } from "../server/providers";
import type { Words } from "../shared/lang";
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
    models: FORECAST_MODELS,
    timezone: "UTC",
  });
  const response = await fetch(`https://previous-runs-api.open-meteo.com/v1/forecast?${params}`);
  if (!response.ok) throw new Error(`Open-Meteo answered ${response.status}`);
  const body = (await response.json()) as { hourly: Record<string, unknown[]> }[];
  return body.map(({ hourly }) => ({
    times: (hourly.time as string[]).map((t) => new Date(`${t}:00Z`).toISOString()),
    visibilityM: hourly.visibility_previous_day1_ukmo_seamless as (number | null)[],
    humidityPct: averageHumidity(
      hourly.relative_humidity_2m_previous_day1_ukmo_seamless as (number | null)[],
      hourly.relative_humidity_2m_previous_day1_ecmwf_ifs025 as (number | null)[],
    ),
  }));
}

const EVENING: Words = { en: "9 pm, the evening before", hi: "रात 9 बजे, एक शाम पहले" };
const TWO_HOURS: Words = { en: "3 am, two hours before", hi: "तड़के 3 बजे, दो घंटे पहले" };
const nights: { day: string; title: Words; note: Words; checks: [Words, number][] }[] = [
  {
    day: "2025-12-23",
    title: { en: "A night we would have caught", hi: "वह रात जो हम पकड़ लेते" },
    note: {
      en: "Dense fog at both ends of the road around sunrise, and the evening check warned about it. It suggested 10 am, with fog still possible near Delhi. Visibility there was about 350 m by then, up from 150 m at 9 am.",
      hi: "सूरज निकलने के आसपास सड़क के दोनों सिरों पर घना कोहरा था, और शाम की जाँच ने इसकी चेतावनी दी थी। उसने सुबह 10 बजे निकलने का सुझाव दिया, हालाँकि दिल्ली के पास तब भी कोहरा हो सकता था। तब तक वहाँ करीब 350 मीटर तक दिखने लगा था, जबकि सुबह 9 बजे 150 मीटर तक ही दिख रहा था।",
    },
    checks: [[EVENING, 8], [TWO_HOURS, 2]],
  },
  {
    day: "2026-01-06",
    title: { en: "A night the evening check underrated", hi: "वह रात जिसे शाम की जाँच ने कम आँका" },
    note: {
      en: "The evening check said fog was possible for the first 357 km, but never likely. Visibility near Delhi fell to 100 m, and only the 3:30 am recheck raised it to likely. The evening check also saw no fog signs near Lucknow, which had about 400 m at 11 am, and the 10 am start it suggested would still have met fog near Delhi.",
      hi: "शाम की जाँच ने पहले 357 किमी पर कहा कि कोहरा हो सकता है, पर “पूरे आसार” कहीं नहीं बताए। दिल्ली के पास दृश्यता गिरकर 100 मीटर रह गई, और तड़के 3:30 बजे की जाँच में ही “पूरे आसार” बताए गए। शाम की जाँच को लखनऊ के पास भी कोहरे के संकेत नहीं मिले, जबकि वहाँ सुबह 11 बजे करीब 400 मीटर तक ही दिख रहा था। उसने सुबह 10 बजे निकलने का सुझाव दिया, पर तब भी दिल्ली के पास कोहरा मिलता।",
    },
    checks: [[EVENING, 8], [TWO_HOURS, 2], [{ en: "3:30 am, the next recheck", hi: "तड़के 3:30 बजे, अगली जाँच" }, 1.5]],
  },
];

const out: ReplayNight[] = [];
for (const { checks, ...night } of nights) {
  const departAt = addHours(`${night.day}T00:00:00.000Z`, -0.5); // 5 am IST
  const forecasts = await cached(`replay_forecast_${night.day}.json`, () => forecastsFor(night.day));
  const frame = (label: Words, hoursBefore: number) => {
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
    console.log(" ", f.label.en, "| suggestion", f.plan.suggestion);
    for (const o of f.plan.options) console.log("   ", o.departAt, JSON.stringify(o.summary));
  }
}
