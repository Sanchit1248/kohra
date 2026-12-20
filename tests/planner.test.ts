import { afterEach, describe, expect, it, vi } from "vitest";
import { cumulativeKm, sliceByKm } from "../shared/geo";
import { AIRPORT_IDS, STATION_BY_ID } from "../shared/stations";
import type { LonLat, PointForecast, Reading, Route } from "../shared/types";
import { handleApi, type ApiDeps } from "../server/http";
import { buildPlan, parseTripRequest, splitRoad } from "../server/planTrip";
import { officeVisibility, parseOfficeReports } from "../server/offices";
import { averageHumidity, fetchForecast, fetchReadings, parseMetars, parseVisibility } from "../server/providers";
import { fogTimeline } from "../server/fogNow";
import { stopsAlong } from "../server/stops";
import { collect, currentReadings } from "../server/readings";
import { memoryStore, type SavedTrip } from "../server/store";
import { reasonText } from "../shared/reasons";
import { decideAlert, watchTrips } from "../server/watch";

const now = "2026-12-19T15:30:00.000Z"; // 9 pm IST
const departAt = "2026-12-19T23:30:00.000Z"; // 5 am IST
// About 100 km straight north from Delhi airport.
const geometry: LonLat[] = [[77.117, 28.567], [77.117, 29.467]];
const route: Route = { distanceKm: 100, durationMin: 120, geometry, provider: "osrm" };

const times = Array.from({ length: 72 }, (_, h) => new Date(Date.parse("2026-12-19T00:00:00Z") + h * 3_600_000).toISOString());
const forecast = (visibility: number, humidity: number): PointForecast => ({
  times,
  visibilityM: times.map(() => visibility),
  humidityPct: times.map(() => humidity),
});
const reading = (observedAt: string, visibilityM: number, stationId = "VIDP"): Reading => ({ stationId, observedAt, visibilityM });
/** Half-hourly readings for the 30 hours before `now`. */
const history = (visibilityM: number): Reading[] =>
  Array.from({ length: 61 }, (_, i) => reading(new Date(Date.parse(now) - i * 1_800_000).toISOString(), visibilityM));

const plan = (change: Partial<Parameters<typeof buildPlan>[0]> = {}) => {
  const sections = splitRoad(geometry);
  return buildPlan({ route, sections, forecasts: sections.map(() => forecast(9000, 70)), readings: history(4000), departAt, now, ...change });
};

