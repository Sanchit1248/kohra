import { lazy, memo, Suspense, useCallback, useMemo, useState, type ReactNode } from "react";
import { NEAR_STATION_KM } from "../shared/fogRules";
import { cumulativeKm, distanceKm } from "../shared/geo";
import { addMs, istClock, istDay } from "../shared/time";
import type { DepartureOption, LonLat, Place, RiskSummary, Stretch, TripPlan } from "../shared/types";
import { Drive } from "./Drive";
import { LastStop } from "./LastStop";
import { LEVEL_ORDER, LEVELS } from "./levels";

// The map library is large, so the answer shows before it loads.
const RouteMap = lazy(() => import("./RouteMap").then((m) => ({ default: m.RouteMap })));

interface Props {
  plan: TripPlan;
  /** Start, any stops, and destination. */
  places: Place[];
  children?: ReactNode;
}

/** One road, seven leaving times. Used for live trips and for the replay. */
export function Result({ plan, places, children }: Props) {
  const total = plan.distanceKm;
  const [picked, setPicked] = useState(0);
  // Open at the worst part, since that's what people came to see.
  const [km, setKm] = useState(() => worstSpot(plan.stretches));
  const option = plan.options[picked] ?? plan.options[0]!;
  const suggested = plan.suggestion ? plan.options.findIndex((o) => o.departAt === plan.suggestion!.departAt) : -1;
  const better = suggested > 0 && picked !== suggested ? plan.options[suggested]! : null;
  const stops = useMemo(() => placeStops(plan.geometry, total, places), [plan.geometry, total, places]);
  const sideOf = ({ departAt, stretches }: DepartureOption) => ({
    departAt,
    at: addMs(departAt, (km / total) * plan.durationMin * 60_000),
    stretch: stretches.find((s) => km <= s.toKm) ?? stretches[stretches.length - 1]!,
  });
  // The asked-for time on the left, against the picked one, or the best one until something is picked.
  const other = picked > 0 ? option : suggested > 0 ? plan.options[suggested]! : null;
  const sides = other ? [sideOf(plan.options[0]!), sideOf(other)] : [sideOf(option)];
  const active = picked > 0 ? 1 : 0;
  const here = sides[active]!.stretch;
  const goTo = useCallback((s: Stretch) => setKm((s.fromKm + s.toKm) / 2), []);

  return (
    <section className="result">
      <div className="answer">
        <div aria-live="polite">
          <h2>{verdict(option, better, picked === suggested)}</h2>
          <p>{detail(option.summary, total)}</p>
        </div>
        {better && (
          <button className="primary" onClick={() => setPicked(suggested)}>
            See {istClock(better.departAt)}
          </button>
        )}
        {children}
      </div>

      <Drive stretches={option.stretches} total={total} km={km} sides={sides} active={active} stops={stops} onMove={setKm} />

      <LastStop plan={plan} option={option} onShow={setKm} />

      <div className="stones-wrap">
        <div className="stones-head">
          <h3>Try another leaving time</h3>
          <p>Each stone shows how many km have a fog warning.</p>
        </div>
        <Stones options={plan.options} total={total} picked={picked} suggested={suggested} onPick={setPicked} />
        <Key />
      </div>

      <Suspense fallback={<div className="map" />}>
        <RouteMap geometry={plan.geometry} stretches={option.stretches} share={km / total} onPick={goTo} />
      </Suspense>

      <div className="road-wrap">
        <h3>Along the road</h3>
        <RoadList stretches={option.stretches} here={here.index} onPick={goTo} />
        <p className="fine">
          {plan.dataUpdatedAt
            ? `Newest airport reading: ${istClock(plan.dataUpdatedAt)}, ${istDay(plan.dataUpdatedAt)}. `
            : "No airport readings were available. "}
          Arrival times assume normal driving speed with no stops.
        </p>
      </div>
    </section>
  );
}

function worstSpot(stretches: Stretch[]): number {
  const likely = stretches.filter((s) => s.level === "HIGH");
  const warned = likely.length > 0 ? likely : stretches.filter((s) => s.level === "POSSIBLE");
  if (warned.length === 0) return 0;
  const metres = (s: Stretch) => s.evidence?.visibilityM ?? Infinity;
  const worst = warned.reduce((a, b) => (metres(b) < metres(a) ? b : a));
  return (worst.fromKm + worst.toKm) / 2;
}

/** How far along the road each place is. */
function placeStops(geometry: LonLat[], total: number, places: Place[]) {
  const line = cumulativeKm(geometry);
  const length = line[line.length - 1]! || 1;
  return places.map((place, i) => {
    if (i === 0) return { name: place.name, km: 0 };
    if (i === places.length - 1) return { name: place.name, km: total };
    let nearest = 0;
    let best = Infinity;
    geometry.forEach((p, j) => {
      const away = distanceKm(p, [place.lon, place.lat]);
      if (away < best) [best, nearest] = [away, j];
    });
    return { name: place.name, km: (line[nearest]! / length) * total };
  });
}

