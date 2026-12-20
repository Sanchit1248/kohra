/**
 * Saves north India's fuel pumps from OpenStreetMap, so a trip doesn't depend on a busy public server: npm run stops
 * Downloads are kept in scripts/data/osm, which is not in the repo. Delete that folder to fetch them again.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

interface Element {
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

const folder = new URL("./data/osm/", import.meta.url);
mkdirSync(folder, { recursive: true });
// South, west, north, east. Smaller boxes where there is more to download.
const BOXES = [
  ...["24.0,73.0,27.2,78.2", "24.0,78.2,27.2,83.4", "24.0,83.4,27.2,88.6"],
  ...["27.2,73.0,28.8,75.6", "27.2,75.6,28.8,78.2", "28.8,73.0,30.4,75.6", "28.8,75.6,30.4,78.2"],
  ...["27.2,78.2,30.4,83.4", "27.2,83.4,30.4,88.6"],
  ...["30.4,73.0,33.6,78.2", "30.4,78.2,33.6,83.4", "30.4,83.4,33.6,88.6"],
];
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function tile(box: string): Promise<Element[]> {
  const file = new URL(`${box.replaceAll(",", "_")}.json`, folder);
  for (let attempt = 1; !existsSync(file); attempt++) {
    const query = `[out:json][timeout:120][bbox:${box}];nwr[amenity=fuel];out center tags;`;
    const response = await fetch("https://overpass-api.de/api/interpreter", {
      method: "POST",
      headers: { "user-agent": "fog-trip-planner-data-build/1.0" },
      body: new URLSearchParams({ data: query }),
    });
    if (response.ok) writeFileSync(file, JSON.stringify(((await response.json()) as { elements: Element[] }).elements));
    else if (attempt === 8) throw new Error(`OpenStreetMap answered ${response.status} for ${box}`);
    await wait(response.ok ? 2000 : 15_000);
  }
  return JSON.parse(readFileSync(file, "utf8"));
}

const BRANDS: [RegExp, string][] = [
  [/indian ?oil|iocl|\bioc\b/i, "IndianOil"],
  [/bharat|\bbpcl?\b/i, "Bharat Petroleum"],
  [/hindustan|\bhpc?l?\b/i, "HP"],
  [/reliance|jio/i, "Jio-bp"],
  [/nayara|essar/i, "Nayara"],
  [/shell/i, "Shell"],
];

function nameOf(tags: Record<string, string>): string {
  const text = [tags.brand, tags.operator, tags.name, tags["name:en"]].filter(Boolean).join(" ");
  return BRANDS.find(([pattern]) => pattern.test(text))?.[1] ?? "";
}

const rows = new Map<string, [number, number, string, number]>();
for (const box of BOXES) {
  const elements = await tile(box);
  console.log(box, elements.length);
  for (const { lat, lon, center, tags = {} } of elements) {
    const [y, x] = [lat ?? center?.lat, lon ?? center?.lon];
    if (y === undefined || x === undefined || tags.amenity !== "fuel" || /private|no/.test(tags.access ?? "")) continue;
    const row: [number, number, string, number] = [Number(y.toFixed(4)), Number(x.toFixed(4)), nameOf(tags), tags.opening_hours === "24/7" ? 1 : 0];
    rows.set(`${row[0]},${row[1]}`, row);
  }
}
const out = [...rows.values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
mkdirSync(new URL("../server/data/", import.meta.url), { recursive: true });
writeFileSync(new URL("../server/data/stops.json", import.meta.url), `[\n${out.map((r) => JSON.stringify(r)).join(",\n")}\n]\n`);
console.log({ pumps: out.length, named: out.filter((r) => r[2]).length, allDay: out.filter((r) => r[3]).length });
