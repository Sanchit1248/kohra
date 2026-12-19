import { lazy, Suspense, useMemo, useState, type ReactNode } from "react";
import { NEAR_STATION_KM } from "../shared/fogRules";
import { istClock, istDay } from "../shared/time";
import type { DepartureOption, Stretch, TripPlan } from "../shared/types";
import { LEVEL_ORDER, LEVELS } from "./levels";

// The map library is large, so the answer shows before it loads.
const RouteMap = lazy(() => import("./RouteMap").then((m) => ({ default: m.RouteMap })));

interface Props {
  plan: TripPlan;
  from: string;
  to: string;
  children?: ReactNode;
}

/** One road, seven departure times. Used for live trips and for the replay. */
export function Result({ plan, from, to, children }: Props) {
  const [picked, setPicked] = useState(0);
  const option = plan.options[picked] ?? plan.options[0]!;
  const suggested = plan.suggestion ? plan.options.findIndex((o) => o.departAt === plan.suggestion!.departAt) : -1;

  return (
    <section className="result">
      <div className="answer" aria-live="polite">
        <h2>{headline(option)}</h2>
        <p>{advice(plan, picked, suggested)}</p>
        {suggested > 0 && picked !== suggested && (
          <button className="secondary" onClick={() => setPicked(suggested)}>
            Show leaving at {istClock(plan.options[suggested]!.departAt)}
          </button>
        )}
        {children}
      </div>

      <div className="stones-wrap">
        <h3>If you leave at…</h3>
        <div className="stones" role="group" aria-label="Compare departure times">
          {plan.options.map((o, i) => (
            <Milestone key={o.departAt} option={o} total={plan.distanceKm} selected={i === picked} onSelect={() => setPicked(i)} />
          ))}
        </div>
      </div>

      <Suspense fallback={<div className="map" />}>
        <RouteMap geometry={plan.geometry} stretches={option.stretches} />
      </Suspense>

      <div className="road-wrap">
        <h3>
          {from} to {to}, {plan.distanceKm} km
        </h3>
        <RoadList stretches={option.stretches} />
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

function headline({ summary, departAt }: DepartureOption): string {
  const at = istClock(departAt);
  if (summary.highKm > 0) return `Leave at ${at} and fog is likely on ${summary.highKm}\u00a0km of this road`;
  if (summary.possibleKm > 0) return `Leave at ${at} and fog is possible on ${summary.possibleKm}\u00a0km of this road`;
  if (summary.noSignsKm === 0) return `We can't tell if this road will be foggy at ${at}`;
  return `No fog signs at ${at} where we have readings`;
}

function advice(plan: TripPlan, picked: number, suggested: number): string {
  const { highKm, possibleKm, notSureKm } = plan.options[picked]!.summary;
  const blind = notSureKm > 0 ? ` We can't tell for ${notSureKm} km, where no airport is close enough.` : "";
  if (suggested > 0 && picked !== suggested) {
    const better = plan.options[suggested]!;
    const { summary } = better;
    const warned =
      summary.highKm > 0
        ? `fog likely on ${summary.highKm} km`
        : summary.possibleKm > 0
          ? `fog possible on ${summary.possibleKm} km`
          : "none where we have readings";
    const unsure = summary.notSureKm > 0 ? `. We still can't tell for ${summary.notSureKm} km` : "";
    return `Leaving at ${istClock(better.departAt)} has fewer fog warnings: ${warned}${unsure}.`;
  }
  if (suggested > 0) return `This has the fewest fog warnings of the seven times we compared.${blind} Check again before you leave.`;
  if (highKm + possibleKm > 0) return `None of the next six hours has fewer fog warnings than your chosen time.${blind}`;
  return `Fog can still form.${blind} Check again before you leave.`;
}

function Milestone(props: { option: DepartureOption; total: number; selected: boolean; onSelect(): void }) {
  const { option, total, selected, onSelect } = props;
  const { highKm, possibleKm } = option.summary;
  const [km, text] = highKm > 0 ? [highKm, "km likely"] : possibleKm > 0 ? [possibleKm, "km possible"] : ["None", "no warnings"];
  return (
    <button className="stone" aria-pressed={selected} onClick={onSelect}>
      <span className="stone-cap">{istClock(option.departAt)}</span>
      <span className="stone-body">
        <span className="stone-km">{km}</span>
        <span className="stone-text">{text}</span>
        <span className="stone-bar" aria-hidden="true">
          {LEVEL_ORDER.map((level) => (
            <i key={level} data-level={level} style={{ width: `${(100 * option.summary[LEVELS[level].km]) / total}%` }} />
          ))}
        </span>
      </span>
    </button>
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

function RoadList({ stretches }: { stretches: Stretch[] }) {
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
        return (
          <li key={first.index} data-level={first.level}>
            <div className="road-head">
              <strong>{LEVELS[first.level].label}</strong>
              <span>
                {first.fromKm} to {last.toKm} km
              </span>
            </div>
            <p>
              {start === end ? `Around ${start}` : `${start} to ${end}`}
              {places.length > 0 && `, near ${places.join(" and ")}`}
            </p>
            <p className="reason">{reasonFor(group)}</p>
          </li>
        );
      })}
    </ol>
  );
}

function reasonFor(group: Stretch[]): string {
  const first = group[0]!;
  if (first.level === "NOT_SURE") {
    const tooFar = group.some((s) => s.reasons[0]?.startsWith("The nearest"));
    return tooFar
      ? "Too far from any airport reading, and the forecast shows nothing. Forecasts often miss fog."
      : `${first.reasons[0]}.`;
  }
  // The stretch with the most evidence explains the group best.
  const best = group.reduce((a, b) => (b.reasons.length > a.reasons.length ? b : a));
  return `${best.reasons.join(". ")}.`;
}