describe("planner", () => {
  it("splits the road into even stretches that cover all of it", () => {
    const sections = splitRoad(geometry);
    expect(sections).toHaveLength(5);
    expect(sections[0]!.fromKm).toBe(0);
    expect(sections[4]!.toKm).toBeCloseTo(100, 0);
    const line = cumulativeKm(geometry);
    expect(sliceByKm(geometry, line, 20, 40)).toHaveLength(2);
  });

  it("judges each stretch at the time you reach it", () => {
    const { stretches } = plan();
    expect(stretches[0]!.arriveAt).toBe("2026-12-19T23:42:00.000Z");
    expect(stretches[4]!.arriveAt).toBe("2026-12-20T01:18:00.000Z");
    expect(stretches.map((s) => s.level)).toEqual(["NO_SIGNS", "NO_SIGNS", "NOT_SURE", "NOT_SURE", "NOT_SURE"]);
  });

  it("never uses a reading from after the check", () => {
    const later = reading("2026-12-19T16:00:00.000Z", 50);
    const result = plan({ readings: [...history(4000), later] });
    expect(result.dataUpdatedAt).toBe(now);
    expect(result.summary.highKm).toBe(0);
  });

  it("says not sure when every source is down", () => {
    const sections = splitRoad(geometry);
    const result = plan({ readings: [], forecasts: sections.map(() => null) });
    expect(new Set(result.stretches.map((s) => s.level))).toEqual(new Set(["NOT_SURE"]));
    expect(result.suggestion).toBeNull();
    expect(result.forecastMissingKm).toBe(100);
  });

  it("uses the nearest place that has the reading it needs", () => {
    const sections = splitRoad(geometry);
    const airport = STATION_BY_ID.get("VIDP")!;
    // Right beside the road, but it reported only at 8:30 am.
    const office = { ...STATION_BY_ID.get("42176")!, lat: 28.6, lon: 77.1 };
    const seen = reading("2026-12-19T03:00:00.000Z", 25, office.id);
    const all = { stations: [airport, office], readings: [...history(4000), seen], forecasts: sections.map(() => forecast(9000, 99)) };
    const early = plan(all).stretches[0]!;
    expect(early).toMatchObject({ level: "POSSIBLE", nearestStation: { city: "Rohtak" } });
    const later = plan({ ...all, departAt: "2026-12-20T02:45:00.000Z" }).stretches[0]!;
    expect(later).toMatchObject({ level: "HIGH", evidence: { from: "lastNight", visibilityM: 25 } });
    expect(later.reasons.map((r) => reasonText(r, "en"))).toContain("Rohtak weather office had under 50 m at this hour a day earlier");
  });

  it("says how much forecast is missing, and suggests nothing on half the facts", () => {
    const humidEarly: PointForecast = { ...forecast(9000, 70), humidityPct: times.map((t) => (t < "2026-12-20T03:00:00.000Z" ? 99 : 70)) };
    const sections = splitRoad(geometry);
    expect(plan().forecastMissingKm).toBe(0);
    expect(plan({ forecasts: sections.map(() => humidEarly) }).suggestion).not.toBeNull();
    const partial = plan({ forecasts: sections.map((_, i) => (i === 4 ? null : humidEarly)) });
    expect(partial.forecastMissingKm).toBe(20);
    expect(partial.suggestion).toBeNull();
  });

  it("waits and tries the forecast again before giving up", async () => {
    const busy = () => new Response("{}", { status: 429 });
    const good = () => Response.json({ hourly: { time: ["2026-12-20T00:00"], visibility_ukmo_seamless: [200], relative_humidity_2m_ukmo_seamless: [99] } });
    const web = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(busy()).mockResolvedValueOnce(busy()).mockResolvedValueOnce(good());
    expect((await fetchForecast([[77, 28]], [0, 0]))[0]!.visibilityM).toEqual([200]);
    web.mockImplementation(async () => busy());
    await expect(fetchForecast([[77, 28]], [0, 0])).rejects.toThrow("answered 429");
    expect(web).toHaveBeenCalledTimes(6);
    web.mockRestore();
  });

  it("suggests the first hour with fewer warnings, or nothing", () => {
    const humidUntil = (hour: string): PointForecast => ({ ...forecast(9000, 70), humidityPct: times.map((t) => (t < hour ? 99 : 70)) });
    const sections = splitRoad(geometry);
    const better = plan({ forecasts: sections.map(() => humidUntil("2026-12-20T03:00:00.000Z")) });
    expect(better.summary.possibleKm).toBe(100);
    expect(better.suggestion).toEqual({ departAt: "2026-12-20T03:30:00.000Z", highKm: 0, possibleKm: 0 });
    expect(plan().suggestion).toBeNull();
    expect(plan({ forecasts: sections.map(() => forecast(300, 99)) }).suggestion).toBeNull();
  });
});

describe("input", () => {
  const good = { origin: { name: "A", lat: 28, lon: 77 }, destination: { name: "B", lat: 27, lon: 80 }, departAt };
  it("accepts a good trip and explains a bad one", () => {
    expect(parseTripRequest(good, now).via).toEqual([]);
    expect(() => parseTripRequest({ ...good, origin: { name: "A" } }, now)).toThrow("Choose a start");
    expect(() => parseTripRequest({ ...good, destination: { name: "Paris", lat: 48, lon: 2 } }, now)).toThrow("India");
    expect(() => parseTripRequest({ ...good, destination: { ...good.origin, name: "B" } }, now)).toThrow("same place");
    expect(() => parseTripRequest({ ...good, via: [good.origin] }, now)).toThrow("twice in a row");
    expect(parseTripRequest({ ...good, via: [good.destination], destination: good.origin }, now).via).toHaveLength(1);
    expect(() => parseTripRequest({ ...good, departAt: "soon" }, now)).toThrow("when you want to leave");
    expect(() => parseTripRequest({ ...good, departAt: "2026-12-19T10:00:00Z" }, now)).toThrow("already passed");
    expect(() => parseTripRequest({ ...good, departAt: "2026-12-22T10:00:00Z" }, now)).toThrow("16 hours");
  });
  it("reads visibility in miles", () => {
    expect([0.06, "6+", 0, null, "", "M"].map(parseVisibility)).toEqual([97, 9656, 0, null, null, null]);
    expect(parseMetars([{ icaoId: "VIDP", obsTime: 1797687000, visib: 0.62 }, { icaoId: "VIDP", visib: 1 }, {}])).toEqual([
      { stationId: "VIDP", observedAt: "2026-12-19T13:30:00.000Z", visibilityM: 998 },
    ]);
  });
});

