import { describe, expect, it } from "vitest";
import { assessFog, formatVisibility, type FogInput } from "../shared/fogRules";
import { istClock, istDay } from "../shared/time";

// 9 pm IST the evening before, arriving at 5 am IST.
const evening: FogInput = {
  now: "2026-12-19T15:30:00Z",
  arriveAt: "2026-12-19T23:30:00Z",
  stationCity: "Delhi",
  stationDistanceKm: 10,
  latestReading: { visibilityM: 3000, observedAt: "2026-12-19T15:00:00Z" },
  sameHourLastNightM: 3000,
  forecastVisibilityM: 8000,
  forecastHumidityPct: 70,
};
// 3 am IST, two hours before.
const recheck: FogInput = {
  ...evening,
  now: "2026-12-19T21:30:00Z",
  latestReading: { visibilityM: 3000, observedAt: "2026-12-19T21:00:00Z" },
};
const level = (input: FogInput, change: Partial<FogInput> = {}) => assessFog({ ...input, ...change }).level;

describe("near an airport, the evening before", () => {
  it("counts signals", () => {
    expect(level(evening)).toBe("NO_SIGNS");
    expect(level(evening, { forecastVisibilityM: 1000 })).toBe("POSSIBLE");
    expect(level(evening, { forecastHumidityPct: 95 })).toBe("POSSIBLE");
    expect(level(evening, { sameHourLastNightM: 1010 })).toBe("POSSIBLE");
    expect(level(evening, { forecastHumidityPct: 97, sameHourLastNightM: 200 })).toBe("HIGH");
    expect(level(evening, { forecastVisibilityM: 300, forecastHumidityPct: 99 })).toBe("HIGH");
  });
  it("sits just outside each cut-off", () => {
    expect(level(evening, { forecastVisibilityM: 1001, forecastHumidityPct: 94.9, sameHourLastNightM: 1011 })).toBe("NO_SIGNS");
  });
  it("ignores the current reading this far ahead", () => {
    expect(level(evening, { latestReading: { visibilityM: 50, observedAt: "2026-12-19T15:00:00Z" } })).toBe("NO_SIGNS");
  });
  it("counts fog at the airport now, up to 6 hours ahead", () => {
    const now = (observedAt: string) => ({ now: observedAt, latestReading: { visibilityM: 200, observedAt } });
    expect(level(evening, now("2026-12-19T17:30:00Z"))).toBe("POSSIBLE");
    expect(level(evening, { ...now("2026-12-19T17:30:00Z"), forecastHumidityPct: 98 })).toBe("HIGH");
    expect(level(evening, now("2026-12-19T17:29:00Z"))).toBe("NO_SIGNS");
  });
  it("never reads missing data as no fog", () => {
    for (const key of ["sameHourLastNightM", "forecastVisibilityM", "forecastHumidityPct"] as const) {
      expect(level(evening, { [key]: null })).toBe("NOT_SURE");
    }
    expect(level(evening, { sameHourLastNightM: null, forecastHumidityPct: 96 })).toBe("POSSIBLE");
  });
});

describe("near an airport, close to arrival", () => {
  it("lets the live reading lead", () => {
    const foggy = assessFog({ ...recheck, latestReading: { visibilityM: 100, observedAt: "2026-12-19T21:00:00Z" } });
    expect(foggy.level).toBe("HIGH");
    expect(foggy.reasons[0]).toBe("Delhi airport reported 100 m at 2:30 am");
    expect(level(recheck)).toBe("NO_SIGNS");
  });
  it("keeps other signals alive when the reading is clear", () => {
    expect(level(recheck, { forecastVisibilityM: 500 })).toBe("HIGH");
    expect(level(recheck, { forecastHumidityPct: 98 })).toBe("POSSIBLE");
    expect(level(recheck, { sameHourLastNightM: 100 })).toBe("POSSIBLE");
  });
  it("drops readings older than 90 minutes or from the future", () => {
    const at = (observedAt: string) => level(recheck, { latestReading: { visibilityM: 100, observedAt } });
    expect(at("2026-12-19T20:00:00Z")).toBe("HIGH");
    expect(at("2026-12-19T19:59:00Z")).toBe("NO_SIGNS");
    expect(at("2026-12-19T22:00:00Z")).toBe("NO_SIGNS");
    expect(level(recheck, { latestReading: null })).toBe("NO_SIGNS");
    expect(level(recheck, { latestReading: null, sameHourLastNightM: null })).toBe("NOT_SURE");
  });
});

describe("far from any airport", () => {
  const far = { ...evening, stationDistanceKm: 51 };
  it("never claims there are no signs", () => {
    expect(level(far)).toBe("NOT_SURE");
    expect(level(far, { stationDistanceKm: null, stationCity: null })).toBe("NOT_SURE");
    expect(level(far, { forecastVisibilityM: null })).toBe("NOT_SURE");
    expect(level(far, { forecastHumidityPct: 96 })).toBe("POSSIBLE");
    expect(level(far, { forecastHumidityPct: 96, forecastVisibilityM: 400 })).toBe("HIGH");
  });
  it("does not borrow a distant airport's readings", () => {
    expect(level({ ...recheck, stationDistanceKm: 51 }, { sameHourLastNightM: 50, latestReading: { visibilityM: 50, observedAt: "2026-12-19T21:00:00Z" } })).toBe("NOT_SURE");
  });
});

describe("evidence for the picture", () => {
  const evidence = (input: FogInput, change: Partial<FogInput> = {}) => assessFog({ ...input, ...change }).evidence;
  it("uses the lowest reading that counted", () => {
    expect(evidence(evening, { sameHourLastNightM: 800 })).toEqual({ from: "lastNight", visibilityM: 800 });
    expect(evidence(evening, { sameHourLastNightM: 800, forecastVisibilityM: 150 })).toEqual({ from: "forecast", visibilityM: 150 });
    expect(evidence(recheck, { latestReading: { visibilityM: 100, observedAt: "2026-12-19T21:00:00Z" } })).toEqual({ from: "now", visibilityM: 100 });
  });
  it("shows the live reading when nothing is foggy", () => {
    expect(evidence(recheck, { sameHourLastNightM: 1500 })).toEqual({ from: "now", visibilityM: 3000 });
    expect(evidence(evening)).toEqual({ from: "lastNight", visibilityM: 3000 });
  });
  it("has none when only the air is damp, or we can't tell", () => {
    expect(evidence(evening, { forecastHumidityPct: 99 })).toBeNull();
    expect(evidence(evening, { stationDistanceKm: 80 })).toBeNull();
  });
});

describe("India time", () => {
  it("handles the half hour and the date change", () => {
    expect(istClock("2026-12-19T23:30:00Z")).toBe("5 am");
    expect(istClock("2026-12-19T23:00:00Z")).toBe("4:30 am");
    expect(istDay("2026-12-19T23:30:00Z")).toContain("20");
  });
  it("formats visibility", () => {
    expect([0, 97, 998, 1800].map(formatVisibility)).toEqual(["under 50 m", "100 m", "1 km", "1.8 km"]);
  });
});
