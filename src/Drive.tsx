import { useEffect, useRef, useState } from "react";
import { reasonSentences } from "../shared/reasons";
import type { Stretch } from "../shared/types";
import { city, clock, currentLang, t, visibility } from "./lang";
import { levelName } from "./levels";
import { Mirror } from "./Mirror";
import { Windscreen } from "./Windscreen";

/** This spot on the road, for one leaving time. */
export interface Side {
  departAt: string;
  at: string;
  stretch: Stretch;
}

interface Props {
  stretches: Stretch[];
  total: number;
  km: number;
  /** One leaving time, or two to compare: left and right halves of the glass. */
  sides: Side[];
  /** The side the rest of the page is about. */
  active: number;
  stops: { name: string; km: number }[];
  onMove(km: number | ((now: number) => number)): void;
}

const DRIVE_MS = 16_000;

/** The trip as a drive: a windscreen, and a road you can slide along. */
export function Drive({ stretches, total, km, sides, active, stops, onMove }: Props) {
  const [playing, setPlaying] = useState(false);
  const glass = useRef<HTMLDivElement>(null);
  const { at, stretch } = sides[active]!;
  const views = sides.map((side) => viewOf(side.stretch));
  const view = views[active]!;
  const split = sides.length === 2;

  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      // One still picture per stretch instead of continuous movement.
      const timer = setInterval(() => onMove((now) => Math.min(total, now + total / stretches.length)), 900);
      return () => clearInterval(timer);
    }
    let last = performance.now();
    const tick = (time: number) => {
      const step = ((time - last) / DRIVE_MS) * total;
      last = time;
      onMove((now) => Math.min(total, now + step));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, total, stretches.length, onMove]);

  useEffect(() => {
    if (km >= total) setPlaying(false);
  }, [km, total]);

  const toggle = () => {
    if (!playing && km >= total) onMove(0);
    setPlaying(!playing);
  };

  return (
    <div className="drive">
      <div className="glass" ref={glass}>
        {sides.map((side, i) => (
          <div key={i} className="half" data-half={split ? i : undefined}>
            <Windscreen
              visibilityM={views[i]!.visibilityM}
              at={side.at}
              travelled={km}
              kmLeft={Math.round(total - km)}
              label={`${t(
                `Illustration of the road ahead if you leave at ${clock(side.departAt)}.`,
                `${clock(side.departAt)} निकलने पर आगे की सड़क की तस्वीर।`,
              )} ${views[i]!.title}`}
            />
            {split && (
              <p className="half-tag" data-active={i === active}>
                <strong>{t(`Leave ${clock(side.departAt)}`, `${clock(side.departAt)} निकलें`)}</strong>
                {views[i]!.short}
              </p>
            )}
          </div>
        ))}
        {!split && view.visibilityM === null && <p className="glass-note">{t("No reading for this stretch", "इस हिस्से की कोई रिपोर्ट नहीं")}</p>}
      </div>
      <Mirror glass={glass} visibilityM={view.visibilityM} at={at} level={stretch.level} />

      <div className="dash">
        <div className="dash-read">
          <span className="dash-time">{clock(roundToMinutes(at, 5))}</span>
          <div className="dash-text" data-level={stretch.level}>
            <strong>{levelName(stretch.level)}</strong>
            <p>{view.title}</p>
            <p className="dash-why">{view.why}</p>
          </div>
        </div>
        <div className="dash-road">
          <button className="play" onClick={toggle}>
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d={playing ? "M3 2h4v12H3z M9 2h4v12H9z" : "M3 1.5v13L14 8z"} />
            </svg>
            {playing ? t("Pause", "रोकें") : t("Drive it", "चलाकर देखें")}
          </button>
          <div className="slider">
            <div className="strip" aria-hidden="true">
              {stretches.map((s) => (
                <i key={s.index} data-level={s.level} style={{ flexGrow: s.toKm - s.fromKm }} />
              ))}
            </div>
            <input
              type="range"
              min={0}
              max={total}
              step={1}
              value={Math.round(km)}
              aria-label={t("Where you are on the road", "आप सड़क पर कहाँ हैं")}
              aria-valuetext={`${t(`${Math.round(km)} of ${total} km`, `${total} में से ${Math.round(km)} किमी`)}, ${clock(at)}, ${levelName(stretch.level)}`}
              onChange={(e) => {
                setPlaying(false);
                onMove(Number(e.target.value));
              }}
            />
            <div className="slider-stops" aria-hidden="true">
              {stops.map((s) => (
                <span key={`${s.name}${s.km}`} style={{ left: `${(100 * s.km) / total}%` }}>
                  {city(s.name)}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** What the picture shows and what it is based on. The numbers come from evidence, not a prediction. */
function viewOf({ level, evidence, reasons }: Stretch): { visibilityM: number | null; title: string; short: string; why: string } {
  const why = reasonSentences(reasons, currentLang());
  if (level === "NOT_SURE") {
    const title = t("We can't tell how far you'd see.", "कितनी दूर तक दिखेगा, हम नहीं बता सकते।");
    return { visibilityM: null, title, short: t("Can't tell", "पता नहीं"), why };
  }
  if (!evidence) {
    // Damp air alone gives no distance, so the picture is only an example.
    const example = level === "HIGH" ? 300 : 800;
    const title = t(`Drawn at ${visibility(example)}, as an example.`, `यह तस्वीर ${visibility(example)} मानकर बनी है, सिर्फ़ उदाहरण के लिए।`);
    return { visibilityM: example, title, short: t("Damp air", "नम हवा"), why };
  }
  const { visibilityM, from } = evidence;
  const seen = visibility(visibilityM);
  const basis = {
    now: t("if it stays as it is now", "हाल अभी जैसा रहा"),
    lastNight: t("if it's like a day earlier", "हाल एक दिन पहले जैसा रहा"),
    forecast: t("if the forecast is right", "पूर्वानुमान सही रहा"),
  }[from];
  const [distance, short] =
    visibilityM > 5000
      ? [t("You'd see a long way", "काफ़ी दूर तक दिखेगा"), t("Over 5 km", "5 किमी से ज़्यादा")]
      : visibilityM < 50
        ? [t(`You'd see ${seen}`, `${seen} दिखेगा`), t("Under 50 m", seen)]
        : [t(`You'd see about ${seen}`, `करीब ${seen} तक दिखेगा`), t(`About ${seen}`, `करीब ${seen}`)];
  return { visibilityM, title: t(`${distance}, ${basis}.`, `${basis} तो ${distance}।`), short, why };
}

function roundToMinutes(iso: string, minutes: number): string {
  const step = minutes * 60_000;
  return new Date(Math.round(Date.parse(iso) / step) * step).toISOString();
}
