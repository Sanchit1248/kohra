import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { formatVisibility } from "../shared/fogRules";
import { addMs, istClock, istDay } from "../shared/time";
import type { FogNowResponse, FogPlace } from "../shared/types";
import { fogNow } from "./api";
import { LEVELS } from "./levels";
import { NightSlider } from "./NightSlider";
import { Windscreen } from "./Windscreen";

const StationMap = lazy(() => import("./StationMap").then((m) => ({ default: m.StationMap })));

const DENSE_M = 210;
const FOG_M = 1010;
const SHOWN = 10;

const BANDS = [
  { level: "HIGH", label: "Dense fog, 200 m or less", weight: 2 },
  { level: "POSSIBLE", label: "Fog, up to 1 km", weight: 1 },
  { level: "NO_SIGNS", label: "Over 1 km", weight: 0 },
] as const;
const bandOf = (metres: number) => BANDS[metres <= DENSE_M ? 0 : metres <= FOG_M ? 1 : 2]!;
const SILENT = { color: "#a9b5bc", weight: -1 };

const whole = (metres: number) => (metres >= 10_000 ? "over 10 km" : formatVisibility(metres));
const about = (metres: number) => (/^(under|over)/.test(whole(metres)) ? whole(metres) : `about ${whole(metres)}`);

/** Opens on now if there is dense fog, otherwise on the foggiest hour of the last day. */
function openingMark(counts: { dense: number; foggy: number }[]): number {
  const last = counts.length - 1;
  if (counts[last]!.dense > 0) return last;
  return counts.reduce((best, c, i) => (c.dense > counts[best]!.dense || (c.dense === counts[best]!.dense && c.foggy >= counts[best]!.foggy) ? i : best), 0);
}

/** The town to follow: one in the thickest band at that hour, and of those the one that reported most through the night. */
function townToFollow(places: FogPlace[], mark: number): FogPlace {
  const weight = (p: FogPlace) => (p.seen[mark] ? bandOf(p.seen[mark]![0]).weight : -1);
  const reports = (p: FogPlace) => p.seen.filter(Boolean).length;
  return places.reduce((a, b) => (weight(b) > weight(a) || (weight(b) === weight(a) && reports(b) > reports(a)) ? b : a));
}

/** Last night's fog, hour by hour, as airports and weather offices saw it. */
export function FogNow() {
  const [data, setData] = useState<FogNowResponse | null>(null);
  const [error, setError] = useState("");
  const [mark, setMark] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [all, setAll] = useState(false);

  const load = useCallback(async (signal?: AbortSignal) => {
    setError("");
    try {
      setData(await fogNow(signal));
    } catch (problem) {
      if (!signal?.aborted) setError((problem as Error).message);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const counts = useMemo(
    () =>
      (data?.marks ?? []).map((_, i) => {
        const metres = data!.places.flatMap((p) => (p.seen[i] ? [p.seen[i]![0]] : []));
        return { reporting: metres.length, foggy: metres.filter((m) => m <= FOG_M).length, dense: metres.filter((m) => m <= DENSE_M).length };
      }),
    [data],
  );

  useEffect(() => {
    if (!data || data.places.length === 0) return;
    const start = openingMark(counts);
    setMark(start);
    // Stays put while the night plays, so you watch one town's fog come and go.
    setPicked(townToFollow(data.places, start).id);
  }, [data, counts]);

  const dots = useMemo(
    () =>
      (data?.places ?? []).map(({ id, lat, lon, seen }) => {
        const band = seen[mark] && bandOf(seen[mark]![0]);
        return { id, lat, lon, color: band ? LEVELS[band.level].color : SILENT.color, weight: band ? band.weight : SILENT.weight };
      }),
    [data, mark],
  );
  const rows = useMemo(
    () => (data?.places ?? []).filter((p) => p.seen[mark]).sort((a, b) => a.seen[mark]![0] - b.seen[mark]![0] || a.city.localeCompare(b.city)),
    [data, mark],
  );

  if (error) {
    return (
      <div className="status error" role="alert">
        <p>{error}</p>
        <button className="secondary" onClick={() => load()}>
          Try again
        </button>
      </div>
    );
  }
  if (!data) return <p className="status" role="status">Collecting readings from airports and weather offices…</p>;
  if (data.places.length === 0) return <p className="status">No airport or weather office has reported in the last day. Try again later.</p>;

  const at = data.marks[mark]!;
  const isNow = mark === data.marks.length - 1;
  const { foggy, reporting } = counts[mark]!;
  const when = isNow ? "right now" : `at ${istClock(at)} ${istDay(at) === istDay(data.marks[data.marks.length - 1]!) ? "today" : "yesterday"}`;
  const town = data.places.find((p) => p.id === picked) ?? data.places[0]!;
  const seen = town.seen[mark] ?? null;
  const reporter = town.kind === "airport" ? "airport" : "weather office";

  return (
    <div className="fog-now">
      <div className="page-intro">
        <h1>{foggy > 0 ? `Fog in ${foggy} of ${reporting} towns ${when}` : `No fog in the ${reporting} towns reporting ${when}`}</h1>
      </div>

      <div className="fog-now-map">
        <Suspense fallback={<div className="map" />}>
          <StationMap dots={dots} selected={town.id} onPick={setPicked} />
        </Suspense>
        <NightSlider marks={data.marks} counts={counts} mark={mark} onMove={setMark} />
      </div>

      <div className="drive night">
        <div className="glass">
          <Windscreen
            visibilityM={seen && seen[0]}
            at={at}
            label={seen ? `Illustration of a road where you can see ${about(seen[0])}` : "No report, so no picture"}
          />
        </div>
        <div className="dash">
          <div className="dash-read">
            <span className="dash-time">{istClock(at)}</span>
            <div className="dash-text" data-level={seen ? bandOf(seen[0]).level : "NOT_SURE"}>
              <strong>{town.city}</strong>
              <p>{seen ? `People could see ${about(seen[0])}.` : `No report from the ${reporter} around this time.`}</p>
              {seen && (
                <p className="dash-why">
                  {reporter === "airport" ? "Airport" : "Weather office"} report from {istClock(addMs(at, -seen[1] * 60_000))}. The road may differ.
                </p>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="road-wrap">
        <ul className="key" aria-label="What the colours mean">
          {BANDS.map(({ level, label }) => (
            <li key={level}>
              <i data-level={level} aria-hidden="true" />
              {label}
            </li>
          ))}
          <li>
            <i className="silent" aria-hidden="true" />
            No report then
          </li>
        </ul>
        <h2 className="small">Lowest {when}</h2>
        <ol className="road">
          {rows.slice(0, all ? undefined : SHOWN).map((row) => {
            const [metres] = row.seen[mark]!;
            return (
              <li key={row.id} data-level={bandOf(metres).level}>
                <button aria-current={row.id === town.id ? "location" : undefined} onClick={() => setPicked(row.id)}>
                  <span className="road-head">
                    <strong>{row.city}</strong>
                    <span>{whole(metres)}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
        {rows.length > SHOWN && (
          <button className="secondary" onClick={() => setAll(!all)}>
            {all ? "Show fewer" : `Show all ${rows.length}`}
          </button>
        )}
        <p className="fine">
          Measured by airports and government weather offices. Many offices report only every 3 hours, and some not at night, so a reading can be up
          to 3 and a half hours old.
        </p>
      </div>
    </div>
  );
}