describe("fuel pumps", () => {
  // Driving north, so the left side is west.
  const at = (km: number, metresWest: number): [number, number, string, number] => [28.567 + km / 111.32, 77.117 - metresWest / (111_320 * Math.cos((28.7 * Math.PI) / 180)), "HP", 0];
  it("keeps pumps on the left of the road, in order", () => {
    const rows = [at(50, 60), at(20, 60), at(30, -60), at(35, 400), at(10, -10)];
    expect(stopsAlong(geometry, rows).map((s) => s.km)).toEqual([10, 20, 50]);
    expect(stopsAlong([...geometry].reverse(), rows).map((s) => s.km)).toEqual([70, 90]);
  });
  it("keeps the last one of a cluster", () => {
    expect(stopsAlong(geometry, [at(40.1, 50), at(41, 50), at(43, 50)]).map((s) => s.km)).toEqual([43]);
  });
});

describe("fog now", () => {
  const at = (hours: number) => new Date(Date.parse(now) - hours * 3_600_000).toISOString();
  it("plays back each town once, hour by hour, and never from the future", () => {
    // It is exactly 9 pm in India, so "now" is the last whole hour.
    const { marks, places } = fogTimeline([reading(at(0.5), 3000, "VIAR"), reading(at(12), 25, "42071"), reading(at(40), 10, "VIAR"), reading(at(6), 700, "42189"), reading(at(-1), 5, "VIAR")], now);
    expect([marks.length, marks[0], marks.at(-1)]).toEqual([24, at(23), now]);
    expect(places.map((p) => [p.city, p.kind])).toEqual([["Amritsar", "airport"], ["Bareilly", "office"]]);
    const amritsar = places[0]!.seen;
    expect([amritsar[23], amritsar[22], amritsar[11], amritsar[8], amritsar[7], amritsar[10]]).toEqual([[3000, 30], null, [25, 0], null, null, null]);
    expect(places[1]!.seen.slice(16, 23)).toEqual([null, [700, 0], [700, 60], [700, 120], [700, 180], null, null]);
  });
  it("ends on this moment when it isn't a whole hour", () => {
    expect(fogTimeline([], at(-0.4)).marks.slice(-2)).toEqual([now, at(-0.4)]);
  });
});

describe("weather office reports", () => {
  it("reads the visibility code", () => {
    expect(["90", "91", "94", "05", "60", "//", "55", undefined].map(officeVisibility)).toEqual([25, 100, 1500, 500, 10_000, null, null, null]);
  });
  it("keeps offices we know and skips empty reports", () => {
    const text = ["42189,2026,12,20,03,00,AAXX 20034 42189 32590 60000 11026=", "42189,2026,12,20,06,00,AAXX 20064 42189 NIL=", "42001,2026,12,20,03,00,AAXX 20034 42001 32590 60000=", "Status: no data"];
    expect(parseOfficeReports(text.join("\n"))).toEqual([{ stationId: "42189", observedAt: "2026-12-20T03:00:00.000Z", visibilityM: 25 }]);
  });
});

describe("collector", () => {
  const none = async () => [] as Reading[];
  const down = async () => Promise.reject(new Error("down"));
  it("fills in office history first, then asks for less, and saves only what is new", async () => {
    const store = memoryStore();
    const put = vi.spyOn(store, "putReadings");
    const sources = { airports: vi.fn(async () => history(4000)), offices: vi.fn(async (_hours: number) => [reading("2026-12-18T15:00:00.000Z", 100, "42189")]) };
    expect(await collect(store, now, sources)).toBe(62);
    expect(await collect(store, now, sources)).toBe(0);
    expect(sources.offices.mock.calls).toEqual([[30], [7]]);
    expect(put.mock.lastCall![0]).toEqual([]);
    expect(await currentReadings(store, now, sources)).toHaveLength(62);
    expect(sources.airports).toHaveBeenCalledTimes(2);
  });
  it("keeps airport readings when the offices are down, and the other way round", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await collect(memoryStore(), now, { airports: async () => history(4000), offices: down })).toBe(61);
    expect(await collect(memoryStore(), now, { airports: down, offices: async () => [reading(now, 100, "42189")] })).toBe(1);
  });
  it("falls back to live data when saved readings are old, and survives an outage", async () => {
    const broken = { ...memoryStore(), recentReadings: async () => Promise.reject(new Error("no table")) };
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    expect(await currentReadings(broken, now, { airports: async () => history(100), offices: none })).toHaveLength(61);
    const store = memoryStore();
    await store.putReadings(history(4000));
    const later = "2026-12-19T18:00:00.000Z";
    expect(await currentReadings(store, later, { airports: async () => [reading(later, 100)], offices: none })).toContainEqual(reading(later, 100));
    expect((await currentReadings(store, later, { airports: down, offices: down })).length).toBeGreaterThan(0);
  });
});

