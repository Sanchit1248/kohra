/** Scores the full rules on last winter's data: npm run score */
import { writeFileSync } from "node:fs";
import { assessFog } from "../shared/fogRules";
import { STATION_BY_ID, stationName } from "../shared/stations";
import { addHours } from "../shared/time";
import { ARCHIVED, archivedReadings, dayBeforeForecast } from "./archive";

type Tally = { dense: number; fog: number; hours: number; denseTotal: number; fogTotal: number };
const tally = (): Tally => ({ dense: 0, fog: 0, hours: 0, denseTotal: 0, fogTotal: 0 });

/** Hours between the decision and arrival. Only day-before forecasts are used, even for the rechecks. */
const moments = { evening: 10, "5 hours before": 5, "2 hours before": 2 } as const;
type Moment = keyof typeof moments;
const score: Record<string, Tally> = {};
let notSure = 0;
let scored = 0;

for (const id of ARCHIVED) {
  const place = stationName(STATION_BY_ID.get(id)!);
  const forecast = dayBeforeForecast(id);
  // Lowest reading in each clock hour, as in the first accuracy test.
  const hourly = new Map<string, { visibilityM: number; observedAt: string }>();
  for (const r of archivedReadings(id)) {
    const hour = `${r.observedAt.slice(0, 13)}:00:00.000Z`;
    const seen = hourly.get(hour);
    if (!seen || r.visibilityM < seen.visibilityM) hourly.set(hour, { visibilityM: r.visibilityM, observedAt: hour });
  }
  forecast.times.forEach((time, i) => {
    const actual = hourly.get(time);
    const lastNight = hourly.get(addHours(time, -24));
    const visibility = forecast.visibilityM[i] ?? null;
    const humidity = forecast.humidityPct[i] ?? null;
    if (!actual || !lastNight || !hourly.has(addHours(time, -2)) || visibility === null || humidity === null) return;
    scored++;
    const dense = actual.visibilityM <= 210;
    const fog = actual.visibilityM <= 1010;
    for (const [moment, lead] of Object.entries(moments) as [Moment, number][]) {
      const now = addHours(time, -lead);
      const { level } = assessFog({
        now,
        arriveAt: time,
        stationDistanceKm: 0,
        latestReading: hourly.has(now) ? { place, ...hourly.get(now)! } : null,
        dayEarlier: { place, ...lastNight },
        forecastVisibilityM: visibility,
        forecastHumidityPct: humidity,
      });
      if (level === "NOT_SURE") notSure++;
      const warnings = { "fog likely": level === "HIGH", "likely or possible": level === "HIGH" || level === "POSSIBLE" };
      for (const [name, warned] of Object.entries(warnings)) {
        const t = (score[`${moment}: ${name}`] ??= tally());
        t.denseTotal += +dense;
        t.fogTotal += +fog;
        t.hours += +warned;
        t.dense += +(warned && dense);
        t.fog += +(warned && fog);
      }
    }
  });
}

const pct = (a: number, b: number) => Math.round((100 * a) / b);
const rows = Object.entries(score).map(([rule, t]) => ({
  rule,
  denseCaughtPct: pct(t.dense, t.denseTotal),
  fogCaughtPct: pct(t.fog, t.fogTotal),
  rightWhenWarnedPct: pct(t.fog, t.hours),
  denseCaught: t.dense,
  denseTotal: t.denseTotal,
  warnedHours: t.hours,
}));
console.table(rows);
console.log({ scored, notSure });
writeFileSync(new URL("../src/accuracy.json", import.meta.url), `${JSON.stringify({ scoredHours: scored, rows }, null, 2)}\n`);
