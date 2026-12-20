import { cumulativeKm, distanceKm, pointAtKm } from "../shared/geo";
import type { LonLat, Place, RiskSummary, TripRequest } from "../shared/types";
import { city, listed, t } from "./lang";
import { TOWNS } from "./towns";

const MAX_OTHER_ROADS = 3;
/** Below this there's rarely a second highway. */
const MIN_TRIP_KM = 80;
/** Going through the town may add this much to the straight-line distance. */
const MAX_DETOUR = 1.15;
/** A town this close to the road you're on is the same road. */
const SAME_ROAD_KM = 20;
const TOWNS_APART_KM = 50;

const at = (p: Place): LonLat => [p.lon, p.lat];

/** Other ways to make this trip, as the stops to ask the router for. An empty list of stops is the direct road. */
export function otherRoutes(trip: TripRequest, geometry: LonLat[]): Place[][] {
  const start = at(trip.origin);
  const end = at(trip.destination);
  const straight = distanceKm(start, end);
  const routes: Place[][] = trip.via?.length ? [[]] : [];
  if (straight < MIN_TRIP_KM) return routes;

  const detour = (t: Place) => (distanceKm(start, at(t)) + distanceKm(at(t), end)) / straight;
  const midway = (t: Place) => Math.min(distanceKm(start, at(t)), distanceKm(at(t), end)) >= straight * 0.2;
  const onThisRoad = (t: Place) => geometry.some((p) => distanceKm(p, at(t)) < SAME_ROAD_KM);
  const towns = TOWNS.filter((t) => detour(t) <= MAX_DETOUR && midway(t) && !onThisRoad(t)).sort((a, b) => detour(a) - detour(b));

  const chosen: Place[] = [];
  for (const town of towns) {
    if (routes.length + chosen.length === MAX_OTHER_ROADS) break;
    if (chosen.every((c) => distanceKm(at(c), at(town)) >= TOWNS_APART_KM)) chosen.push(town);
  }
  return [...routes, ...chosen.map((t) => [t])];
}

/** True when most of one road runs along the other, so listing both would tell you nothing. */
export function isSameRoad(a: LonLat[], b: LonLat[]): boolean {
  const line = cumulativeKm(a);
  const total = line[line.length - 1]!;
  const samples = Array.from({ length: 41 }, (_, i) => pointAtKm(a, line, (total * i) / 40));
  const shared = samples.filter((p) => b.some((q) => distanceKm(p, q) < 5)).length;
  return shared / samples.length > 0.85;
}

interface Checked {
  plan: { geometry: LonLat[]; durationMin: number };
}

/**
 * Adds a road to the ones found so far. Answers come back in any order, so when two are really the same road we keep the
 * quicker one. The first is the road that was asked for, and always stays.
 */
export function addRoad<T extends Checked>(found: T[], road: T): T[] {
  const same = found.findIndex((f) => isSameRoad(road.plan.geometry, f.plan.geometry));
  if (same === -1) return [...found, road];
  if (same === 0 || found[same]!.plan.durationMin <= road.plan.durationMin) return found;
  return found.map((f, i) => (i === same ? road : f));
}

const directRoad = () => t("Direct road", "सीधी सड़क");
export function roadName(via: Place[] | undefined): string {
  if (!via?.length) return directRoad();
  const towns = listed(via.map((p) => city(p.name)));
  return t(`Through ${towns}`, `${towns} होकर`);
}

/** "6 h 30 min", to the nearest 5 minutes. */
export function formatDuration(minutes: number): string {
  const rounded = Math.round(minutes / 5) * 5;
  const h = Math.floor(rounded / 60);
  const min = rounded % 60;
  return [h > 0 && `${h} ${t("h", "घंटे")}`, (min > 0 || h === 0) && `${min} ${t("min", "मिनट")}`].filter(Boolean).join(" ");
}

export interface RoadRisk {
  name: string;
  durationMin: number;
  summary: RiskSummary;
}

/** Stretches are about 20 km, so a smaller gap than this is rounding and not a real difference. */
const TELLS_APART_KM = 15;

const warned = (s: RiskSummary) => s.highKm + s.possibleKm;
/** False when every source failed, which looks like "no warnings" unless we say otherwise. */
const wasChecked = (s: RiskSummary) => warned(s) + s.noSignsKm > 0;
const least = (values: number[]) => Math.min(...values);
function inSentence(name: string): string {
  if (name === directRoad()) return t("the direct road", name);
  return t(`the road ${name.replace("Through", "through")}`, `${name} जाने वाली सड़क`);
}
const capital = (text: string) => text[0]!.toUpperCase() + text.slice(1);

