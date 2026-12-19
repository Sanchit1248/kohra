import { useEffect, useState } from "react";
import { formatVisibility } from "../shared/fogRules";
import { istClock } from "../shared/time";
import type { ReplayNight } from "../shared/types";
import { Result } from "./Result";

const PLACES = [
  { name: "Delhi", lat: 28.614, lon: 77.209 },
  { name: "Agra", lat: 27.18, lon: 77.96 },
  { name: "Lucknow", lat: 26.847, lon: 80.946 },
];

const longDay = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "long", year: "numeric" });

const fogBand = (metres: number | null) =>
  metres === null ? undefined : metres <= 210 ? "dense" : metres <= 1010 ? "fog" : undefined;

export function Replay() {
  const [nights, setNights] = useState<ReplayNight[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [night, setNight] = useState(0);
  const [frame, setFrame] = useState(0);

  useEffect(() => {
    fetch("/replay.json")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then(setNights, () => setFailed(true));
  }, []);

  if (failed) return <p className="status error">The replay didn't load. Refresh the page to try again.</p>;
  if (!nights) return <p className="status">Loading the replay…</p>;
  const current = nights[night]!;
  const shown = current.frames[frame] ?? current.frames[0]!;

  return (
    <>
      <div className="page-intro">
        <h1>Delhi to Lucknow, on two real foggy nights</h1>
        <p>
          A replay from last winter, not live. Each check uses only what was known at that moment: airport readings so far, and the forecast
          from a day before.
        </p>
        <div className="choices" role="group" aria-label="Choose a night">
          {nights.map((n, i) => (
            <button
              key={n.day}
              aria-pressed={i === night}
              onClick={() => {
                setNight(i);
                setFrame(0);
              }}
            >
              <strong>{longDay.format(new Date(n.departAt))}</strong>
              {n.title}
            </button>
          ))}
        </div>
        <p>{current.note}</p>
        <div className="choices compact" role="group" aria-label="When we checked">
          {current.frames.map((f, i) => (
            <button key={f.asOf} aria-pressed={i === frame} onClick={() => setFrame(i)}>
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <Result key={shown.asOf} plan={shown.plan} places={PLACES}>
        <p className="replay-tag">Replay of {longDay.format(new Date(current.departAt))}</p>
      </Result>

      <section className="observed">
        <h2>What the airports saw that morning</h2>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th scope="col">Airport</th>
                {current.observed[0]!.readings.map((r) => (
                  <th scope="col" key={r.at}>
                    {istClock(r.at)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {current.observed.map((o) => (
                <tr key={o.city}>
                  <th scope="row">{o.city}</th>
                  {o.readings.map((r) => (
                    <td key={r.at} data-fog={fogBand(r.visibilityM)}>
                      {r.visibilityM === null ? "No reading" : formatVisibility(r.visibilityM)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="fine">
          How far people could see. Dark cells are dense fog, about 200 m or less. Lighter cells are fog, about 1 km or less. Agra has no saved
          readings from last winter, so that part of the road relies on the forecast alone.
        </p>
      </section>
    </>
  );
}
