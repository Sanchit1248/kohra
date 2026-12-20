import { describe, expect, it } from "vitest";
import { readTripHash, tripHash } from "../src/tripLink";

const trip = {
  origin: { name: "Delhi", lat: 28.614, lon: 77.209 },
  via: [{ name: "Agra, Cantt & Fort", lat: 27.18, lon: 77.96 }],
  destination: { name: "लखनऊ", lat: 26.847, lon: 80.946 },
  departAt: "2026-12-20T23:30:00.000Z",
};

describe("trip links", () => {
  it("opens the same trip that was shared", () => {
    expect(readTripHash(tripHash(trip))).toEqual(trip);
    expect(readTripHash(tripHash({ ...trip, via: undefined }))).toEqual({ ...trip, via: [] });
  });
  it("ignores links that aren't a complete trip", () => {
    const good = tripHash(trip);
    const bad = ["", "#trip", "#replay", "#trip?from=Delhi", good.replace("28.6140", "x"), good.replace("28.6140", "1.2.3"), good.replace(/at=.*/, "at=soon")];
    expect(bad.map(readTripHash)).toEqual(bad.map(() => null));
  });
});