/**
 * What the comparison shows, in words, and which roads to mark. A road only wins if no other has clearly fewer "likely" km or
 * clearly fewer warnings overall. When it wins partly because we know less about it, we say so.
 */
export function compareRoads(roads: RoadRisk[], time: string): { best: number[]; text: string } {
  const known = roads.filter((r) => wasChecked(r.summary));
  const unknown = roads.filter((r) => !known.includes(r)).map((r) => inSentence(r.name));
  const gap = unknown.length > 0 ? t(` We couldn't check ${listed(unknown)} for fog.`, ` ${listed(unknown)} पर कोहरा हम नहीं जाँच पाए।`) : "";
  if (known.length < 2) return { best: [], text: t(`There's nothing to compare at ${time}.`, `${time} के लिए तुलना करने लायक जानकारी नहीं है।`) + gap };
  const { winners, text } = pickRoads(known, time);
  return { best: winners.map((r) => roads.indexOf(r)), text: text + gap };
}

function pickRoads(roads: RoadRisk[], time: string): { winners: RoadRisk[]; text: string } {
  const minHigh = least(roads.map((r) => r.summary.highKm));
  const minWarned = least(roads.map((r) => warned(r.summary)));
  const winners = roads.filter((r) => r.summary.highKm - minHigh < TELLS_APART_KM && warned(r.summary) - minWarned < TELLS_APART_KM);
  if (winners.length === 0) {
    const text = t(
      `No road is clearly better at ${time}. One has less “fog likely”, another has fewer warnings in total.`,
      `${time} निकलने पर कोई एक सड़क साफ़ तौर पर बेहतर नहीं है। एक पर “कोहरे के पूरे आसार” कम हैं, तो दूसरी पर कुल चेतावनियाँ कम हैं।`,
    );
    return { winners, text };
  }
  if (winners.length === roads.length) {
    const none = roads.every((r) => warned(r.summary) === 0);
    const text = none
      ? t(`No road has a fog warning at ${time}, where we can check.`, `${time} निकलने पर, जहाँ हम जाँच सकते हैं, किसी सड़क पर कोहरे की चेतावनी नहीं है।`)
      : t(`These roads have about the same fog warnings at ${time}.`, `${time} निकलने पर इन सड़कों पर कोहरे की चेतावनियाँ लगभग बराबर हैं।`);
    return { winners: [], text };
  }

  const others = roads.filter((r) => !winners.includes(r));
  const one = winners.length === 1 ? winners[0]! : null;
  const names = winners.map((r) => inSentence(r.name));
  const lines = [
    one
      ? t(`${capital(names[0]!)} has the fewest fog warnings at ${time}.`, `${time} निकलने पर ${names[0]!} पर कोहरे की चेतावनियाँ सबसे कम हैं।`)
      : t(
          `${capital(listed(names))} have the fewest fog warnings at ${time}, with little between them.`,
          `${time} निकलने पर ${listed(names)} पर कोहरे की चेतावनियाँ सबसे कम हैं, और इनमें फ़र्क़ बहुत कम है।`,
        ),
  ];
  const longer = least(winners.map((r) => r.durationMin)) - least(others.map((r) => r.durationMin));
  if (longer >= 10) {
    const extra = formatDuration(longer);
    lines.push(
      one
        ? t(`It takes about ${extra} longer than the quickest road.`, `इसमें सबसे तेज़ सड़क से करीब ${extra} ज़्यादा लगते हैं।`)
        : t(`They take about ${extra} longer than the quickest road, or more.`, `इनमें सबसे तेज़ सड़क से करीब ${extra} या उससे भी ज़्यादा लगते हैं।`),
    );
  }
  const unsureKm = least(winners.map((r) => r.summary.notSureKm));
  if (unsureKm - least(others.map((r) => r.summary.notSureKm)) >= TELLS_APART_KM) {
    lines.push(
      one
        ? t(
            `But we can't tell for ${unsureKm} km of it, so it could have fog we don't know about.`,
            `पर इसके ${unsureKm} किमी के बारे में हम नहीं बता सकते, इसलिए वहाँ ऐसा कोहरा हो सकता है जिसका हमें पता नहीं।`,
          )
        : t(
            "But we know less about them, so they could have fog we don't know about.",
            "पर इनके बारे में हमारे पास कम जानकारी है, इसलिए वहाँ ऐसा कोहरा हो सकता है जिसका हमें पता नहीं।",
          ),
    );
  }
  return { winners, text: lines.join(" ") };
}
