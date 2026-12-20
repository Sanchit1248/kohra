import { describe, expect, it } from "vitest";
import { assessFog, formatVisibility, type FogInput } from "../shared/fogRules";
import { reasonText } from "../shared/reasons";
import { istClock, istDay } from "../shared/time";

const place = { city: "Delhi", kind: "airport" } as const;
const early = (visibilityM: number) => ({ place, visibilityM, observedAt: "2026-12-18T23:30:00Z" });
// 9 pm IST the evening before, arriving at 5 am IST.
const evening: FogInput = {
  now: "2026-12-19T15:30:00Z",
  arriveAt: "2026-12-19T23:30:00Z",
  stationDistanceKm: 10,
  latestReading: { place, visibilityM: 3000, observedAt: "2026-12-19T15:00:00Z" },
  dayEarlier: early(3000),
  forecastVisibilityM: 8000,
  forecastHumidityPct: 70,
};
// 3 am IST, two hours before.
const recheck: FogInput = {
  ...evening,
  now: "2026-12-19T21:30:00Z",
  latestReading: { place, visibilityM: 3000, observedAt: "2026-12-19T21:00:00Z" },
};
const level = (input: FogInput, change: Partial<FogInput> = {}) => assessFog({ ...input, ...change }).level;

describe("near an airport, the evening before", () => {
  it("counts signals", () => {
    expect(level(evening)).toBe("NO_SIGNS");
    expect(level(evening, { forecastVisibilityM: 1000 })).toBe("POSSIBLE");
    expect(level(evening, { forecastHumidityPct: 90 })).toBe("POSSIBLE");
    expect(level(evening, { dayEarlier: early(1010) })).toBe("POSSIBLE");
    expect(level(evening, { forecastHumidityPct: 97, dayEarlier: early(200) })).toBe("HIGH");
    expect(level(evening, { forecastVisibilityM: 300, forecastHumidityPct: 99 })).toBe("HIGH");
  });
  it("sits just outside each cut-off", () => {
    expect(level(evening, { forecastVisibilityM: 1001, forecastHumidityPct: 89.9, dayEarlier: early(1011) })).toBe("NO_SIGNS");
  });
  it("ignores the current reading this far ahead", () => {
    expect(level(evening, { latestReading: { place, visibilityM: 50, observedAt: "2026-12-19T15:00:00Z" } })).toBe("NO_SIGNS");
  });
  it("counts fog at the airport now, up to 6 hours ahead", () => {
    const now = (observedAt: string) => ({ now: observedAt, latestReading: { place, visibilityM: 200, observedAt } });
    expect(level(evening, now("2026-12-19T17:30:00Z"))).toBe("POSSIBLE");
    expect(level(evening, { ...now("2026-12-19T17:30:00Z"), forecastHumidityPct: 98 })).toBe("HIGH");
    expect(level(evening, now("2026-12-19T17:29:00Z"))).toBe("NO_SIGNS");
  });
  it("never reads missing data as no fog", () => {
    for (const key of ["dayEarlier", "forecastVisibilityM", "forecastHumidityPct"] as const) {
      expect(level(evening, { [key]: null })).toBe("NOT_SURE");
    }
    expect(level(evening, { dayEarlier: null, forecastHumidityPct: 96 })).toBe("POSSIBLE");
  });
});

describe("near an airport, close to arrival", () => {
  it("lets the live reading lead", () => {
    const foggy = assessFog({ ...recheck, latestReading: { place, visibilityM: 100, observedAt: "2026-12-19T21:00:00Z" } });
    expect(foggy.level).toBe("HIGH");
    expect(reasonText(foggy.reasons[0]!, "en")).toBe("Delhi airport reported 100 m at 2:30 am");
    expect(level(recheck)).toBe("NO_SIGNS");
  });
  it("keeps other signals alive when the reading is clear", () => {
    expect(level(recheck, { forecastVisibilityM: 500 })).toBe("HIGH");
    expect(level(recheck, { forecastHumidityPct: 98 })).toBe("POSSIBLE");
    expect(level(recheck, { dayEarlier: early(100) })).toBe("POSSIBLE");
  });
  it("drops readings older than 90 minutes or from the future", () => {
    const at = (observedAt: string) => level(recheck, { latestReading: { place, visibilityM: 100, observedAt } });
    expect(at("2026-12-19T20:00:00Z")).toBe("HIGH");
    expect(at("2026-12-19T19:59:00Z")).toBe("NO_SIGNS");
    expect(at("2026-12-19T22:00:00Z")).toBe("NO_SIGNS");
    expect(level(recheck, { latestReading: null })).toBe("NO_SIGNS");
    expect(level(recheck, { latestReading: null, dayEarlier: null })).toBe("NOT_SURE");
  });
});

