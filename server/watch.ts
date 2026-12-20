import { cityName } from "../shared/cities";
import { reasonSentences, whereabouts } from "../shared/reasons";
import { addHours, hoursBetween, istClock } from "../shared/time";
import type { Level, Reading, TripPlan } from "../shared/types";
import { buildPlan, splitRoad } from "./planTrip";
import type { Providers } from "./providers";
import type { SavedTrip, Store } from "./store";

const FORECAST_REUSE_H = 3;
const REMIND_H = 2;

export type SendMessage = (chatId: number, text: string) => Promise<void>;

/** Telegram won't deliver to this chat again, for example because the person blocked the bot. */
export class ChatGone extends Error {}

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
  const { request, lang } = trip;
  const say = (en: string, hi: string) => (lang === "hi" ? hi : en);
  const clock = (iso: string) => istClock(iso, lang);
  const from = cityName(request.origin.name, lang);
  const to = cityName(request.destination.name, lang);
  const at = clock(request.departAt);
  const level = worstLevel(plan);
  const { highKm, possibleKm, notSureKm } = plan.summary;

  const lines = [
    {
      started: say(`Watching ${from} to ${to}, leaving ${at}.`, `${from} से ${to}, ${at} निकलने वाले सफ़र पर हमारी नज़र है।`),
      reminder: say(`You leave for ${to} at ${at}. Latest check:`, `आपको ${at} ${to} के लिए निकलना है। ताज़ा जाँच:`),
      changed: say(
        `The fog risk changed for ${from} to ${to}, leaving ${at}.`,
        `${from} से ${to}, ${at} निकलने वाले सफ़र में कोहरे की स्थिति बदल गई है।`,
      ),
    }[kind],
  ];
  if (RANK[level] === 0) {
    lines.push(say("No fog signs where we have readings.", "जहाँ की जानकारी है, वहाँ कोहरे के संकेत नहीं हैं।"));
    if (notSureKm > 0) lines.push(say(`We can't tell for ${notSureKm} km of the road.`, `${notSureKm} किमी सड़क के बारे में हम नहीं बता सकते।`));
  } else {
    const first = plan.stretches.find((s) => s.level === level)!;
    const where = whereabouts(first, lang);
    const when = clock(first.arriveAt);
    lines.push(
      level === "HIGH"
        ? say(`Fog likely on ${highKm} km, first ${where} around ${when}.`, `${highKm} किमी पर कोहरे के पूरे आसार हैं, सबसे पहले ${when} के आसपास ${where}।`)
        : say(`Fog possible on ${possibleKm} km, first ${where} around ${when}.`, `${possibleKm} किमी पर कोहरा हो सकता है, सबसे पहले ${when} के आसपास ${where}।`),
    );
    if (first.reasons[0]) lines.push(reasonSentences([first.reasons[0]], lang));
  }
  const missing = plan.forecastMissingKm;
  if (missing > 0) {
    lines.push(say(`The forecast didn't load for ${missing} km, so this may miss fog.`, `${missing} किमी का पूर्वानुमान नहीं मिला, इसलिए कुछ कोहरा छूट सकता है।`));
  }
  if (plan.suggestion) {
    const better = clock(plan.suggestion.departAt);
    lines.push(say(`Fewer fog warnings if you leave at ${better}.`, `${better} निकलने पर कोहरे की चेतावनियाँ कम हैं।`));
  }
  lines.push(
    say("This can change. If you can't see the road, stop somewhere off it.", "हालात बदल सकते हैं। सड़क न दिखे तो सड़क से हटकर रुक जाएँ।"),
  );
  if (kind === "started") {
    lines.push(
      say(
        "We'll message you if it changes, and about 2 hours before you leave. Send /stop to end alerts.",
        "कुछ बदला तो हम बताएँगे, और निकलने से करीब 2 घंटे पहले भी। अलर्ट बंद करने के लिए /stop भेजें।",
      ),
    );
  }
  return lines.join("\n");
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
      // Unless retrying can't help: then stop, instead of failing every 30 minutes until they leave.
      if (error instanceof ChatGone) await store.updateWatched({ ...trip, status: "stopped" }).catch(() => {});
    }
  }
  return result;
}

export const tripExpiry = (departAt: string) => Math.floor(Date.parse(addHours(departAt, 24)) / 1000);