describe("alerts", () => {
  const trip: SavedTrip = {
    tripId: "a".repeat(24),
    request: { origin: { name: "Delhi", lat: 28.5, lon: 77.1 }, destination: { name: "Panipat", lat: 29.4, lon: 77.1 }, departAt },
    lang: "en", route, forecast: null, chatId: 7, lastLevel: "NO_SIGNS", lastAlertAt: now, remindedAt: null, status: "watching", expiresAt: 0,
  };
  it("sends on a change, once before leaving, and never after", () => {
    expect(decideAlert(trip, "NOT_SURE", now)).toBeNull();
    expect(decideAlert(trip, "HIGH", now)).toBe("changed");
    expect(decideAlert({ ...trip, lastLevel: "HIGH" }, "HIGH", now)).toBeNull();
    expect(decideAlert(trip, "NO_SIGNS", "2026-12-19T21:30:00.000Z")).toBe("reminder");
    expect(decideAlert({ ...trip, remindedAt: now }, "NO_SIGNS", "2026-12-19T22:00:00.000Z")).toBeNull();
    expect(decideAlert(trip, "HIGH", departAt)).toBeNull();
  });
  it("doesn't say the risk dropped just because the forecast failed", async () => {
    const store = memoryStore();
    await store.saveTrip({ ...trip, lastLevel: "HIGH" });
    const send = vi.fn(async (_chat: number, _text: string) => {});
    const down = { forecast: async (points: LonLat[]) => points.map(() => null) };
    expect((await watchTrips(store, history(4000), down, send, now)).sent).toBe(0);
    const back = { forecast: async (points: LonLat[]) => points.map(() => forecast(9000, 70)) };
    expect((await watchTrips(store, history(4000), back, send, "2026-12-19T18:30:00.000Z")).sent).toBe(1);
  });
  it("doesn't repeat itself, and retries if Telegram fails", async () => {
    const store = memoryStore();
    await store.saveTrip(trip);
    const providers = { forecast: vi.fn(async (points: LonLat[]) => points.map(() => forecast(300, 99))) };
    const send = vi.fn(async (_chat: number, _text: string) => {});
    send.mockRejectedValueOnce(new Error("Telegram answered 500"));
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    expect((await watchTrips(store, history(4000), providers, send, now)).failed).toBe(1);
    expect((await watchTrips(store, history(4000), providers, send, now)).sent).toBe(1);
    expect((await watchTrips(store, history(4000), providers, send, now)).sent).toBe(0);
    expect(send.mock.calls[1]![1]).toContain("Fog likely on 100 km, first near Delhi around 5:12 am.");
    await watchTrips(store, history(4000), providers, send, departAt);
    expect((await store.getTrip(trip.tripId))!.status).toBe("stopped");
  });
});

