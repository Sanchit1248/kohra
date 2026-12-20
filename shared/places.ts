import { inEnglishLetters, isHindi, soundKey } from "./sound";
import type { FoundPlace } from "./types";

const LIMIT = 6;
type Row = [name: string, hindi: string, oldNames: string[], state: string, lat: number, lon: number, population: number];

interface Town {
  place: FoundPlace;
  names: string[];
  keys: string[];
}
let towns: Promise<Town[]> | undefined;

/** Our own list of towns. It's a big file, so it only loads once someone searches. */
const loadTowns = () =>
  (towns ??= import("./townList.json").then(({ default: rows }) =>
    (rows as Row[]).map(([name, hindi, oldNames, region, lat, lon, population]) => {
      const names = [name, hindi, ...oldNames].filter(Boolean).map((n) => n.toLowerCase());
      return { place: { name, hindi: hindi || undefined, lat, lon, region, population: population || null }, names, keys: names.map(soundKey) };
    }),
  ));

/** How well a town matches: 0 is exact, 1 starts with the text, and the rest only sound like it. */
function rank({ names, keys }: Town, text: string, key: string): number | null {
  if (names.includes(text)) return 0;
  if (names.some((name) => name.startsWith(text))) return 1;
  // Very short sounds match far too much.
  if (key.length >= 2 && keys.includes(key)) return 2;
  return key.length >= 3 && keys.some((k) => k.startsWith(key)) ? 3 : null;
}

async function searchList(text: string) {
  const typed = text.toLowerCase();
  const key = soundKey(text);
  // Hindi has several right ways to write a name, so the same sound is as good as the same letters.
  const closeUpTo = isHindi(text) ? 2 : 1;
  const matches = (await loadTowns())
    .map((town) => ({ place: town.place, rank: rank(town, typed, key) }))
    .filter((match): match is { place: FoundPlace; rank: number } => match.rank !== null)
    // Equal matches stay in the list's order: where fog is first, then by size.
    .sort((a, b) => a.rank - b.rank);
  const places = (wanted: typeof matches) => wanted.slice(0, LIMIT).map((match) => match.place);
  return { close: places(matches.filter((m) => m.rank <= closeUpTo)), loose: places(matches.filter((m) => m.rank > closeUpTo)) };
}

/** Smaller places, which our list leaves out. It only knows current names in English letters. */
async function searchOpenMeteo(text: string, signal: AbortSignal): Promise<FoundPlace[]> {
  const params = new URLSearchParams({ name: inEnglishLetters(text), count: String(LIMIT), countryCode: "IN", language: "en" });
  const response = await fetch(`https://geocoding-api.open-meteo.com/v1/search?${params}`, { signal });
  if (!response.ok) throw new Error("Place search isn't answering.");
  const { results = [] } = (await response.json()) as {
    results?: { name: string; latitude: number; longitude: number; admin1?: string; admin2?: string; population?: number }[];
  };
  return results.map((r) => ({
    name: plain(r.name),
    lat: r.latitude,
    lon: r.longitude,
    region: plain([r.admin2 !== r.name ? r.admin2 : null, r.admin1].filter(Boolean).join(", ")),
    population: r.population ?? null,
  }));
}

/** "Karnāl District" is "Karnal" to everyone here. */
const plain = (name: string) => name.normalize("NFD").replace(/\p{M}/gu, "").replace(/ district\b/gi, "");

const isSamePlace = (a: FoundPlace, b: FoundPlace) => Math.abs(a.lat - b.lat) < 0.05 && Math.abs(a.lon - b.lon) < 0.05;

/** Town search, limited to India. Best matches first. Takes Hindi, old names and common misspellings. */
export async function searchPlaces(text: string, signal: AbortSignal): Promise<FoundPlace[]> {
  const { close, loose } = await searchList(text);
  if (close.length === LIMIT) return close;
  const search = searchOpenMeteo(text, signal).catch((error: unknown) => {
    if (signal.aborted || !(close.length || loose.length)) throw error;
    return [];
  });
  const known = [...close, ...loose];
  const found: FoundPlace[] = [];
  for (const place of [...close, ...(await search), ...loose]) {
    // Ours may have a Hindi name.
    if (!found.some((other) => isSamePlace(other, place))) found.push(known.find((ours) => isSamePlace(ours, place)) ?? place);
  }
  return found.slice(0, LIMIT);
}
