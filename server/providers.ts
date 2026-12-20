import type { LonLat, Place, PointForecast, Reading, Route } from "../shared/types";
import { AIRPORT_IDS } from "../shared/stations";

export interface Providers {
  route(points: Place[]): Promise<Route>;
  forecast(points: LonLat[]): Promise<(PointForecast | null)[]>;
  /** Readings from about the last 30 hours. */
  readings(): Promise<Reading[]>;
}

/** A problem we can explain to the person using the site. */
export class UserError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

const METRES_PER_MILE = 1609.34;
/** Both normally answer in about a second. Even if every try times out, a plan still fits in the API's 29 seconds. */
const READINGS_TIMEOUT_MS = 6_000;
const FORECAST_TIMEOUT_MS = 4_500;

/** Tries again after each wait. A busy free service often answers a second or two later. */
export async function request<T>(url: string, read: (response: Response) => Promise<T>, timeoutMs = 12_000, waitsMs = [300]): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
      if (!response.ok) throw new Error(`${new URL(url).host} answered ${response.status}`);
      return await read(response);
    } catch (error) {
      const wait = waitsMs[attempt];
      if (wait === undefined) throw error;
      await new Promise((done) => setTimeout(done, wait));
    }
  }
}

const getJson = (url: string, timeoutMs?: number, waitsMs?: number[]): Promise<unknown> => request(url, (r) => r.json(), timeoutMs, waitsMs);

// ---------- Airport readings

/** `visib` is in miles and may be a number, "6+", or missing. */
export function parseVisibility(visib: unknown): number | null {
  if (visib === null || visib === undefined || visib === "") return null;
  const miles = Number.parseFloat(String(visib));
  return Number.isFinite(miles) && miles >= 0 ? Math.round(miles * METRES_PER_MILE) : null;
}

export function parseMetars(rows: unknown): Reading[] {
  if (!Array.isArray(rows)) return [];
  const out: Reading[] = [];
  for (const row of rows as Record<string, unknown>[]) {
    const visibilityM = parseVisibility(row.visib);
    // obsTime is the real observation time; reportTime is rounded.
    const seconds = Number(row.obsTime);
    if (visibilityM === null || !Number.isFinite(seconds) || typeof row.icaoId !== "string") continue;
    out.push({ stationId: row.icaoId, observedAt: new Date(seconds * 1000).toISOString(), visibilityM });
  }
  return out;
}

export async function fetchReadings(hours = 30): Promise<Reading[]> {
  const rows = await getJson(`https://aviationweather.gov/api/data/metar?ids=${AIRPORT_IDS.join(",")}&format=json&hours=${hours}`, READINGS_TIMEOUT_MS);
  return parseMetars(rows);
}

// ---------- Forecast

interface OpenMeteoPoint {
  hourly?: { time: string[]; visibility?: (number | null)[]; relative_humidity_2m?: (number | null)[] };
}

export async function fetchForecast(points: LonLat[], waitsMs = [700, 1500]): Promise<(PointForecast | null)[]> {
  if (points.length === 0) return [];
  const params = new URLSearchParams({
    latitude: points.map((p) => p[1].toFixed(2)).join(","),
    longitude: points.map((p) => p[0].toFixed(2)).join(","),
    hourly: "visibility,relative_humidity_2m",
    models: "ukmo_seamless",
    timezone: "UTC",
    forecast_days: "3",
  });
  const body = await getJson(`https://api.open-meteo.com/v1/forecast?${params}`, FORECAST_TIMEOUT_MS, waitsMs);
  const list = (Array.isArray(body) ? body : [body]) as OpenMeteoPoint[];
  return points.map((_, i) => {
    const hourly = list[i]?.hourly;
    if (!hourly) return null;
    return {
      times: hourly.time.map((t) => new Date(`${t}:00Z`).toISOString()),
      visibilityM: hourly.visibility ?? [],
      humidityPct: hourly.relative_humidity_2m ?? [],
    };
  });
}

// ---------- Routes

export async function routeWithOsrm(points: Place[]): Promise<Route> {
  const path = points.map((p) => `${p.lon},${p.lat}`).join(";");
  const body = (await getJson(
    `https://router.project-osrm.org/route/v1/driving/${path}?overview=full&geometries=geojson`,
  )) as { code: string; routes?: { distance: number; duration: number; geometry: { coordinates: LonLat[] } }[] };
  const route = body.routes?.[0];
  if (body.code !== "Ok" || !route) throw new UserError("We couldn't find a road between those places. Check the spelling, or pick a bigger town nearby.", 422);
  return {
    distanceKm: route.distance / 1000,
    durationMin: route.duration / 60,
    geometry: route.geometry.coordinates,
    provider: "osrm",
  };
}