describe("API", () => {
  const deps = (telegram = true) => {
    const send = vi.fn(async (_chat: number, _text: string) => {});
    const api: ApiDeps = {
      providers: { route: async () => route, forecast: async (p) => p.map(() => forecast(9000, 70)), readings: async () => history(4000) },
      store: memoryStore(),
      telegram: telegram ? { botName: "fog_bot", webhookSecret: "s3cret", send } : null,
      describer: null,
      now: () => now,
    };
    const post = (path: string, body: unknown, headers = {}) => handleApi({ method: "POST", path, headers, body: JSON.stringify(body) }, api);
    return { api, post, send };
  };
  const trip = { origin: { name: "Delhi", lat: 28.5, lon: 77.1 }, destination: { name: "Panipat", lat: 29.4, lon: 77.1 }, departAt };
  const hook = { "x-telegram-bot-api-secret-token": "s3cret" };

  it("plans, and reports problems in plain words", async () => {
    const { post } = deps(false);
    expect(await post("/trips/plan", trip)).toMatchObject({ status: 200, body: { distanceKm: 100, alertsAvailable: false } });
    expect(await post("/trips/plan", {})).toEqual({ status: 400, body: { error: "Choose a start from the list." } });
    expect((await post("/trips", trip)).status).toBe(503);
    expect((await post("/nope", {})).status).toBe(404);
  });

  it("links a trip to one Telegram chat, then stops on request", async () => {
    const { api, post, send } = deps();
    const saved = (await post("/trips", trip)).body as { tripId: string; telegramLink: string };
    expect(saved.telegramLink).toBe(`https://t.me/fog_bot?start=${saved.tripId}`);
    const message = (id: number, text: string) => ({ message: { chat: { id }, text } });
    expect((await post("/telegram/webhook", message(1, `/start ${saved.tripId}`))).status).toBe(401);
    await post("/telegram/webhook", message(1, `/start ${saved.tripId}`), hook);
    expect(await api.store.getTrip(saved.tripId)).toMatchObject({ chatId: 1, status: "watching" });
    await post("/telegram/webhook", message(2, `/start ${saved.tripId}`), hook);
    expect(send.mock.lastCall![1]).toContain("already watching");
    await post("/telegram/webhook", message(1, "/stop"), hook);
    expect(await api.store.watchedTrips()).toEqual([]);
  });
});

describe("asking for airport readings", () => {
  const now = Date.parse("2026-12-19T20:00:00Z") / 1000;
  /** Like the real service: newest first, two readings an hour, and never more than 400 rows. */
  const service = (url: string) => {
    const query = new URL(url).searchParams;
    const hours = Number(query.get("hours"));
    const rows = Array.from({ length: hours * 2 }, (_, i) => now - i * 1800).flatMap((obsTime) =>
      query.get("ids")!.split(",").map((icaoId) => ({ icaoId, obsTime, visib: 1 })),
    );
    return Response.json(rows.slice(0, 400));
  };
  afterEach(() => void vi.unstubAllGlobals());

  it("gets all 30 hours for every airport, though one answer stops at 400 rows", async () => {
    vi.stubGlobal("fetch", async (url: string) => service(url));
    const readings = await fetchReadings(30);
    for (const id of AIRPORT_IDS) expect(readings.filter((r) => r.stationId === id)).toHaveLength(60);
  });
  it("keeps the other airports when one request fails, but not when all do", async () => {
    vi.stubGlobal("fetch", async (url: string) => {
      if (url.includes("VIDP")) throw new Error("down");
      return service(url);
    });
    const ids = new Set((await fetchReadings(3)).map((r) => r.stationId));
    expect(ids.has("VIDP")).toBe(false);
    expect(ids.size).toBeGreaterThan(5);
    vi.stubGlobal("fetch", async () => Promise.reject(new Error("down")));
    await expect(fetchReadings(3)).rejects.toThrow("down");
  });
});

describe("asking for the forecast", () => {
  afterEach(() => void vi.unstubAllGlobals());

  it("averages the humidity of both forecasts", async () => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      asked.push(new URL(url).searchParams.get("models")!);
      return Response.json({
        hourly: {
          time: ["2026-12-19T00:00", "2026-12-19T01:00"],
          visibility_ukmo_seamless: [400, 9000],
          visibility_ecmwf_ifs025: [null, null],
          relative_humidity_2m_ukmo_seamless: [88, 60],
          relative_humidity_2m_ecmwf_ifs025: [94, null],
        },
      });
    });
    expect(await fetchForecast([[77.1, 28.6]])).toEqual([
      { times: ["2026-12-19T00:00:00.000Z", "2026-12-19T01:00:00.000Z"], visibilityM: [400, 9000], humidityPct: [91, null] },
    ]);
    expect(asked).toEqual(["ukmo_seamless,ecmwf_ifs025"]);
  });
  it("calls humidity missing, not dry, when either forecast is missing", () => {
    expect(averageHumidity([95, null, 50], [null, 95, 60])).toEqual([null, null, 55]);
    expect(averageHumidity([95, 96], undefined)).toEqual([null, null]);
  });
});
