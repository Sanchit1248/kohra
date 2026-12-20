import { randomBytes, timingSafeEqual } from "node:crypto";
import { thinLine } from "../shared/geo";
import type { PlanResponse, TripRequest } from "../shared/types";
import { fogTimeline } from "./fogNow";
import { parseTripRequest, planTrip } from "./planTrip";
import { UserError, type Providers } from "./providers";
import type { SavedTrip, Store } from "./store";
import { alertText, replan, tripExpiry, worstLevel, type SendMessage } from "./watch";

export interface ApiDeps {
  providers: Providers;
  store: Store;
  telegram: { botName: string; webhookSecret: string; send: SendMessage } | null;
  now(): string;
}

export interface ApiRequest {
  method: string;
  path: string;
  headers: Record<string, string | undefined>;
  body: string;
}

export interface ApiResult {
  status: number;
  body: unknown;
}

const MAX_BODY = 20_000;

export async function handleApi(request: ApiRequest, deps: ApiDeps): Promise<ApiResult> {
  try {
    if (request.method !== "POST") return { status: 405, body: { error: "Use POST." } };
    if (request.body.length > MAX_BODY) throw new UserError("That request is too large.", 413);
    let body: unknown;
    try {
      body = JSON.parse(request.body || "{}");
    } catch {
      throw new UserError("That request isn't valid JSON.");
    }
    if (request.path === "/trips/plan") return { status: 200, body: await plan(body, deps) };
    if (request.path === "/fog/now") return { status: 200, body: fogTimeline(await deps.providers.readings(), deps.now()) };
    if (request.path === "/trips") return { status: 201, body: await save(body, deps) };
    if (request.path === "/telegram/webhook") return await webhook(body, request.headers, deps);
    return { status: 404, body: { error: "Nothing here." } };
  } catch (error) {
    if (error instanceof UserError) return { status: error.status, body: { error: error.message } };
    console.error(error);
    return { status: 502, body: { error: "A weather or map service didn't answer. Try again in a minute." } };
  }
}

async function plan(body: unknown, deps: ApiDeps): Promise<PlanResponse> {
  const now = deps.now();
  const result = await planTrip(parseTripRequest(body, now), deps.providers, now);
  return { ...result, alertsAvailable: deps.telegram !== null };
}

async function save(body: unknown, deps: ApiDeps) {
  if (!deps.telegram) throw new UserError("Alerts aren't switched on yet.", 503);
  const now = deps.now();
  const request: TripRequest = parseTripRequest(body, now);
  const route = await deps.providers.route([request.origin, ...(request.via ?? []), request.destination]);
  const trip: SavedTrip = {
    tripId: randomBytes(12).toString("hex"),
    request,
    route: { ...route, geometry: thinLine(route.geometry, 0.5) },
    forecast: null,
    chatId: null,
    lastLevel: null,
    lastAlertAt: null,
    remindedAt: null,
    status: "waiting",
    expiresAt: tripExpiry(request.departAt),
  };
  await deps.store.saveTrip(trip);
  return { tripId: trip.tripId, telegramLink: `https://t.me/${deps.telegram.botName}?start=${trip.tripId}` };
}

/** Telegram calls this when someone taps Start or sends /stop. */
async function webhook(body: unknown, headers: ApiRequest["headers"], deps: ApiDeps): Promise<ApiResult> {
  const ok: ApiResult = { status: 200, body: {} };
  if (!deps.telegram) return { status: 404, body: { error: "Nothing here." } };
  if (!sameSecret(headers["x-telegram-bot-api-secret-token"] ?? "", deps.telegram.webhookSecret)) {
    return { status: 401, body: { error: "Not allowed." } };
  }
  const message = (body as { message?: { text?: string; chat?: { id?: number } } }).message;
  const chatId = message?.chat?.id;
  const text = message?.text?.trim() ?? "";
  if (typeof chatId !== "number") return ok;
  const { send } = deps.telegram;
  const now = deps.now();

  if (text === "/stop") {
    const mine = (await deps.store.watchedTrips()).filter((t) => t.chatId === chatId);
    for (const trip of mine) await deps.store.saveTrip({ ...trip, status: "stopped" });
    await send(chatId, mine.length ? "Alerts stopped." : "You have no trips being watched.");
    return ok;
  }

  const tripId = /^\/start ([a-f0-9]{24})$/.exec(text)?.[1];
  const trip = tripId ? await deps.store.getTrip(tripId) : null;
  if (!trip || trip.request.departAt <= now) {
    await send(chatId, "Plan a trip on the website, then tap “Watch this trip” to get alerts here.");
    return ok;
  }
  // A link belongs to whoever opened it first.
  if (trip.chatId !== null && trip.chatId !== chatId) {
    await send(chatId, "Someone is already watching that trip. Plan it again on the website to get your own alerts.");
    return ok;
  }
  const latest = await replan(trip, await deps.providers.readings().catch(() => []), deps.providers, now);
  await send(chatId, alertText(trip, latest, "started"));
  await deps.store.saveTrip({ ...trip, chatId, status: "watching", lastLevel: worstLevel(latest), lastAlertAt: now });
  return ok;
}

function sameSecret(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return expected.length > 0 && a.length === b.length && timingSafeEqual(a, b);
}

export function telegramSender(token: string): SendMessage {
  return async (chatId, text) => {
    const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text }),
      signal: AbortSignal.timeout(10_000),
    });
    // Never include the URL in the error: it contains the token.
    if (!response.ok) throw new Error(`Telegram answered ${response.status}`);
  };
}
