import { expect, it } from "vitest";
import { groundFog, lightAt, seenThroughFog } from "../src/scene";

it("leaves 5% of the contrast at the visibility distance", () => {
  expect(seenThroughFog(200, 200)).toBeCloseTo(0.05, 2);
  expect(seenThroughFog(35, 50)).toBeLessThan(seenThroughFog(35, 800));
});

it("hides the horizon completely and the bonnet least", () => {
  const stops = groundFog(100);
  expect(stops[0]!.opacity).toBe(1);
  expect(stops.at(-1)!.opacity).toBeLessThan(0.25);
  expect(stops.map((s) => s.opacity)).toEqual([...stops.map((s) => s.opacity)].sort((a, b) => b - a));
});

it("is dark at 5 am in India and light by 9", () => {
  expect(lightAt("2026-12-19T23:30:00Z").dark).toBe(1);
  expect(lightAt("2026-12-20T03:30:00Z").dark).toBe(0);
  expect(lightAt("2026-12-19T18:30:00Z").sky).toMatch(/^rgb\(\d+ \d+ \d+\)$/);
});
