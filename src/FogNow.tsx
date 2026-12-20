import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { addMs, istDay } from "../shared/time";
import type { FogNowResponse, FogPlace } from "../shared/types";
import { fogNow } from "./api";
import { city, clock, currentLang, say, t, visibility } from "./lang";
import { LEVELS } from "./levels";
import { NightSlider } from "./NightSlider";
import { Windscreen } from "./Windscreen";

const StationMap = lazy(() => import("./StationMap").then((m) => ({ default: m.StationMap })));

const DENSE_M = 210;
const FOG_M = 1010;
const SHOWN = 10;

const BANDS = [
  { level: "HIGH", label: { en: "Dense fog, 200 m or less", hi: "घना कोहरा, 200 मीटर या कम" }, weight: 2 },
  { level: "POSSIBLE", label: { en: "Fog, up to 1 km", hi: "कोहरा, 1 किमी तक" }, weight: 1 },
  { level: "NO_SIGNS", label: { en: "Over 1 km", hi: "1 किमी से ज़्यादा" }, weight: 0 },
] as const;
const bandOf = (metres: number) => BANDS[metres <= DENSE_M ? 0 : metres <= FOG_M ? 1 : 2]!;
const SILENT = { color: "#a9b5bc", weight: -1 };

const whole = (metres: number) => (metres >= 10_000 ? t("over 10 km", "10 किमी से ज़्यादा") : visibility(metres));
const about = (metres: number) => (metres >= 10_000 || metres < 50 ? whole(metres) : t(`about ${whole(metres)}`, `करीब ${whole(metres)} तक`));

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
          {t("Try again", "फिर कोशिश करें")}
        </button>
      </div>
    );
  }
  if (!data || data.places.length === 0) {
    return (
      <p className="status" role="status">
        {data
          ? t(
              "No airport or weather office has reported in the last day. Try again later.",
              "पिछले एक दिन में किसी एयरपोर्ट या मौसम केंद्र की रिपोर्ट नहीं आई। थोड़ी देर बाद फिर देखें।",
            )
          : t("Collecting readings from airports and weather offices…", "एयरपोर्ट और मौसम केंद्रों की रिपोर्ट ला रहे हैं…")}
      </p>
    );
  }

  const at = data.marks[mark]!;
  const isNow = mark === data.marks.length - 1;
  const { foggy, reporting } = counts[mark]!;
  const isToday = istDay(at) === istDay(data.marks[data.marks.length - 1]!);
  const when = isNow
    ? t("right now", "अभी")
    : t(`at ${clock(at)} ${isToday ? "today" : "yesterday"}`, `${isToday ? "आज" : "कल"} ${clock(at)}`);
  const town = data.places.find((p) => p.id === picked) ?? data.places[0]!;
  const seen = town.seen[mark] ?? null;
  const isAirport = town.kind === "airport";
  const reportedAt = seen && clock(addMs(at, -seen[1] * 60_000));

  return (
    <div className="fog-now">
      <div className="page-intro">
        <h1>
          {foggy > 0
            ? t(`Fog in ${foggy} of ${reporting} towns ${when}`, `${when} ${reporting} में से ${foggy} शहरों में कोहरा`)
            : t(`No fog in the ${reporting} towns reporting ${when}`, `${when} रिपोर्ट देने वाले ${reporting} शहरों में कोहरा नहीं`)}
        </h1>
      </div>

      <div className="fog-now-map">
        <Suspense fallback={<div className="map" />}>
          <StationMap key={currentLang()} dots={dots} selected={town.id} onPick={setPicked} />
        </Suspense>
        <NightSlider marks={data.marks} counts={counts} mark={mark} onMove={setMark} />
      </div>

      <div className="drive night">
        <div className="glass">
          <Windscreen
            visibilityM={seen && seen[0]}
            at={at}
            label={
              seen
                ? t(`Illustration of a road where you can see ${about(seen[0])}`, `ऐसी सड़क की तस्वीर जहाँ ${about(seen[0])} दिखता है`)
                : t("No report, so no picture", "रिपोर्ट नहीं है, इसलिए तस्वीर भी नहीं")
            }
          />
        </div>
        <div className="dash">
          <div className="dash-read">
            <span className="dash-time">{clock(at)}</span>
            <div className="dash-text" data-level={seen ? bandOf(seen[0]).level : "NOT_SURE"}>
              <strong>{city(town.city)}</strong>
              <p>
                {seen
                  ? t(`People could see ${about(seen[0])}.`, `लोगों को ${about(seen[0])} दिख रहा था।`)
                  : t(
                      `No report from the ${isAirport ? "airport" : "weather office"} around this time.`,
                      `इस समय के आसपास ${isAirport ? "एयरपोर्ट" : "मौसम केंद्र"} की कोई रिपोर्ट नहीं है।`,
                    )}
              </p>
              {seen && (
                <p className="dash-why">
                  {t(
                    `${isAirport ? "Airport" : "Weather office"} report from ${reportedAt}. The road may differ.`,
                    `${isAirport ? "एयरपोर्ट" : "मौसम केंद्र"} की ${reportedAt} की रिपोर्ट। सड़क पर हाल अलग हो सकता है।`,
                  )}
                </p>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="road-wrap">
        <ul className="key" aria-label={t("What the colours mean", "रंगों का मतलब")}>
          {BANDS.map(({ level, label }) => (
            <li key={level}>
              <i data-level={level} aria-hidden="true" />
              {say(label)}
            </li>
          ))}
          <li>
            <i className="silent" aria-hidden="true" />
            {t("No report then", "उस समय रिपोर्ट नहीं")}
          </li>
        </ul>
        <h2 className="small">{t(`Lowest ${when}`, `${when} सबसे कम कहाँ दिख रहा था`)}</h2>
        <ol className="road">
          {rows.slice(0, all ? undefined : SHOWN).map((row) => {
            const [metres] = row.seen[mark]!;
            return (
              <li key={row.id} data-level={bandOf(metres).level}>
                <button aria-current={row.id === town.id ? "location" : undefined} onClick={() => setPicked(row.id)}>
                  <span className="road-head">
                    <strong>{city(row.city)}</strong>
                    <span>{whole(metres)}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
        {rows.length > SHOWN && (
          <button className="secondary" onClick={() => setAll(!all)}>
            {all ? t("Show fewer", "कम दिखाएँ") : t(`Show all ${rows.length}`, `सभी ${rows.length} दिखाएँ`)}
          </button>
        )}
        <p className="fine">
          {t(
            "Measured by airports and government weather offices. Many offices report only every 3 hours, and some not at night, so a reading can be up to 3 and a half hours old.",
            "यह दृश्यता एयरपोर्ट और सरकारी मौसम केंद्र नापते हैं। कई केंद्र हर 3 घंटे में ही रिपोर्ट देते हैं और कुछ रात में नहीं देते, इसलिए रिपोर्ट साढ़े 3 घंटे तक पुरानी हो सकती है।",
          )}
        </p>
      </div>
    </div>
  );
}
