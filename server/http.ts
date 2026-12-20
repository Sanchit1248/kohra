import { randomBytes, timingSafeEqual } from "node:crypto";
import { thinLine } from "../shared/geo";
import type { Lang } from "../shared/lang";
import type { PlanResponse, TripDraft, TripRequest } from "../shared/types";
import { describeTrip, type Describer } from "./describeTrip";
import { fogTimeline } from "./fogNow";
import { parseTripRequest, planTrip } from "./planTrip";
import { UserError, type Providers } from "./providers";
import type { SavedTrip, Store } from "./store";
import { alertText, ChatGone, replan, tripExpiry, worstLevel, type SendMessage } from "./watch";

export interface ApiDeps {
  providers: Providers;
  store: Store;
  telegram: { botName: string; webhookSecret: string; send: SendMessage } | null;
  describer: Describer | null;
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
const MAX_DESCRIPTION = 300;
/** Each one costs money, and anyone can call this address. */
const DESCRIPTIONS_PER_DAY = 200;

export async function handleApi(request: ApiRequest, deps: ApiDeps): Promise<ApiResult> {
  let lang: Lang = "en";
  try {
    if (request.method !== "POST") return { status: 405, body: { error: "Use POST." } };
    if (request.body.length > MAX_BODY) throw new UserError({ en: "That request is too large.", hi: "यह अनुरोध बहुत बड़ा है।" }, 413);
    let body: unknown;
    try {
      body = JSON.parse(request.body || "{}");
    } catch {
      throw new UserError({ en: "That request isn't valid JSON.", hi: "यह अनुरोध सही JSON नहीं है।" });
    }
    if ((body as { lang?: unknown } | null)?.lang === "hi") lang = "hi";
    if (request.path === "/trips/plan") return { status: 200, body: await plan(body, deps) };
    if (request.path === "/fog/now") return { status: 200, body: fogTimeline(await deps.providers.readings(), deps.now()) };
    if (request.path === "/trips/describe") return { status: 200, body: await describe(body, deps) };
    if (request.path === "/trips") return { status: 201, body: await save(body, lang, deps) };
    if (request.path === "/telegram/webhook") return await webhook(body, request.headers, deps);
    return { status: 404, body: { error: "Nothing here." } };
  } catch (error) {
    if (error instanceof UserError) return { status: error.status, body: { error: error.words[lang] } };
    console.error(error);
    const words = {
      en: "A weather or map service didn't answer. Try again in a minute.",
      hi: "मौसम या नक्शे की सेवा ने जवाब नहीं दिया। एक मिनट बाद फिर कोशिश करें।",
    };
    return { status: 502, body: { error: words[lang] } };
  }
}

async function plan(body: unknown, deps: ApiDeps): Promise<PlanResponse> {
  const now = deps.now();
  const result = await planTrip(parseTripRequest(body, now), deps.providers, now);
  return { ...result, alertsAvailable: deps.telegram !== null, describeAvailable: deps.describer !== null };
}

async function describe(body: unknown, deps: ApiDeps): Promise<TripDraft> {
  if (!deps.describer) {
    throw new UserError({ en: "This isn't switched on yet. Fill in the boxes instead.", hi: "यह सुविधा अभी चालू नहीं है। नीचे के खाने भरें।" }, 503);
  }
  const { text } = body as { text?: unknown };
  if (typeof text !== "string" || !text.trim()) {
    throw new UserError({ en: "Write where you're going first.", hi: "पहले लिखें कि जाना कहाँ है।" });
  }
  if (text.length > MAX_DESCRIPTION) {
    throw new UserError({ en: `Keep it under ${MAX_DESCRIPTION} letters.`, hi: `${MAX_DESCRIPTION} अक्षरों से कम में लिखें।` });
  }
  const now = deps.now();
  if (!(await deps.store.countDescription(now.slice(0, 10), DESCRIPTIONS_PER_DAY))) {
    throw new UserError({ en: "This has been used a lot today. Fill in the boxes instead.", hi: "आज इसका इस्तेमाल बहुत हो चुका है। नीचे के खाने भरें।" }, 429);
  }
  return describeTrip(text.trim(), now, deps.describer);
}

async function save(body: unknown, lang: Lang, deps: ApiDeps) {
  if (!deps.telegram) throw new UserError({ en: "Alerts aren't switched on yet.", hi: "अलर्ट अभी चालू नहीं हैं।" }, 503);
  const now = deps.now();
  const request: TripRequest = parseTripRequest(body, now);
  const route = await deps.providers.route([request.origin, ...(request.via ?? []), request.destination]);
  const trip: SavedTrip = {
    tripId: randomBytes(12).toString("hex"),
    request,
    lang,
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
  const message = (body as { message?: { text?: string; chat?: { id?: number }; from?: { language_code?: string } } }).message;
  const chatId = message?.chat?.id;
  const text = message?.text?.trim() ?? "";
  if (typeof chatId !== "number") return ok;
  const { send } = deps.telegram;
  const now = deps.now();
  /** Until we know which trip it's about, go by the language their Telegram is in. */
  const theirs: Lang = message?.from?.language_code?.startsWith("hi") ? "hi" : "en";

  if (text === "/stop") {
    const mine = (await deps.store.watchedTrips()).filter((t) => t.chatId === chatId);
    for (const trip of mine) await deps.store.saveTrip({ ...trip, status: "stopped" });
    const words = mine.length
      ? { en: "Alerts stopped.", hi: "अलर्ट बंद कर दिए।" }
      : { en: "You have no trips being watched.", hi: "अभी आपके किसी सफ़र पर अलर्ट चालू नहीं है।" };
    await send(chatId, words[mine[0]?.lang ?? theirs]);
    return ok;
  }

  const tripId = /^\/start ([a-f0-9]{24})$/.exec(text)?.[1];
  const trip = tripId ? await deps.store.getTrip(tripId) : null;
  if (!trip || trip.request.departAt <= now) {
    const words = {
      en: "Plan a trip on the website, then tap “Alert me if this changes” to get alerts here.",
      hi: "यहाँ अलर्ट पाने के लिए वेबसाइट पर अपना सफ़र जाँचें, फिर “बदलाव हो तो मुझे बताएँ” दबाएँ।",
    };
    await send(chatId, words[trip?.lang ?? theirs]);
    return ok;
  }
  // A link belongs to whoever opened it first.
  if (trip.chatId !== null && trip.chatId !== chatId) {
    const words = {
      en: "Someone is already watching that trip. Plan it again on the website to get your own alerts.",
      hi: "इस सफ़र के अलर्ट पहले से किसी और को मिल रहे हैं। अपने अलर्ट के लिए वेबसाइट पर सफ़र दोबारा जाँचें।",
    };
    await send(chatId, words[trip.lang]);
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
    if (response.status === 403) throw new ChatGone("Telegram answered 403");
    if (!response.ok) throw new Error(`Telegram answered ${response.status}`);
  };
}
