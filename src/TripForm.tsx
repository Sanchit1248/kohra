import { useMemo, useState, type FormEvent } from "react";
import { hoursBetween, istClock, istDay } from "../shared/time";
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

/** A shared link can be opened days later, so move a time we can't check to the usual one. */
export function withUsableTime(trip: TripRequest): { trip: TripRequest; moved: boolean } {
  const lead = hoursBetween(new Date().toISOString(), trip.departAt);
  if (lead > 0 && lead < 15.5) return { trip, moved: false };
  return { trip: { ...trip, departAt: usualDeparture(departureTimes()) }, moved: true };
}

interface Props {
  initial: TripRequest;
  busy: boolean;
  onPlan(trip: TripRequest): void;
}

export function TripForm({ initial, busy, onPlan }: Props) {
  const times = useMemo(() => [...new Set([...departureTimes(), initial.departAt])].sort(), [initial.departAt]);
  const [origin, setOrigin] = useState<Place | null>(initial.origin);
  const [via, setVia] = useState<Place | null>(initial.via?.[0] ?? null);
  const [destination, setDestination] = useState<Place | null>(initial.destination);
  const [departAt, setDepartAt] = useState(initial.departAt);
  const [error, setError] = useState("");
  const [locating, setLocating] = useState(false);
  // The place boxes keep their own text, so replace them when we fill them in.
  const [filled, setFilled] = useState(0);
  const today = istDay(new Date().toISOString());

  const swap = () => {
    setOrigin(destination);
    setDestination(origin);
    setFilled(filled + 1);
  };

  const locate = () => {
    setError("");
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        // To about 1 km: enough for a road, and it doesn't put someone's house in a shared link.
        setOrigin({ name: "My location", lat: Number(coords.latitude.toFixed(2)), lon: Number(coords.longitude.toFixed(2)) });
        setFilled((n) => n + 1);
        setLocating(false);
      },
      () => {
        setError("We couldn't get your location. Type your town instead.");
        setLocating(false);
      },
      { timeout: 10_000, maximumAge: 600_000 },
    );
  };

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
      <div className="trip-help">
        {"geolocation" in navigator && (
          <button type="button" onClick={locate} disabled={locating}>
            {locating ? "Finding you…" : "Start from my location"}
          </button>
        )}
        <button type="button" onClick={swap}>
          Swap start and end
        </button>
      </div>
      <PlaceInput key={`from${filled}`} label="From" value={origin} onChange={setOrigin} />
      <PlaceInput label="Through" value={via} onChange={setVia} optional />
      <PlaceInput key={`to${filled}`} label="To" value={destination} onChange={setDestination} />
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