describe("near an airport that has gone quiet", () => {
  // Some airports only report by day, so the newest reading can be from the afternoon before.
  const readings = [null, { place, visibilityM: 4000, observedAt: "2026-12-19T11:30:00Z" }];
  it("says the same as the forecast would alone", () => {
    for (const latestReading of readings) {
      for (const forecastVisibilityM of [400, 8000, null]) {
        for (const forecastHumidityPct of [95, 70, null]) {
          const quiet = { latestReading, dayEarlier: null, forecastVisibilityM, forecastHumidityPct };
          expect(level(recheck, { ...quiet, stationDistanceKm: 20 })).toBe(level(recheck, { ...quiet, stationDistanceKm: 120 }));
        }
      }
    }
  });
  it("is not sure when the forecast is dry", () => {
    for (const latestReading of readings) expect(level(recheck, { latestReading, dayEarlier: null })).toBe("NOT_SURE");
  });
});

describe("far from any airport", () => {
  const far = { ...evening, stationDistanceKm: 51 };
  it("never claims there are no signs", () => {
    expect(level(far)).toBe("NOT_SURE");
    expect(level(far, { stationDistanceKm: null })).toBe("NOT_SURE");
    expect(level(far, { forecastVisibilityM: null })).toBe("NOT_SURE");
    expect(level(far, { forecastHumidityPct: 96 })).toBe("POSSIBLE");
    expect(level(far, { forecastHumidityPct: 96, forecastVisibilityM: 400 })).toBe("HIGH");
  });
  it("does not borrow a distant airport's readings", () => {
    expect(level({ ...recheck, stationDistanceKm: 51 }, { dayEarlier: early(50), latestReading: { place, visibilityM: 50, observedAt: "2026-12-19T21:00:00Z" } })).toBe("NOT_SURE");
  });
});

describe("evidence for the picture", () => {
  const evidence = (input: FogInput, change: Partial<FogInput> = {}) => assessFog({ ...input, ...change }).evidence;
  it("uses the lowest reading that counted", () => {
    expect(evidence(evening, { dayEarlier: early(800) })).toEqual({ from: "lastNight", visibilityM: 800 });
    expect(evidence(evening, { dayEarlier: early(800), forecastVisibilityM: 150 })).toEqual({ from: "forecast", visibilityM: 150 });
    expect(evidence(recheck, { latestReading: { place, visibilityM: 100, observedAt: "2026-12-19T21:00:00Z" } })).toEqual({ from: "now", visibilityM: 100 });
  });
  it("shows the live reading when nothing is foggy", () => {
    expect(evidence(recheck, { dayEarlier: early(1500) })).toEqual({ from: "now", visibilityM: 3000 });
    expect(evidence(evening)).toEqual({ from: "lastNight", visibilityM: 3000 });
  });
  it("has none when only the air is damp, or we can't tell", () => {
    expect(evidence(evening, { forecastHumidityPct: 99 })).toBeNull();
    expect(evidence(evening, { stationDistanceKm: 80 })).toBeNull();
  });
});

describe("weather offices", () => {
  const office = { place: { city: "Bareilly", kind: "office" } } as const;
  it("gives the real time of a reading, and says it is approximate", () => {
    const reasons = (visibilityM: number, observedAt: string) =>
      assessFog({ ...evening, dayEarlier: { ...office, visibilityM, observedAt } }).reasons.map((r) => reasonText(r, "en"));
    expect(reasons(100, "2026-12-19T00:30:00Z")).toEqual(["Bareilly weather office had about 100 m at 6 am a day earlier"]);
    expect(reasons(25, "2026-12-18T23:30:00Z")).toEqual(["Bareilly weather office had under 50 m at this hour a day earlier"]);
  });
});

describe("India time", () => {
  it("handles the half hour and the date change", () => {
    expect(istClock("2026-12-19T23:30:00Z")).toBe("5 am");
    expect(istClock("2026-12-19T23:00:00Z")).toBe("4:30 am");
    expect(istDay("2026-12-19T23:30:00Z")).toContain("20");
  });
  it("formats visibility", () => {
    expect([0, 97, 998, 1800].map((m) => formatVisibility(m))).toEqual(["under 50 m", "100 m", "1 km", "1.8 km"]);
  });
});
