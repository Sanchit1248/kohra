import { useEffect, useState } from "react";
import { formatVisibility } from "../shared/fogRules";
import { istClock } from "../shared/time";
import type { Stretch } from "../shared/types";
import { LEVELS } from "./levels";
import { Windscreen } from "./Windscreen";

interface Props {
  stretches: Stretch[];
  total: number;
  km: number;
  at: string;
  stops: { name: string; km: number }[];
  onMove(km: number | ((now: number) => number)): void;
}

const DRIVE_MS = 16_000;

/** The trip as a drive: a windscreen, and a road you can slide along. */
export function Drive({ stretches, total, km, at, stops, onMove }: Props) {
  const [playing, setPlaying] = useState(false);
  const stretch = stretches.find((s) => km <= s.toKm) ?? stretches[stretches.length - 1]!;
  const view = viewOf(stretch);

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
      <div className="glass">
        <Windscreen
          visibilityM={view.visibilityM}
          at={at}
          travelled={km}
          kmLeft={Math.round(total - km)}
          label={`Illustration of the road ahead. ${view.title}`}
        />
        {view.visibilityM === null && <p className="glass-note">No reading for this stretch</p>}
      </div>

      <div className="dash">
        <div className="dash-read">
          <span className="dash-time">{istClock(roundToMinutes(at, 5))}</span>
          <div className="dash-text" data-level={stretch.level}>
            <strong>{LEVELS[stretch.level].label}</strong>
            <p>{view.title}</p>
            <p className="dash-why">{view.why}</p>
          </div>
        </div>
        <div className="dash-road">
          <button className="play" onClick={toggle}>
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d={playing ? "M3 2h4v12H3z M9 2h4v12H9z" : "M3 1.5v13L14 8z"} />
            </svg>
            {playing ? "Pause" : "Drive it"}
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
              aria-label="Where you are on the road"
              aria-valuetext={`${Math.round(km)} of ${total} km, ${istClock(at)}, ${LEVELS[stretch.level].label}`}
              onChange={(e) => {
                setPlaying(false);
                onMove(Number(e.target.value));
              }}
            />
            <div className="slider-stops" aria-hidden="true">
              {stops.map((s) => (
                <span key={`${s.name}${s.km}`} style={{ left: `${(100 * s.km) / total}%` }}>
                  {s.name}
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
function viewOf({ level, evidence, reasons }: Stretch): { visibilityM: number | null; title: string; why: string } {
  const why = `${reasons.join(". ")}.`;
  if (level === "NOT_SURE") return { visibilityM: null, title: "We can't tell how far you'd see.", why };
  if (!evidence) {
    // Damp air alone gives no distance, so the picture is only an example.
    const example = level === "HIGH" ? 300 : 800;
    return { visibilityM: example, title: `Drawn at ${formatVisibility(example)}, as an example.`, why };
  }
  const seen = formatVisibility(evidence.visibilityM);
  const distance = evidence.visibilityM > 5000 ? "You'd see a long way" : seen.startsWith("under") ? `You'd see ${seen}` : `You'd see about ${seen}`;
  const basis = { now: "if it stays as it is now", lastNight: "if it's like a day earlier", forecast: "if the forecast is right" }[evidence.from];
  return { visibilityM: evidence.visibilityM, title: `${distance}, ${basis}.`, why };
}

function roundToMinutes(iso: string, minutes: number): string {
  const step = minutes * 60_000;
  return new Date(Math.round(Date.parse(iso) / step) * step).toISOString();
}
