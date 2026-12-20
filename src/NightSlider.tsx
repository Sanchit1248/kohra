import { useEffect, useState } from "react";
import { istClock } from "../shared/time";

interface Props {
  marks: string[];
  counts: { foggy: number; dense: number }[];
  mark: number;
  onMove(mark: number | ((now: number) => number)): void;
}

const STEP_MS = 420;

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
    if (i === 0 || i === last) return [];
    const clock = istClock(m);
    return (clock === "12 am" || clock === "6 am" || clock === "6 pm" || clock === "12 pm") && i > 3 && i < last - 3 ? [{ i, clock }] : [];
  });

  return (
    <div className="night-control">
      <button className="play" onClick={toggle}>
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d={playing ? "M3 2h4v12H3z M9 2h4v12H9z" : "M3 1.5v13L14 8z"} />
        </svg>
        {playing ? "Pause" : paused && mark < last ? "Carry on" : "Play the night"}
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
          aria-label="Time in the last 24 hours"
          aria-valuetext={`${mark === last ? "Now" : istClock(marks[mark]!)}, fog in ${counts[mark]!.foggy} towns`}
          onChange={(e) => {
            setPlaying(false);
            setPaused(false);
            onMove(Number(e.target.value));
          }}
        />
        <div className="slider-stops" aria-hidden="true">
          <span>{istClock(marks[0]!)}</span>
          {labels.map(({ i, clock }) => (
            <span key={i} style={left(i)}>
              {clock}
            </span>
          ))}
          <span style={left(last)}>Now</span>
        </div>
      </div>
    </div>
  );
}
