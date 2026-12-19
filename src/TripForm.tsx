import { useMemo, useState, type FormEvent } from "react";
import { istClock, istDay } from "../shared/time";
import type { Place, TripRequest } from "../shared/types";
import { PlaceInput } from "./PlaceInput";

const HALF_HOUR = 1_800_000;

/** Every half hour for the next 15 hours, shown in India time wherever the browser is. */
function departureTimes(): string[] {
  const first = Math.ceil(Date.now() / HALF_HOUR) * HALF_HOUR;
  return Array.from({ length: 31 }, (_, i) => new Date(first + i * HALF_HOUR).toISOString());
}

/** 5 am if it's in range, since that's when fog trips go wrong. */
function usualDeparture(times: string[]): string {
  return times.find((t) => istClock(t) === "5 am") ?? times[2]!;
}

const DEMO = {
  origin: { name: "Delhi", lat: 28.614, lon: 77.209 },
  via: { name: "Agra", lat: 27.18, lon: 77.96 },
  destination: { name: "Lucknow", lat: 26.847, lon: 80.946 },
};

export function demoTrip(): TripRequest {
  return { origin: DEMO.origin, via: [DEMO.via], destination: DEMO.destination, departAt: usualDeparture(departureTimes()) };
}

export function TripForm({ busy, onPlan }: { busy: boolean; onPlan(trip: TripRequest): void }) {
  const times = useMemo(departureTimes, []);
  const [origin, setOrigin] = useState<Place | null>(DEMO.origin);
  const [via, setVia] = useState<Place | null>(DEMO.via);
  const [destination, setDestination] = useState<Place | null>(DEMO.destination);
  const [departAt, setDepartAt] = useState(() => usualDeparture(times));
  const [error, setError] = useState("");
  const today = istDay(new Date().toISOString());

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!origin || !destination) {
      setError(`Choose ${origin ? "where you're going" : "where you start"} from the list that appears as you type.`);
      return;
    }
    setError("");
    onPlan({ origin, destination, via: via ? [via] : [], departAt });
  };

  return (
    <form className="trip-form" onSubmit={submit} noValidate>
      <PlaceInput label="From" value={origin} onChange={setOrigin} />
      <PlaceInput label="Through" value={via} onChange={setVia} optional />
      <PlaceInput label="To" value={destination} onChange={setDestination} />
      <div className="field">
        <label htmlFor="depart">Leaving</label>
        <select id="depart" value={departAt} onChange={(e) => setDepartAt(e.target.value)}>
          {times.map((t) => (
            <option key={t} value={t}>
              {istDay(t) === today ? "Today" : "Tomorrow"}, {istClock(t)}
            </option>
          ))}
        </select>
      </div>
      <button className="primary" disabled={busy}>
        {busy ? "Checking the road…" : "Check for fog"}
      </button>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
