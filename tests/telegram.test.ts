import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Store } from "../server/store";
import type { LonLat, PointForecast, Reading, Route } from "../shared/types";

/**
 * Telegram alerts from start to finish: the real `api` and `collector` Lambda handlers and the
 * real setup script, talking to a stand-in for api.telegram.org that keeps the rules in
 * Telegram's Bot API docs. Only what needs the internet or an AWS account is replaced:
 * DynamoDB, Amazon Location and the weather feeds.
 */

const fake = vi.hoisted(() => {
  // About 100 km straight north from Delhi airport.
  const route = { distanceKm: 100, durationMin: 120, geometry: [[77.117, 28.567], [77.117, 29.467]], provider: "amazon-location" };
  return { store: null as unknown as Store, route, weather: { visibilityM: 9000, humidityPct: 70 } };
});

vi.mock("../server/dynamo", () => ({ dynamoStore: () => fake.store }));
vi.mock("../server/amazonLocation", () => ({ amazonLocationRoute: () => async () => fake.route as Route }));
vi.mock("../server/providers", async (original) => ({
  ...(await original<typeof import("../server/providers")>()),
  fetchReadings: async () => delhiAirport(),
  fetchForecast: async (points: LonLat[]) => points.map(() => forecast()),
}));
vi.mock("../server/offices", async (original) => ({
  ...(await original<typeof import("../server/offices")>()),
  fetchOfficeReadings: async () => [],
}));

const API = "https://abc123.execute-api.ap-south-1.amazonaws.com";
const BOT = "kohra_test_bot";
const TOKEN = "1234567890:AAstand-in-token-for-tests-only-xyz";
const SECRET = "test_webhook-secret_0123456789";
const departAt = "2026-12-19T23:30:00.000Z"; // 5 am IST
const trip = { origin: { name: "Delhi", lat: 28.5, lon: 77.1 }, destination: { name: "Panipat", lat: 29.4, lon: 77.1 }, departAt };

/** Clear air at Delhi airport, half-hourly, for the 30 hours before now. */
function delhiAirport(): Reading[] {
  const latest = Math.floor(Date.now() / 1_800_000) * 1_800_000;
  return Array.from({ length: 61 }, (_, i) => ({ stationId: "VIDP", observedAt: new Date(latest - i * 1_800_000).toISOString(), visibilityM: 4000 }));
}

function forecast(): PointForecast {
  const times = Array.from({ length: 72 }, (_, h) => new Date(Date.parse("2026-12-19T00:00:00Z") + h * 3_600_000).toISOString());
  return { times, visibilityM: times.map(() => fake.weather.visibilityM), humidityPct: times.map(() => fake.weather.humidityPct) };
}

/** Keeps the rules Telegram's Bot API docs give for the three things Kohra does with it. */
function standInTelegram() {
  const webhook = { url: "", secret: "", allowed: [] as string[] };
  const started = new Set<number>();
  const blocked = new Set<number>();
  const inbox = new Map<number, string[]>();
  let updates = 0;
  const refuse = (status: number, description: string) => Response.json({ ok: false, error_code: status, description }, { status });

  async function fetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.origin !== "https://api.telegram.org") throw new Error(`Nothing else should be called: ${url.origin}`);
    const [, bot, method] = url.pathname.split("/");
    if (bot !== `bot${TOKEN}`) return refuse(401, "Unauthorized");
    const body = JSON.parse(String(init?.body ?? "{}"));
    if (method === "setWebhook") {
      if (typeof body.url !== "string" || !body.url.startsWith("https://")) {
        return refuse(400, "Bad Request: bad webhook: An HTTPS URL must be provided for webhook");
      }
      if (body.secret_token !== undefined && !/^[A-Za-z0-9_-]{1,256}$/.test(body.secret_token)) {
        return refuse(400, "Bad Request: secret token contains unallowed characters");
      }
      Object.assign(webhook, { url: body.url, secret: body.secret_token ?? "", allowed: body.allowed_updates ?? [] });
      return Response.json({ ok: true, result: true, description: "Webhook was set" });
    }
    if (method === "sendMessage") {
      const chat = body.chat_id;
      // A bot can only write to people who have pressed Start.
      if (typeof chat !== "number" || !started.has(chat)) return refuse(400, "Bad Request: chat not found");
      if (blocked.has(chat)) return refuse(403, "Forbidden: bot was blocked by the user");
      if (typeof body.text !== "string" || !body.text.trim()) return refuse(400, "Bad Request: message text is empty");
      if (body.text.length > 4096) return refuse(400, "Bad Request: message is too long");
      inbox.set(chat, [...(inbox.get(chat) ?? []), body.text]);
      return Response.json({ ok: true, result: { message_id: inbox.get(chat)!.length, chat: { id: chat, type: "private" }, text: body.text } });
    }
    return refuse(404, "Not Found");
  }

  /** Someone writes to the bot, and Telegram posts the update to the webhook. */
  function userWrites(chatId: number, text: string, { languageCode = "en", secret = webhook.secret } = {}) {
    if (!webhook.url) throw new Error("No webhook has been set");
    expect(webhook.allowed).toContain("message");
    started.add(chatId);
    const command = text.startsWith("/") ? { entities: [{ offset: 0, length: text.split(" ")[0]!.length, type: "bot_command" }] } : {};
    const update = {
      update_id: ++updates,
      message: {
        message_id: updates,
        date: Math.floor(Date.now() / 1000),
        from: { id: chatId, is_bot: false, first_name: "Asha", language_code: languageCode },
        chat: { id: chatId, first_name: "Asha", type: "private" },
        text,
        ...command,
      },
    };
    return callApi(webhook.url, update, secret ? { "x-telegram-bot-api-secret-token": secret } : {});
  }

  /** Opening a t.me link and pressing Start sends the bot "/start" and the link's start value. */
  function opens(link: string, chatId: number, languageCode?: string) {
    const url = new URL(link);
    expect(url.pathname).toBe(`/${BOT}`);
    const start = url.searchParams.get("start")!;
    // Telegram allows up to 64 of these characters in a start link.
    expect(start).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
    return userWrites(chatId, `/start ${start}`, { languageCode });
  }

  const last = (chatId: number) => inbox.get(chatId)?.at(-1) ?? "";
  const count = (chatId: number) => inbox.get(chatId)?.length ?? 0;
  return { fetch, webhook, blocked, userWrites, opens, last, count };
}

