/**
 * The geometry and fog physics behind the windscreen view.
 * Units are metres from the driver's eye, drawn into a 1000 x 440 picture.
 */
export const WIDTH = 1000;
export const HEIGHT = 440;
export const HORIZON = 190;
const CENTRE = 500;
const EYE_HEIGHT_M = 1.2;
/** Puts the bottom of the picture 8 m in front of the car. */
const FOCAL = (HEIGHT - HORIZON) * 8;

export const pixelsPerMetre = (distance: number) => FOCAL / EYE_HEIGHT_M / distance;
export const groundY = (distance: number) => HORIZON + FOCAL / distance;
export const screenX = (side: number, distance: number) => CENTRE + side * pixelsPerMetre(distance);

/**
 * How much of an object's contrast survives the fog (Koschmieder's law).
 * At the visibility distance itself about 5% is left, which is how visibility is defined.
 */
export const seenThroughFog = (distance: number, visibility: number) => Math.exp((-3 * distance) / visibility);

/** Fog drawn over the ground, thicker towards the horizon. */
export function groundFog(visibility: number): { offset: number; opacity: number }[] {
  return [0, 0.01, 0.03, 0.06, 0.12, 0.25, 0.5, 1].map((offset) => {
    const distance = offset === 0 ? Infinity : FOCAL / (offset * (HEIGHT - HORIZON));
    return { offset, opacity: 1 - seenThroughFog(distance, visibility) };
  });
}

/** A painted lane line, as four corners per dash. */
export function laneDashes(phase: number): string[] {
  const side = 1.8;
  const half = 0.08;
  return Array.from({ length: 14 }, (_, i) => {
    const near = Math.max(8, 8 + i * 9 - phase);
    const far = Math.max(8, 11 + i * 9 - phase);
    const corner = (x: number, d: number) => `${screenX(x, d).toFixed(1)},${groundY(d).toFixed(1)}`;
    return [corner(side - half, near), corner(side + half, near), corner(side + half, far), corner(side - half, far)].join(" ");
  });
}

type Rgb = [number, number, number];
interface Light {
  minute: number;
  sky: Rgb;
  fog: Rgb;
  ground: Rgb;
  road: Rgb;
  /** 1 at night, when lamps matter. */
  dark: number;
}

const NIGHT = { sky: [18, 26, 36], fog: [99, 111, 119], ground: [30, 37, 37], road: [40, 46, 51], dark: 1 } as const;
const DAWN = { sky: [233, 190, 158], fog: [203, 196, 192], ground: [103, 104, 84], road: [75, 79, 82], dark: 0.45 } as const;
const DAY = { sky: [158, 196, 216], fog: [219, 226, 230], ground: [140, 150, 98], road: [92, 98, 102], dark: 0 } as const;

/** Minutes after midnight in India. Sunrise on the plains is about 7 am in late December, sunset about 5:30 pm. */
const LIGHTS = [
  [0, NIGHT], [365, NIGHT], [415, DAWN], [480, DAY], [1010, DAY], [1055, DAWN], [1105, NIGHT], [1440, NIGHT],
].map(([minute, light]) => ({ minute, ...(light as object) })) as Light[];

export function lightAt(iso: string) {
  const minute = (Math.floor(Date.parse(iso) / 60_000) + 330) % 1440;
  const next = Math.max(1, LIGHTS.findIndex((l) => l.minute >= minute));
  const a = LIGHTS[next - 1]!;
  const b = LIGHTS[next]!;
  const t = (minute - a.minute) / (b.minute - a.minute);
  const mix = (from: Rgb, to: Rgb) => `rgb(${from.map((v, i) => Math.round(v + (to[i]! - v) * t)).join(" ")})`;
  return {
    sky: mix(a.sky, b.sky),
    fog: mix(a.fog, b.fog),
    ground: mix(a.ground, b.ground),
    road: mix(a.road, b.road),
    dark: a.dark + (b.dark - a.dark) * t,
  };
}
