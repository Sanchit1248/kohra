import { whereabouts } from "../shared/reasons";
import type { DepartureOption, Place, TripPlan, TripRequest } from "../shared/types";
import { city, clock, currentLang, day, listed, t } from "./lang";

/** A trip as a link. It sits after the #, so browsers never send it to a server. */
export function tripHash({ origin, via, destination, departAt }: TripRequest): string {
  const params = new URLSearchParams({ from: write(origin) });
  for (const stop of via ?? []) params.append("via", write(stop));
  params.set("to", write(destination));
  params.set("at", `${departAt.slice(0, 16)}Z`);
  return `#trip?${params}`;
}

/** The whole address, for sending to someone. It opens in the language it was sent in. */
export const tripUrl = (trip: TripRequest) => `${location.origin}${location.pathname}${tripHash(trip)}&lang=${currentLang()}`;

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

/** Directions through the same towns. Google picks its own road between them. */
export function googleMapsLink(trip: TripRequest): string {
  const point = (p: Place) => `${p.lat},${p.lon}`;
  const params = new URLSearchParams({ api: "1", origin: point(trip.origin), destination: point(trip.destination), travelmode: "driving" });
  if (trip.via?.length) params.set("waypoints", trip.via.map(point).join("|"));
  return `https://www.google.com/maps/dir/?${params}`;
}

/** True when `a` has fewer "likely" km, or as many and fewer "possible" km. */
export const hasFewerWarnings = (a: DepartureOption, b: DepartureOption) =>
  a.summary.highKm < b.summary.highKm || (a.summary.highKm === b.summary.highKm && a.summary.possibleKm < b.summary.possibleKm);

/** "likely on 40 km", "possible on 100 km" */
export const warnedParts = (highKm: number, possibleKm: number): string[] => [
  ...(highKm > 0 ? [t(`likely on ${highKm} km`, `${highKm} किमी पर कोहरे के पूरे आसार हैं`)] : []),
  ...(possibleKm > 0 ? [t(`possible on ${possibleKm} km`, `${possibleKm} किमी पर कोहरा हो सकता है`)] : []),
];

/** The plan in a few lines, for a family group chat. */
export function shareText(trip: TripRequest, plan: TripPlan, later: number, link: string): string {
  const option = plan.options[later] ?? plan.options[0]!;
  const { highKm, possibleKm, notSureKm, noSignsKm } = option.summary;
  const [from, to] = [city(trip.origin.name), city(trip.destination.name)];
  const stops = listed((trip.via ?? []).map((p) => city(p.name)));
  const [leaveDay, leaveAt] = [day(option.departAt), clock(option.departAt)];
  const lines = [
    t(
      `${from} to ${to}${stops && ` through ${stops}`}, leaving ${leaveDay} at ${leaveAt}.`,
      `${from} से ${to}${stops && `, ${stops} होकर`}। निकलने का समय: ${leaveDay}, ${leaveAt}।`,
    ),
  ];

  const first = option.stretches.find((s) => s.level === (highKm > 0 ? "HIGH" : "POSSIBLE"));
  if (first) {
    const km = listed(warnedParts(highKm, possibleKm));
    const place = whereabouts(first, currentLang());
    const at = clock(first.arriveAt);
    const both = highKm > 0 && possibleKm > 0;
    lines.push(
      t(
        `Of ${plan.distanceKm} km, fog is ${km}${both ? ". The first “likely” part is" : ", first"} ${place} around ${at}.`,
        `${plan.distanceKm} किमी में से ${km}${both ? `। “पूरे आसार” वाला पहला हिस्सा ${at} के आसपास ${place} है।` : `, सबसे पहले ${at} के आसपास ${place}।`}`,
      ),
    );
  } else {
    lines.push(
      noSignsKm > 0
        ? t("No fog signs where we can check.", "जहाँ हम जाँच सकते हैं, वहाँ कोहरे के संकेत नहीं हैं।")
        : t("We can't tell if there'll be fog on this road.", "इस सड़क पर कोहरा मिलेगा या नहीं, हम नहीं बता सकते।"),
    );
  }
  if (notSureKm > 0 && (first || noSignsKm > 0)) lines.push(t(`We can't tell for ${notSureKm} km.`, `${notSureKm} किमी के बारे में हम नहीं बता सकते।`));
  const fewest = plan.options.find((o) => o.departAt === plan.suggestion?.departAt);
  if (fewest && hasFewerWarnings(fewest, option)) {
    const better = clock(fewest.departAt);
    lines.push(t(`Fewer fog warnings if you leave at ${better}.`, `${better} निकलने पर कोहरे की चेतावनियाँ कम हैं।`));
  }
  const [checkDay, checkAt] = [day(plan.plannedAt), clock(plan.plannedAt)];
  lines.push(
    t(
      `Checked at ${checkAt}, ${checkDay}. This can change, so check again before leaving: ${link}`,
      `यह जाँच ${checkDay}, ${checkAt} की है। हालात बदल सकते हैं, इसलिए निकलने से पहले दोबारा जाँचें: ${link}`,
    ),
  );
  return lines.join("\n");
}