/** Keeps "5 am" on one line. */
const clock = (iso: string) => istClock(iso).replace(" ", "\u00a0");

function verdict({ summary, departAt }: DepartureOption, better: DepartureOption | null, isBest: boolean): string {
  const at = clock(departAt);
  const then = better ? ` ${clock(better.departAt)} has fewer warnings.` : "";
  if (isBest) return `${at} has the fewest fog warnings.`;
  if (summary.highKm > 0) return `Fog is likely if you leave at ${at}.${then}`;
  if (summary.possibleKm > 0) return `Fog is possible if you leave at ${at}.${then}`;
  if (summary.noSignsKm === 0) return `We can't tell if there'll be fog at ${at}.`;
  return `No fog signs at ${at}, where we can check.`;
}

function detail({ highKm, possibleKm, notSureKm }: RiskSummary, total: number): string {
  const warned = [highKm > 0 && `likely on ${highKm} km`, possibleKm > 0 && `possible on ${possibleKm} km`].filter(Boolean).join(" and ");
  const first = warned ? `Of ${total} km, fog is ${warned}.` : "Fog can still form, so check again before you leave.";
  return notSureKm > 0 ? `${first} We can't tell for ${notSureKm} km.` : first;
}

interface StonesProps {
  options: DepartureOption[];
  total: number;
  picked: number;
  suggested: number;
  onPick(index: number): void;
}

const Stones = memo(function Stones({ options, total, picked, suggested, onPick }: StonesProps) {
  return (
    <div className="stones" role="group" aria-label="Leaving times">
      {options.map(({ departAt, summary }, i) => (
        <button key={departAt} className="stone" aria-pressed={i === picked} onClick={() => onPick(i)}>
          {i === suggested && <span className="stone-best">Fewest</span>}
          <span className="stone-cap">{istClock(departAt)}</span>
          <span className="stone-body">
            <span className="stone-km">{summary.highKm + summary.possibleKm}</span>
            <span className="stone-text">km</span>
            <span className="stone-bar" aria-hidden="true">
              {LEVEL_ORDER.map((level) => (
                <i key={level} data-level={level} style={{ width: `${(100 * summary[LEVELS[level].km]) / total}%` }} />
              ))}
            </span>
          </span>
        </button>
      ))}
    </div>
  );
});

function Key() {
  return (
    <ul className="key" aria-label="What the colours mean">
      {LEVEL_ORDER.map((level) => (
        <li key={level}>
          <i data-level={level} aria-hidden="true" />
          {LEVELS[level].label}
          {level === "NOT_SURE" && <span>(not enough data there)</span>}
        </li>
      ))}
    </ul>
  );
}

/** Neighbouring stretches with the same risk read as one. */
function groupStretches(stretches: Stretch[]): Stretch[][] {
  return stretches.reduce<Stretch[][]>((groups, s) => {
    const last = groups[groups.length - 1];
    if (last && last[0]!.level === s.level) last.push(s);
    else groups.push([s]);
    return groups;
  }, []);
}

const RoadList = memo(function RoadList({ stretches, here, onPick }: { stretches: Stretch[]; here: number; onPick(s: Stretch): void }) {
  const groups = useMemo(() => groupStretches(stretches), [stretches]);
  return (
    <ol className="road">
      {groups.map((group) => {
        const first = group[0]!;
        const last = group[group.length - 1]!;
        const near = group.filter((s) => s.nearestStation && s.nearestStation.distanceKm <= NEAR_STATION_KM);
        const places = [...new Set(near.map((s) => s.nearestStation!.city))];
        const start = istClock(first.arriveAt);
        const end = istClock(last.arriveAt);
        const isHere = here >= first.index && here <= last.index;
        return (
          <li key={first.index} data-level={first.level}>
            <button aria-current={isHere ? "location" : undefined} onClick={() => onPick(first)}>
              <span className="road-head">
                <strong>{LEVELS[first.level].label}</strong>
                <span>
                  {first.fromKm} to {last.toKm} km
                </span>
              </span>
              <span>
                {start === end ? `Around ${start}` : `${start} to ${end}`}
                {places.length > 0 && `, near ${places.join(" and ")}`}
              </span>
              {first.level !== "NOT_SURE" && <span className="reason">{strongestReason(group)}</span>}
            </button>
          </li>
        );
      })}
    </ol>
  );
});

function strongestReason(group: Stretch[]): string {
  const best = group.reduce((a, b) => (b.reasons.length > a.reasons.length ? b : a));
  return `${best.reasons.join(". ")}.`;
}
