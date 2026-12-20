/** Plans the demo trip with live data: npx tsx scripts/tryTrip.ts */
import { planTrip } from "../server/planTrip";
import { fetchForecast, fetchReadings, routeWithOsrm } from "../server/providers";
import { reasonSentences } from "../shared/reasons";
import { istClock } from "../shared/time";

const now = new Date().toISOString();
const departAt = process.argv[2] ?? new Date(Math.ceil(Date.now() / 3_600_000) * 3_600_000 + 9.5 * 3_600_000).toISOString();
const plan = await planTrip(
  {
    origin: { name: "Delhi", lat: 28.614, lon: 77.209 },
    via: [{ name: "Agra", lat: 27.18, lon: 77.96 }],
    destination: { name: "Lucknow", lat: 26.847, lon: 80.946 },
    departAt,
  },
  { route: routeWithOsrm, forecast: fetchForecast, readings: () => fetchReadings() },
  now,
);
console.log(plan.distanceKm, "km", plan.durationMin, "min", plan.geometry.length, "points", JSON.stringify(plan).length, "bytes", plan.dataUpdatedAt);
for (const o of plan.options) console.log(istClock(o.departAt), o.summary);
for (const s of plan.stretches) console.log(`${s.fromKm}-${s.toKm}`, istClock(s.arriveAt), s.level, s.nearestStation?.city, s.nearestStation?.distanceKm, reasonSentences(s.reasons, "en"));
console.log("suggestion", plan.suggestion);