const telegram = standInTelegram();
let api: (event: APIGatewayProxyEventV2) => Promise<APIGatewayProxyStructuredResultV2>;
let collector: () => Promise<void>;

/** What API Gateway hands the Lambda. It lower-cases header names. */
async function callApi(address: string, body: unknown, headers: Record<string, string> = {}) {
  const { pathname } = new URL(address);
  const event = {
    version: "2.0",
    routeKey: `POST ${pathname}`,
    rawPath: pathname,
    rawQueryString: "",
    headers: { "content-type": "application/json", ...headers },
    requestContext: { http: { method: "POST", path: pathname } },
    body: JSON.stringify(body),
    isBase64Encoded: false,
  } as unknown as APIGatewayProxyEventV2;
  const result = await api(event);
  return { status: result.statusCode!, body: JSON.parse(String(result.body)) as Record<string, string> };
}

/** The collector runs every 30 minutes and logs what it did. */
async function runCollector(at: string) {
  vi.setSystemTime(new Date(at));
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  try {
    await collector();
    return JSON.parse(String(log.mock.calls.at(-1)![0])).watched as { checked: number; sent: number; failed: number };
  } finally {
    log.mockRestore();
  }
}

let runs = 0;
/** Runs scripts/setTelegramWebhook.mjs as `node --env-file=.env scripts/setTelegramWebhook.mjs <apiUrl>` would. */
async function runSetup(apiUrl: string, env = { TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_WEBHOOK_SECRET: SECRET }) {
  const said: string[] = [];
  const argv = process.argv;
  process.argv = [argv[0]!, "scripts/setTelegramWebhook.mjs", apiUrl];
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
  const spies = [
    vi.spyOn(console, "log").mockImplementation((text) => void said.push(String(text))),
    vi.spyOn(console, "error").mockImplementation((text) => void said.push(String(text))),
    vi.spyOn(process, "exit").mockImplementation(((code?: number) => {
      throw new Error(`exit ${code}`);
    }) as typeof process.exit),
  ];
  let code: number;
  try {
    // A new address each time, so the script runs again instead of coming from the module cache.
    await import(/* @vite-ignore */ `${new URL("../scripts/setTelegramWebhook.mjs", import.meta.url).href}?run=${++runs}`);
    code = Number(process.exitCode ?? 0);
  } catch (error) {
    code = Number(/^exit (\d+)$/.exec((error as Error).message)?.[1] ?? Number.NaN);
  } finally {
    process.argv = argv;
    process.exitCode = undefined;
    for (const spy of spies) spy.mockRestore();
    vi.stubEnv("TELEGRAM_BOT_TOKEN", TOKEN);
    vi.stubEnv("TELEGRAM_WEBHOOK_SECRET", SECRET);
  }
  return { code, said: said.join("\n") };
}

beforeAll(async () => {
  const { memoryStore } = await import("../server/store");
  fake.store = memoryStore();
  // What Amplify gives both functions once TELEGRAM_BOT_NAME and the two secrets are set.
  vi.stubEnv("READINGS_TABLE", "Readings");
  vi.stubEnv("TRIPS_TABLE", "Trips");
  vi.stubEnv("TELEGRAM_BOT_NAME", BOT);
  vi.stubEnv("TELEGRAM_BOT_TOKEN", TOKEN);
  vi.stubEnv("TELEGRAM_WEBHOOK_SECRET", SECRET);
  vi.stubEnv("BEDROCK_MODEL_ID", "");
  vi.stubGlobal("fetch", telegram.fetch);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-19T15:30:00.000Z")); // 9 pm IST, the evening before
  api = (await import("../amplify/functions/api/handler")).handler;
  collector = (await import("../amplify/functions/collector/handler")).handler;
});

afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("Telegram alerts, end to end", () => {
  it("the setup script points Telegram at the API, and fails loudly when Telegram says no", async () => {
    expect(await runSetup("http://abc123.execute-api.ap-south-1.amazonaws.com")).toMatchObject({ code: 1 });
    expect(telegram.webhook.url).toBe("");

    // A secret made with base64 has characters Telegram refuses.
    const refused = await runSetup(API, { TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_WEBHOOK_SECRET: "c2VjcmV0+/x==" });
    expect(refused).toEqual({ code: 1, said: "Bad Request: secret token contains unallowed characters" });
    expect(telegram.webhook.url).toBe("");

    expect(await runSetup(`${API}/`)).toEqual({ code: 0, said: "Webhook was set" });
    expect(telegram.webhook).toEqual({ url: `${API}/telegram/webhook`, secret: SECRET, allowed: ["message"] });
  });

  it("the site says alerts are on, and its link starts them in the chat that opens it", async () => {
    expect((await callApi(`${API}/trips/plan`, trip)).body).toMatchObject({ alertsAvailable: true });
    const saved = await callApi(`${API}/trips`, trip);
    expect(saved.status).toBe(201);
    expect(saved.body.telegramLink).toBe(`https://t.me/${BOT}?start=${saved.body.tripId}`);

    expect(await telegram.opens(saved.body.telegramLink!, 111)).toEqual({ status: 200, body: {} });
    expect(telegram.last(111)).toMatch(/^Watching Delhi to Panipat, leaving 5 am\.\nNo fog signs where we have readings\./);
    expect(telegram.last(111)).toContain("Send /stop to end alerts.");

    // Someone else opening the same link doesn't take it over.
    await telegram.opens(saved.body.telegramLink!, 999);
    expect(telegram.last(999)).toContain("Someone is already watching that trip.");
    expect(telegram.count(111)).toBe(1);
  });

  it("answers in Hindi for a trip planned in Hindi, and for a Hindi Telegram before it knows the trip", async () => {
    const saved = await callApi(`${API}/trips`, { ...trip, lang: "hi" });
    await telegram.opens(saved.body.telegramLink!, 222, "en");
    expect(telegram.last(222)).toMatch(/^दिल्ली से पानीपत, सुबह 5 बजे निकलने वाले सफ़र पर हमारी नज़र है।/);

    await telegram.userWrites(444, "/start", { languageCode: "hi" });
    expect(telegram.last(444)).toContain("वेबसाइट पर अपना सफ़र जाँचें");
  });

  it("ignores anything posted without the webhook secret", async () => {
    const before = telegram.count(111);
    expect((await telegram.userWrites(111, "/stop", { secret: "guess" })).status).toBe(401);
    expect((await telegram.userWrites(111, "/stop", { secret: "" })).status).toBe(401);
    expect(telegram.count(111)).toBe(before);
  });

  it("the collector writes when the risk changes, then about 2 hours before leaving", async () => {
    expect(await runCollector("2026-12-19T16:00:00.000Z")).toEqual({ checked: 2, sent: 0, failed: 0 });

    fake.weather = { visibilityM: 300, humidityPct: 99 };
    expect(await runCollector("2026-12-19T19:00:00.000Z")).toEqual({ checked: 2, sent: 2, failed: 0 });
    expect(telegram.last(111)).toMatch(/^The fog risk changed for Delhi to Panipat, leaving 5 am\.\nFog likely on 100 km/);
    expect(telegram.last(222)).toContain("दिल्ली से पानीपत, सुबह 5 बजे निकलने वाले सफ़र में कोहरे की स्थिति बदल गई है।");

    expect(await runCollector("2026-12-19T19:30:00.000Z")).toMatchObject({ sent: 0 });
    expect(await runCollector("2026-12-19T21:30:00.000Z")).toMatchObject({ sent: 2 });
    expect(telegram.last(111)).toMatch(/^You leave for Panipat at 5 am\. Latest check:\nFog likely on 100 km/);
  });

  it("stops when someone sends /stop or blocks the bot", async () => {
    await telegram.userWrites(111, "/stop");
    expect(telegram.last(111)).toBe("Alerts stopped.");

    telegram.blocked.add(222);
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    fake.weather = { visibilityM: 9000, humidityPct: 70 };
    expect(await runCollector("2026-12-19T22:00:00.000Z")).toEqual({ checked: 1, sent: 0, failed: 1 });
    quiet.mockRestore();
    expect(await runCollector("2026-12-19T22:30:00.000Z")).toEqual({ checked: 0, sent: 0, failed: 0 });
    expect(await fake.store.watchedTrips()).toEqual([]);
  });
});
