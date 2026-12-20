import { useEffect, useState } from "react";
import { istClock } from "../shared/time";
import { clock, t } from "./lang";

interface Props {
  marks: string[];
  counts: { foggy: number; dense: number }[];
  mark: number;
  onMove(mark: number | ((now: number) => number)): void;
}

const STEP_MS = 420;

/** "रात 12" fits under the slider, "रात 12 बजे" doesn't. */
const label = (iso: string) => clock(iso).replace(" बजे", "");

/** The last 24 hours as a road to slide along, with a bar for how many towns had fog. */
export function NightSlider({ marks, counts, mark, onMove }: Props) {
  const [playing, setPlaying] = useState(false);
  const [paused, setPaused] = useState(false);
  const last = marks.length - 1;
  const most = Math.max(1, ...counts.map((c) => c.foggy));

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => onMove((now) => Math.min(last, now + 1)), STEP_MS);
    return () => clearInterval(timer);
  }, [playing, last, onMove]);

  useEffect(() => {
    if (mark >= last) setPlaying(false);
  }, [mark, last]);

  const toggle = () => {
    // Plays the whole night, unless you stopped it part way.
    if (!playing && (!paused || mark >= last)) onMove(0);
    setPaused(playing);
    setPlaying(!playing);
  };

  const left = (i: number) => ({ left: `${(100 * i) / last}%` });
  const labels = marks.flatMap((m, i) => {
    const roomy = i > 3 && i < last - 3;
    return roomy && ["12 am", "6 am", "12 pm", "6 pm"].includes(istClock(m)) ? [i] : [];
  });

  return (
    <div className="night-control">
      <button className="play" onClick={toggle}>
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d={playing ? "M3 2h4v12H3z M9 2h4v12H9z" : "M3 1.5v13L14 8z"} />
        </svg>
        {playing ? t("Pause", "रोकें") : paused && mark < last ? t("Carry on", "आगे चलाएँ") : t("Play the night", "पूरी रात चलाएँ")}
      </button>
      <div className="slider night-slider">
        <div className="night-bars" aria-hidden="true">
          {counts.map((c, i) => (
            <span key={marks[i]} style={left(i)} data-here={i === mark}>
              <i data-level="POSSIBLE" style={{ height: `${(100 * (c.foggy - c.dense)) / most}%` }} />
              <i data-level="HIGH" style={{ height: `${(100 * c.dense) / most}%` }} />
            </span>
          ))}
        </div>
        <input
          type="range"
          min={0}
          max={last}
          step={1}
          value={mark}
          aria-label={t("Time in the last 24 hours", "पिछले 24 घंटों में समय")}
          aria-valuetext={`${mark === last ? t("Now", "अभी") : clock(marks[mark]!)}, ${t(`fog in ${counts[mark]!.foggy} towns`, `${counts[mark]!.foggy} शहरों में कोहरा`)}`}
          onChange={(e) => {
            setPlaying(false);
            setPaused(false);
            onMove(Number(e.target.value));
          }}
        />
        <div className="slider-stops" aria-hidden="true">
          <span>{label(marks[0]!)}</span>
          {labels.map((i) => (
            <span key={i} style={left(i)}>
              {label(marks[i]!)}
            </span>
          ))}
          <span style={left(last)}>{t("Now", "अभी")}</span>
        </div>
      </div>
    </div>
  );
}
