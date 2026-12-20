import { describe, expect, it } from "vitest";
import type { DepartureOption, Level, LonLat, RiskSummary, Stretch, TripPlan, TripRequest } from "../shared/types";
import { addRoad, compareRoads, formatDuration, isSameRoad, otherRoutes } from "../src/compareRoads";
import { googleMapsLink, shareText } from "../src/tripLink";

const delhi = { name: "Delhi", lat: 28.614, lon: 77.209 };
const agra = { name: "Agra", lat: 27.18, lon: 77.96 };
const lucknow = { name: "Lucknow", lat: 26.847, lon: 80.946 };
const departAt = "2026-12-19T23:30:00.000Z"; // 5 am IST on the 20th
const trip: TripRequest = { origin: delhi, via: [agra], destination: lucknow, departAt };
const risk = (highKm: number, possibleKm: number, notSureKm: number, noSignsKm = 0): RiskSummary => ({ highKm, possibleKm, notSureKm, noSignsKm });

describe("other roads", () => {
  const throughAgra: LonLat[] = [[77.209, 28.614], [77.96, 27.18], [79.02, 26.9], [80.946, 26.847]];
  it("offers the direct road and towns that are on the way but not on this road", () => {
    const routes = otherRoutes(trip, throughAgra);
    expect(routes[0]).toEqual([]);
    expect(routes.length).toBeGreaterThan(1);
    expect(routes.length).toBeLessThanOrEqual(3);
    const names = routes.flat().map((p) => p.name);
    expect(names).not.toContain("Agra");
    expect(names).not.toContain("Jaipur");
    expect(names).not.toContain("Lucknow");
  });
  it("has nothing to offer on a short trip", () => {
    const short = { ...trip, via: [], destination: { name: "Gurgaon", lat: 28.46, lon: 77.03 } };
    expect(otherRoutes(short, [[77.209, 28.614], [77.03, 28.46]])).toEqual([]);
  });
  it("knows when two roads are really one", () => {
    const line = (lat: number): LonLat[] => Array.from({ length: 101 }, (_, i) => [77 + i * 0.03, lat]);
    expect(isSameRoad(line(28), line(28.02))).toBe(true);
    expect(isSameRoad(line(28), line(28.3))).toBe(false);
  });
});

describe("roads arriving in any order", () => {
  const road = (name: string, lat: number, durationMin: number) => ({
    name,
    plan: { durationMin, geometry: Array.from({ length: 101 }, (_, i): LonLat => [77 + i * 0.03, lat]) },
  });
  const asked = road("Through Agra", 27, 392);
  const direct = road("Direct road", 28, 304);
  const budaun = road("Through Budaun", 28.01, 330); // the same highway as the direct road
  const names = (list: { name: string }[]) => list.map((r) => r.name);
  it("keeps the quicker of two that are really one, whichever answers first", () => {
    expect(names([direct, budaun].reduce(addRoad, [asked]))).toEqual(["Through Agra", "Direct road"]);
    expect(names([budaun, direct].reduce(addRoad, [asked]))).toEqual(["Through Agra", "Direct road"]);
  });
  it("never replaces the road that was asked for", () => {
    expect(names(addRoad([budaun], direct))).toEqual(["Through Budaun"]);
  });
});

describe("comparing roads", () => {
  const road = (name: string, durationMin: number, summary: RiskSummary) => ({ name, durationMin, summary });
  it("names the road with fewest warnings, and admits when it knows less about it", () => {
    const { best, text } = compareRoads([road("Through Agra", 392, risk(0, 119, 297)), road("Direct road", 304, risk(0, 373, 59))], "5 am");
    expect(best).toEqual([0]);
    expect(text).toBe(
      "The road through Agra has the fewest fog warnings at 5 am. It takes about 1 h 30 min longer than the quickest road. But we can't tell for 297 km of it, so it could have fog we don't know about.",
    );
  });
  it("doesn't send anyone the long way round for a gap that's only rounding", () => {
    // Delhi to Amritsar, as the live API answered on 20 December 2026.
    const direct = road("Direct road", 351, risk(0, 61, 306));
    const panipat = road("Through Panipat", 388, risk(0, 59, 276));
    const ludhiana = road("Through Ludhiana", 357, risk(0, 79, 296));
    expect(compareRoads([direct, panipat], "5 am")).toEqual({ best: [], text: "These roads have about the same fog warnings at 5 am." });
    expect(compareRoads([direct, panipat, ludhiana], "5 am")).toEqual({
      best: [0, 1],
      text: "The direct road and the road through Panipat have the fewest fog warnings at 5 am, with little between them.",
    });
  });
  it("doesn't pick a winner when the roads are mixed, or have no warnings", () => {
    const mixed = compareRoads([road("Through Agra", 300, risk(20, 99, 0)), road("Direct road", 300, risk(0, 373, 0))], "5 am");
    expect(mixed.best).toEqual([]);
    expect(mixed.text).toContain("No road is clearly better");
    const none = compareRoads([road("Through Agra", 300, risk(0, 0, 90, 400)), road("Direct road", 200, risk(0, 0, 10, 480))], "5 am");
    expect(none).toEqual({ best: [], text: "No road has a fog warning at 5 am, where we can check." });
  });
  it("never lets a road win because we couldn't check it", () => {
    const agra = road("Through Agra", 392, risk(0, 119, 297, 120));
    const direct = road("Direct road", 304, risk(0, 373, 59, 59));
    const unchecked = road("Through Hardoi", 359, risk(0, 0, 486));
    const three = compareRoads([agra, direct, unchecked], "5 am");
    expect(three.best).toEqual([0]);
    expect(three.text).toContain("We couldn't check the road through Hardoi for fog.");
    expect(compareRoads([agra, unchecked], "5 am")).toEqual({
      best: [],
      text: "There's nothing to compare at 5 am. We couldn't check the road through Hardoi for fog.",
    });
    expect(compareRoads([unchecked, road("Direct road", 304, risk(0, 0, 492))], "5 am").text).not.toContain("No road has a fog warning");
  });
  it("writes durations people can read", () => {
    expect([4, 58, 60, 392].map(formatDuration)).toEqual(["5 min", "1 h", "1 h", "6 h 30 min"]);
  });
});

