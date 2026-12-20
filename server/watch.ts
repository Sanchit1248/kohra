import { NEAR_STATION_KM } from "../shared/fogRules";
import { addHours, hoursBetween, istClock } from "../shared/time";
import type { Level, Reading, Stretch, TripPlan } from "../shared/types";
import { buildPlan, splitRoad } from "./planTrip";
import type { Providers } from "./providers";
import type { SavedTrip, Store } from "./store";

const FORECAST_REUSE_H = 3;
const REMIND_H = 2;

export type SendMessage = (chatId: number, text: string) => Promise<void>;

const RANK: Record<Level, number> = { HIGH: 2, POSSIBLE: 1, NOT_SURE: 0, NO_SIGNS: 0 };

export function worstLevel(plan: TripPlan): Level {
  return plan.stretches.reduce<Level>((worst, s) => (RANK[s.level] > RANK[worst] ? s.level : worst), "NO_SIGNS");
}

export type Alert = "changed" | "reminder" | null;

export function decideAlert(trip: SavedTrip, level: Level, now: string): Alert {
  const lead = hoursBetween(now, trip.request.departAt);
  if (lead <= 0) return null;
  if (lead <= REMIND_H && !trip.remindedAt) return "reminder";
  if (trip.lastLevel !== null && RANK[level] !== RANK[trip.lastLevel]) return "changed";
  return null;
}

export function alertText(trip: SavedTrip, plan: TripPlan, kind: "changed" | "reminder" | "started"): string {
  const { origin, destination, departAt } = trip.request;
  const level = worstLevel(plan);
  const intro = {
    started: `Watching ${origin.name} to ${destination.name}, leaving ${istClock(departAt)}.`,
    reminder: `You leave for ${destination.name} at ${istClock(departAt)}. Latest check:`,
    changed: `The fog risk changed for ${origin.name} to ${destination.name}, leaving ${istClock(departAt)}.`,
  }[kind];

  const lines = [intro];
  if (RANK[level] === 0) {
    lines.push("No fog signs where we have readings.");
    if (plan.summary.notSureKm > 0) lines.push(`We can't tell for ${plan.summary.notSureKm} km of the road.`);
  } else {
    const first = plan.stretches.find((s) => s.level === level)!;
    const km = level === "HIGH" ? plan.summary.highKm : plan.summary.possibleKm;
    lines.push(`Fog ${level === "HIGH" ? "likely" : "possible"} on ${km} km, first ${whereabouts(first)} around ${istClock(first.arriveAt)}.`);
    if (first.reasons[0]) lines.push(`${first.reasons[0]}.`);
  }
  if (plan.forecastMissingKm > 0) lines.push(`The forecast didn't load for ${plan.forecastMissingKm} km, so this may miss fog.`);
  if (plan.suggestion) lines.push(`Fewer fog warnings if you leave at ${istClock(plan.suggestion.departAt)}.`);
  lines.push("This can change. If you can't see the road, stop somewhere off it.");
  if (kind === "started") lines.push("We'll message you if it changes, and about 2 hours before you leave. Send /stop to end alerts.");
  return lines.join("\n");
}

function whereabouts(stretch: Stretch): string {
  const near = stretch.nearestStation;
  return near && near.distanceKm <= NEAR_STATION_KM ? `near ${near.city}` : `about ${stretch.fromKm} km in`;
}

/** Plans a saved trip again without asking for its route, and reuses a recent forecast. */
export async function replan(trip: SavedTrip, readings: Reading[], providers: Pick<Providers, "forecast">, now: string): Promise<TripPlan> {
  const sections = splitRoad(trip.route.geometry);
  if (!trip.forecast || hoursBetween(trip.forecast.fetchedAt, now) >= FORECAST_REUSE_H) {
    const points = await providers.forecast(sections.map((s) => s.mid)).catch(() => null);
    // A partial forecast must not replace a complete one.
    if (points && (!trip.forecast || points.every(Boolean))) trip.forecast = { fetchedAt: now, points };
  }
  const forecasts = trip.forecast?.points ?? sections.map(() => null);
  return buildPlan({ route: trip.route, sections, forecasts, readings, departAt: trip.request.departAt, now });
}

export async function watchTrips(store: Store, readings: Reading[], providers: Pick<Providers, "forecast">, send: SendMessage, now: string) {
  const result = { checked: 0, sent: 0, failed: 0 };
  for (const trip of await store.watchedTrips()) {
    try {
      if (trip.request.departAt <= now) {
        await store.updateWatched({ ...trip, status: "stopped" });
        continue;
      }
      const plan = await replan(trip, readings, providers, now);
      const level = worstLevel(plan);
      let alert = decideAlert(trip, level, now);
      // Don't tell someone the risk dropped when part of the forecast just didn't load.
      if (alert === "changed" && plan.forecastMissingKm > 0 && RANK[level] < RANK[trip.lastLevel!]) alert = null;
      result.checked++;
      if (alert && trip.chatId !== null) {
        await send(trip.chatId, alertText(trip, plan, alert));
        trip.lastAlertAt = now;
        trip.lastLevel = level;
        if (alert === "reminder") trip.remindedAt = now;
        result.sent++;
      }
      await store.updateWatched(trip);
    } catch (error) {
      // One broken trip must not stop the others; it is retried in 30 minutes.
      result.failed++;
      console.error("Could not check trip", trip.tripId, error);
    }
  }
  return result;
}

export const tripExpiry = (departAt: string) => Math.floor(Date.parse(addHours(departAt, 24)) / 1000);
