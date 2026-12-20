/** Scores the full rules at airports, and the forecasts alone where nobody reports: npm run score */
import { writeFileSync } from "node:fs";
import { averageHumidity } from "../server/providers";
import { assessFog, NEAR_STATION_KM } from "../shared/fogRules";
import { byDistance } from "../shared/geo";
import { STATION_BY_ID, STATIONS } from "../shared/stations";
import { addHours } from "../shared/time";
import { ARCHIVED, archivedReadings, dayBeforeForecast, FOG_ROWS, STATION_POSITIONS } from "./archive";

type Tally = { dense: number; fog: number; hours: number; denseTotal: number; fogTotal: number };
const tally = (): Tally => ({ dense: 0, fog: 0, hours: 0, denseTotal: 0, fogTotal: 0 });

/** Hours between the decision and arrival. Only day-before forecasts are used, even for the rechecks. */
const moments = { evening: 10, "5 hours before": 5, "2 hours before": 2 } as const;
type Moment = keyof typeof moments;
const score: Record<string, Tally> = {};
let notSure = 0;
let scored = 0;

for (const id of ARCHIVED) {
  const place = STATION_BY_ID.get(id)!;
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

/** Never rounds up to 100% when something was missed. */
const pct = (a: number, b: number) => (a < b ? Math.min(99, Math.round((100 * a) / b)) : 100);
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

/**
 * Places with no reading to go on: weather offices more than 50 km from any airport, scored on the two forecasts alone.
 * At 8:30 am IST, when all of them report. The check is the evening before. "Before" is the old humidity rule, the UK forecast at 95%.
 */
const airports = STATIONS.filter((s) => s.kind === "airport");
const between = new Map<string, { stations: Set<string>; mornings: number; dense: number; now: Tally; before: Tally }>();
for (const r of FOG_ROWS) {
  if (r.kind !== "ground" || !r.time.includes("T03:00")) continue;
  if (byDistance(airports, STATION_POSITIONS.get(r.station)!)[0]!.km <= NEAR_STATION_KM) continue;
  const t = between.get(r.winter) ?? { stations: new Set(), mornings: 0, dense: 0, now: tally(), before: tally() };
  between.set(r.winter, t);
  t.stations.add(r.station);
  t.mornings++;
  t.dense += +r.dense;
  const humidity = { now: averageHumidity([r.ukHumidity], [r.ecmwfHumidity])[0]!, before: r.ukHumidity >= 95 ? 100 : 0 };
  for (const rule of ["now", "before"] as const) {
    const { level } = assessFog({
      now: addHours(r.time, -moments.evening),
      arriveAt: r.time,
      stationDistanceKm: null,
      latestReading: null,
      dayEarlier: null,
      forecastVisibilityM: r.ukVisibilityM,
      forecastHumidityPct: humidity[rule],
    });
    const warned = level === "HIGH" || level === "POSSIBLE";
    t[rule].hours += +warned;
    t[rule].fog += +(warned && r.fog);
    t[rule].dense += +(warned && r.dense);
  }
}
const forecastOnly = [...between].sort().map(([winter, t]) => ({
  winter,
  stations: t.stations.size,
  mornings: t.mornings,
  dense: t.dense,
  denseCaught: t.now.dense,
  denseCaughtPct: pct(t.now.dense, t.dense),
  rightWhenWarnedPct: pct(t.now.fog, t.now.hours),
  beforeCaughtPct: pct(t.before.dense, t.dense),
  beforeRightPct: pct(t.before.fog, t.before.hours),
}));
console.table(forecastOnly);
writeFileSync(new URL("../src/accuracy.json", import.meta.url), `${JSON.stringify({ scoredHours: scored, rows, forecastOnly }, null, 2)}\n`);
