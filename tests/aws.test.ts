import { describe, expect, it, vi } from "vitest";
import { ConditionalCheckFailedException } from "@aws-sdk/client-dynamodb";
import type { CalculateRoutesCommandOutput, GeoRoutesClient } from "@aws-sdk/client-geo-routes";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { amazonLocationRoute, toRoute } from "../server/amazonLocation";
import { dynamoStore, packReading, packTrip, unpackReading, unpackTrip } from "../server/dynamo";
import { cachedForecast } from "../server/forecastCache";
import { memoryStore, type SavedTrip } from "../server/store";
import type { Route } from "../shared/types";

const places = [{ name: "Delhi", lat: 28.6, lon: 77.2 }, { name: "Agra", lat: 27.2, lon: 78 }, { name: "Lucknow", lat: 26.8, lon: 80.9 }];
const osrm: Route = { distanceKm: 1, durationMin: 1, geometry: [[77, 28], [78, 27]], provider: "osrm" };
const output = {
  Routes: [
    {
      Summary: { Distance: 536_000, Duration: 24_000 },
      Legs: [{ Geometry: { LineString: [[77.2, 28.6], [78, 27.2]] } }, { Geometry: { LineString: [[78, 27.2], [80.9, 26.8]] } }],
    },
  ],
} as unknown as CalculateRoutesCommandOutput;

describe("Amazon Location", () => {
  it("joins the legs into one road", () => {
    expect(toRoute(output)).toMatchObject({ distanceKm: 536, durationMin: 400, provider: "amazon-location" });
    expect(toRoute(output)!.geometry).toHaveLength(4);
    expect(toRoute({ Routes: [] } as unknown as CalculateRoutesCommandOutput)).toBeNull();
  });
  it("sends longitude first, and falls back when it fails", async () => {
    const send = vi.fn(async (_command: { input: unknown }) => output);
    const client = { send } as unknown as GeoRoutesClient;
    const fallback = vi.fn(async () => osrm);
    expect((await amazonLocationRoute(client, fallback)(places)).provider).toBe("amazon-location");
    expect(send.mock.calls[0]![0].input).toMatchObject({ Origin: [77.2, 28.6], Destination: [80.9, 26.8], Waypoints: [{ Position: [78, 27.2] }] });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    send.mockRejectedValueOnce(new Error("AccessDenied"));
    expect(await amazonLocationRoute(client, fallback)(places)).toBe(osrm);
  });
});

describe("storage", () => {
  const trip: SavedTrip = {
    tripId: "b".repeat(24), request: { origin: places[0]!, destination: places[2]!, departAt: "2026-12-19T23:30:00.000Z" },
    lang: "en", route: osrm, forecast: null, chatId: 1, lastLevel: "HIGH", lastAlertAt: null, remindedAt: null, status: "watching", expiresAt: 1,
  };
  it("packs a trip without losing anything", () => {
    expect(unpackTrip(packTrip(trip))).toEqual(trip);
  });
  it("keeps offices together, and gives every reading back unchanged", () => {
    const airport = { stationId: "VIDP", observedAt: "2026-12-20T03:00:00.000Z", visibilityM: 100 };
    const office = { ...airport, stationId: "42189" };
    expect(packReading(office)).toMatchObject({ stationId: "OFFICES", observedAt: "2026-12-20T03:00:00.000Z|42189" });
    expect([airport, office].map((r) => unpackReading(packReading(r)))).toEqual([airport, office]);
  });
  it("doesn't restart alerts someone just stopped", async () => {
    const store = memoryStore();
    await store.saveTrip({ ...trip, status: "stopped" });
    await store.updateWatched(trip);
    expect((await store.getTrip(trip.tripId))!.status).toBe("stopped");
  });
  it("stops counting descriptions at the day's limit", async () => {
    const send = vi.spyOn(DynamoDBDocumentClient.prototype, "send").mockImplementation(async () => ({}));
    const store = dynamoStore("readings", "trips");
    expect(await store.countDescription("2026-12-20", 200)).toBe(true);
    expect(send.mock.calls[0]![0].input).toMatchObject({
      Key: { tripId: "descriptions 2026-12-20" },
      ConditionExpression: "attribute_not_exists(#count) OR #count < :limit",
      ExpressionAttributeValues: { ":limit": 200, ":expires": Date.parse("2026-12-23") / 1000 },
    });
    send.mockImplementation(async () => Promise.reject(new ConditionalCheckFailedException({ message: "full", $metadata: {} })));
    expect(await store.countDescription("2026-12-20", 200)).toBe(false);
    send.mockImplementation(async () => Promise.reject(new Error("down")));
    await expect(store.countDescription("2026-12-20", 200)).rejects.toThrow("down");
    send.mockRestore();
  });

  it("asks for each forecast point once an hour", async () => {
    let clock = 0;
    const load = vi.fn(async (points: [number, number][]) => points.map((p) => ({ times: [], visibilityM: [p[0]], humidityPct: [] })));
    const forecast = cachedForecast(load, () => clock);
    await forecast([[77, 28], [78, 27]]);
    expect((await forecast([[78, 27], [80, 26]])).map((p) => p!.visibilityM[0])).toEqual([78, 80]);
    expect(load.mock.calls.map((c) => c[0].length)).toEqual([2, 1]);
    clock = 3_600_000;
    await forecast([[77, 28]]);
    expect(load).toHaveBeenCalledTimes(3);
  });
  it("keeps the points it needs when the cache fills up", async () => {
    const forecast = cachedForecast(async (points) => points.map(() => ({ times: [], visibilityM: [1], humidityPct: [] })), () => 0);
    await forecast(Array.from({ length: 2001 }, (_, i) => [70 + i / 100, 28] as [number, number]));
    expect((await forecast([[70, 28], [60, 28]])).every(Boolean)).toBe(true);
  });
  it("uses an older forecast when the service fails, but not a very old one", async () => {
    let clock = 0;
    const load = vi.fn(async (points: [number, number][]) => points.map((p) => ({ times: [], visibilityM: [p[0]], humidityPct: [] })));
    const forecast = cachedForecast(load, () => clock);
    await forecast([[77, 28]]);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    load.mockRejectedValue(new Error("busy"));
    clock = 2 * 3_600_000;
    expect((await forecast([[77, 28], [78, 27]])).map((p) => p?.visibilityM[0] ?? null)).toEqual([77, null]);
    clock = 7 * 3_600_000;
    expect(await forecast([[77, 28]])).toEqual([null]);
  });
});
