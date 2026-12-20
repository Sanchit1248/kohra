import { expect, it } from "vitest";
import type { DepartureOption, Level, RoadStop, Stretch } from "../shared/types";
import { lastStopBefore } from "../src/LastStop";

const option = (levels: [number, Level][]) => ({ stretches: levels.map(([fromKm, level]) => ({ fromKm, level }) as Stretch) }) as DepartureOption;
const pump = (km: number): RoadStop => ({ name: "HP", km, lat: 27, lon: 78, allDay: false });

it("finds the last pump before the strongest warning", () => {
  const trip = option([[0, "NO_SIGNS"], [20, "POSSIBLE"], [139, "HIGH"], [200, "POSSIBLE"]]);
  // Yamuna Expressway: the last mapped pump is 64 km before the fog.
  expect(lastStopBefore(trip, [pump(9), pump(75), pump(147)])).toMatchObject({ stop: { km: 75 }, fogKm: 139, likely: true });
  expect(lastStopBefore(trip, [pump(9), pump(147)])).toBeNull();
  expect(lastStopBefore(option([[0, "NO_SIGNS"], [20, "POSSIBLE"]]), [pump(9)])).toMatchObject({ fogKm: 20, likely: false });
  expect(lastStopBefore(option([[0, "NO_SIGNS"], [20, "NOT_SURE"]]), [pump(9)])).toBeNull();
});