describe("directions", () => {
  it("opens Google Maps through the same town", () => {
    const url = new URL(googleMapsLink(trip));
    expect(Object.fromEntries(url.searchParams)).toEqual({
      api: "1", origin: "28.614,77.209", destination: "26.847,80.946", travelmode: "driving", waypoints: "27.18,77.96",
    });
    expect(googleMapsLink({ ...trip, via: [] })).not.toContain("waypoints");
  });
});

describe("the message people send", () => {
  const stretch = (level: Level, fromKm: number, city: string | null): Stretch => ({
    index: 0, fromKm, toKm: fromKm + 20, mid: { lat: 27, lon: 78 }, arriveAt: "2026-12-20T01:18:00.000Z", level, reasons: [], evidence: null,
    nearestStation: city ? { id: "X", city, distanceKm: 10 } : null,
  });
  const option = (at: string, summary: RiskSummary, stretches: Stretch[]): DepartureOption => ({ departAt: at, summary, stretches });
  const plan = (options: DepartureOption[], suggestion: TripPlan["suggestion"]): TripPlan => ({
    distanceKm: 536, durationMin: 392, geometry: [], routeProvider: "osrm", stops: [], forecastMissingKm: 0, stretches: options[0]!.stretches, summary: options[0]!.summary,
    options, suggestion, dataUpdatedAt: null, plannedAt: "2026-12-19T18:36:00.000Z",
  });
  const five = option(departAt, risk(20, 99, 297), [stretch("NO_SIGNS", 0, "Delhi"), stretch("POSSIBLE", 139, null), stretch("HIGH", 159, "Agra")]);
  const eight = option("2026-12-20T02:30:00.000Z", risk(0, 0, 297, 239), [stretch("NOT_SURE", 0, null)]);
  const nine = option("2026-12-20T03:30:00.000Z", risk(0, 0, 200, 336), [stretch("NOT_SURE", 0, null)]);
  const both = plan([five, eight, nine], { departAt: eight.departAt, highKm: 0, possibleKm: 0 });

  it("gives the risk, the gaps, the better time and when it was checked", () => {
    expect(shareText(trip, both, 0, "LINK").split("\n")).toEqual([
      "Delhi to Lucknow through Agra, leaving Sun, 20 Dec at 5 am.",
      "Of 536 km, fog is likely on 20 km and possible on 99 km. The first “likely” part is near Agra around 6:48 am.",
      "We can't tell for 297 km.",
      "Fewer fog warnings if you leave at 8 am.",
      "Checked at 12:06 am, Sun, 20 Dec. This can change, so check again before leaving: LINK",
    ]);
  });
  it("keeps it to one sentence when there's one kind of warning", () => {
    const only = plan([option(departAt, risk(0, 119, 0), [stretch("POSSIBLE", 139, null)])], null);
    expect(shareText(trip, only, 0, "LINK").split("\n")[1]).toBe("Of 536 km, fog is possible on 119 km, first about 139 km in around 6:48 am.");
  });
  it("doesn't say there are no fog signs when nothing could be checked", () => {
    const blind = plan([option(departAt, risk(0, 0, 536), [stretch("NOT_SURE", 0, null)])], null);
    const text = shareText(trip, blind, 0, "LINK");
    expect(text).toContain("We can't tell if there'll be fog on this road.");
    expect(text).not.toContain("No fog signs");
  });
  it("never calls a road safe, and only offers a time that is really better", () => {
    const text = shareText({ ...trip, via: [] }, both, 2, "LINK");
    expect(text).toContain("Delhi to Lucknow, leaving Sun, 20 Dec at 9 am.\nNo fog signs where we can check.\nWe can't tell for 200 km.");
    expect(text).not.toContain("Fewer");
    expect(text).not.toMatch(/safe|clear/i);
  });
});
