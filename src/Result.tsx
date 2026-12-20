import { lazy, memo, Suspense, useCallback, useMemo, useState, type ReactNode } from "react";
import { NEAR_STATION_KM } from "../shared/fogRules";
import { cumulativeKm, distanceKm } from "../shared/geo";
import { reasonSentences } from "../shared/reasons";
import { addMs } from "../shared/time";
import type { DepartureOption, LonLat, Place, RiskSummary, Stretch, TripPlan } from "../shared/types";
import { Drive } from "./Drive";
import { city, clock, currentLang, day, listed, t, useLang } from "./lang";
import { LastStop } from "./LastStop";
import { LEVEL_ORDER, levelName, LEVELS } from "./levels";
import { hasFewerWarnings, warnedParts } from "./tripLink";

// The map library is large, so the answer shows before it loads.
const RouteMap = lazy(() => import("./RouteMap").then((m) => ({ default: m.RouteMap })));

interface Props {
  plan: TripPlan;
  /** Start, any stops, and destination. */
  places: Place[];
  /** Opens on a later leaving time, counted in hours. */
  startLater?: number;
  /** Shown under the leaving times, for the one that's picked. Live trips only. */
  tools?(later: number): ReactNode;
  children?: ReactNode;
}

/** One road, seven leaving times. Used for live trips and for the replay. */
export function Result({ plan, places, startLater = 0, tools, children }: Props) {
  const total = plan.distanceKm;
  const [picked, setPicked] = useState(startLater);
  // Open at the worst part, since that's what people came to see.
  const [km, setKm] = useState(() => worstSpot((plan.options[startLater] ?? plan).stretches));
  const option = plan.options[picked] ?? plan.options[0]!;
  const suggested = plan.suggestion ? plan.options.findIndex((o) => o.departAt === plan.suggestion!.departAt) : -1;
  const better = suggested > 0 && hasFewerWarnings(plan.options[suggested]!, option) ? plan.options[suggested]! : null;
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
            {t(`See ${clock(better.departAt)}`, `${clock(better.departAt)} का हाल देखें`)}
          </button>
        )}
        {children}
      </div>

      <Drive stretches={option.stretches} total={total} km={km} sides={sides} active={active} stops={stops} onMove={setKm} />

      <LastStop plan={plan} option={option} onShow={setKm} />

      <div className="stones-wrap">
        <div className="stones-head">
          <h3>{t("Try another leaving time", "निकलने का दूसरा समय देखें")}</h3>
          <p>{t("Each stone shows how many km have a fog warning.", "हर पत्थर बताता है कि कितने किमी पर कोहरे की चेतावनी है।")}</p>
        </div>
        <Stones options={plan.options} total={total} picked={picked} suggested={suggested} onPick={setPicked} />
        <Key />
      </div>

      {tools?.(picked)}

      <Suspense fallback={<div className="map" />}>
        <RouteMap key={currentLang()} geometry={plan.geometry} stretches={option.stretches} share={km / total} onPick={goTo} />
      </Suspense>

      <div className="road-wrap">
        <h3>{t("Along the road", "रास्ते में")}</h3>
        <RoadList stretches={option.stretches} here={here.index} onPick={goTo} />
        <p className="fine">
          {plan.dataUpdatedAt
            ? t(
                `Newest visibility reading: ${clock(plan.dataUpdatedAt)}, ${day(plan.dataUpdatedAt)}.`,
                `दृश्यता की सबसे नई रिपोर्ट: ${day(plan.dataUpdatedAt)}, ${clock(plan.dataUpdatedAt)}।`,
              )
            : t("No visibility readings were available.", "दृश्यता की कोई रिपोर्ट नहीं मिली।")}{" "}
          {t("Arrival times assume normal driving speed with no stops.", "पहुँचने का समय आम रफ़्तार से, बिना रुके चलने पर है।")}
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
const unbroken = (iso: string) => clock(iso).replaceAll(" ", "\u00a0");

