import type { Place, TripRequest } from "../shared/types";

/** A trip as a link. It sits after the #, so browsers never send it to a server. */
export function tripHash({ origin, via, destination, departAt }: TripRequest): string {
  const params = new URLSearchParams({ from: write(origin) });
  for (const stop of via ?? []) params.append("via", write(stop));
  params.set("to", write(destination));
  params.set("at", `${departAt.slice(0, 16)}Z`);
  return `#trip?${params}`;
}

/** The trip in a link, or null if it isn't one. The server checks the places again. */
export function readTripHash(hash: string): TripRequest | null {
  if (!hash.startsWith("#trip?")) return null;
  const params = new URLSearchParams(hash.slice("#trip?".length));
  const origin = read(params.get("from"));
  const destination = read(params.get("to"));
  const via = params.getAll("via").map(read);
  const at = Date.parse(params.get("at") ?? "");
  if (!origin || !destination || via.includes(null) || Number.isNaN(at)) return null;
  return { origin, destination, via: via as Place[], departAt: new Date(at).toISOString() };
}

const SAVED = "kohra.trip";

/** Kept only in this browser. Private windows may refuse, which is fine. */
export function rememberTrip(trip: TripRequest): void {
  try {
    localStorage.setItem(SAVED, tripHash(trip));
  } catch {}
}

export function lastTrip(): TripRequest | null {
  try {
    return readTripHash(localStorage.getItem(SAVED) ?? "");
  } catch {
    return null;
  }
}

const write = ({ name, lat, lon }: Place) => `${lat.toFixed(4)},${lon.toFixed(4)},${name}`;

function read(text: string | null): Place | null {
  const [, lat, lon, name] = /^(-?[\d.]+),(-?[\d.]+),(.{1,80})$/.exec(text ?? "") ?? [];
  if (!name?.trim() || !Number.isFinite(Number(lat)) || !Number.isFinite(Number(lon))) return null;
  return { name, lat: Number(lat), lon: Number(lon) };
}