function verdict({ summary, departAt }: DepartureOption, better: DepartureOption | null, isBest: boolean): string {
  const at = unbroken(departAt);
  const then = better ? t(` ${unbroken(better.departAt)} has fewer warnings.`, ` ${unbroken(better.departAt)} निकलने पर चेतावनियाँ कम हैं।`) : "";
  if (isBest) return t(`${at} has the fewest fog warnings.`, `${at} निकलने पर कोहरे की चेतावनियाँ सबसे कम हैं।`);
  if (summary.highKm > 0) return t(`Fog is likely if you leave at ${at}.`, `${at} निकले तो कोहरे के पूरे आसार हैं।`) + then;
  if (summary.possibleKm > 0) return t(`Fog is possible if you leave at ${at}.`, `${at} निकले तो कोहरा मिल सकता है।`) + then;
  if (summary.noSignsKm === 0) return t(`We can't tell if there'll be fog at ${at}.`, `${at} निकले तो कोहरा मिलेगा या नहीं, हम नहीं बता सकते।`);
  return t(`No fog signs at ${at}, where we can check.`, `${at} निकलने पर, जहाँ हम जाँच सकते हैं, वहाँ कोहरे के संकेत नहीं हैं।`);
}

function detail({ highKm, possibleKm, notSureKm }: RiskSummary, total: number): string {
  const warned = warnedParts(highKm, possibleKm);
  const first = warned.length
    ? t(`Of ${total} km, fog is ${listed(warned)}.`, `${total} किमी में से ${listed(warned)}।`)
    : t("Fog can still form, so check again before you leave.", "कोहरा फिर भी बन सकता है, इसलिए निकलने से पहले दोबारा जाँचें।");
  return notSureKm > 0 ? `${first} ${t(`We can't tell for ${notSureKm} km.`, `${notSureKm} किमी के बारे में हम नहीं बता सकते।`)}` : first;
}

/** "सुबह 5 बजे" is too wide for a stone, so it takes two lines there. */
function StoneTime({ at }: { at: string }) {
  const [part, time] = at.split(" ");
  return <span className="stone-cap">{t(<>{at}</>, <><small>{part}</small> {time}</>)}</span>;
}

interface StonesProps {
  options: DepartureOption[];
  total: number;
  picked: number;
  suggested: number;
  onPick(index: number): void;
}

const Stones = memo(function Stones({ options, total, picked, suggested, onPick }: StonesProps) {
  useLang();
  return (
    <div className="stones" role="group" aria-label={t("Leaving times", "निकलने के समय")}>
      {options.map(({ departAt, summary }, i) => (
        <button key={departAt} className="stone" aria-pressed={i === picked} onClick={() => onPick(i)}>
          {i === suggested && <span className="stone-best">{t("Fewest", "सबसे कम")}</span>}
          <StoneTime at={clock(departAt)} />
          <span className="stone-body">
            <span className="stone-km">{summary.highKm + summary.possibleKm}</span>
            <span className="stone-text">{t("km", "किमी")}</span>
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
    <ul className="key" aria-label={t("What the colours mean", "रंगों का मतलब")}>
      {LEVEL_ORDER.map((level) => (
        <li key={level}>
          <i data-level={level} aria-hidden="true" />
          {levelName(level)}
          {level === "NOT_SURE" && <span>{t("(not enough data there)", "(वहाँ की जानकारी कम है)")}</span>}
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
  const lang = useLang();
  const groups = useMemo(() => groupStretches(stretches), [stretches]);
  return (
    <ol className="road">
      {groups.map((group) => {
        const first = group[0]!;
        const last = group[group.length - 1]!;
        const near = group.filter((s) => s.nearestStation && s.nearestStation.distanceKm <= NEAR_STATION_KM);
        const places = [...new Set(near.map((s) => city(s.nearestStation!.city)))];
        const start = clock(first.arriveAt);
        const end = clock(last.arriveAt);
        const isHere = here >= first.index && here <= last.index;
        return (
          <li key={first.index} data-level={first.level}>
            <button aria-current={isHere ? "location" : undefined} onClick={() => onPick(first)}>
              <span className="road-head">
                <strong>{levelName(first.level)}</strong>
                <span>
                  {t(`${first.fromKm} to ${last.toKm} km`, `${first.fromKm} से ${last.toKm} किमी`)}
                </span>
              </span>
              <span>
                {start === end ? t(`Around ${start}`, `${start} के आसपास`) : t(`${start} to ${end}`, `${start} से ${end} तक`)}
                {places.length > 0 && t(`, near ${places.join(" and ")}`, `, ${places.join(" और ")} के पास`)}
              </span>
              {first.level !== "NOT_SURE" && <span className="reason">{reasonSentences(mostReasons(group), lang)}</span>}
            </button>
          </li>
        );
      })}
    </ol>
  );
});

const mostReasons = (group: Stretch[]) => group.reduce((a, b) => (b.reasons.length > a.reasons.length ? b : a)).reasons;
