import { useMemo, useState, type FormEvent } from "react";
import { hoursBetween, istClock, istDay } from "../shared/time";
import type { Place, TripDraft, TripRequest } from "../shared/types";
import { DescribeTrip } from "./DescribeTrip";
import { clock, currentLang, t } from "./lang";
import { PlaceInput, toPlace } from "./PlaceInput";

const HALF_HOUR = 1_800_000;

/** Every half hour for the next 15 hours, shown in India time wherever the browser is. */
function departureTimes(): string[] {
  const first = Math.ceil(Date.now() / HALF_HOUR) * HALF_HOUR;
  return Array.from({ length: 31 }, (_, i) => new Date(first + i * HALF_HOUR).toISOString());
}

/** 5 am if it's in range, since that's when fog trips go wrong. */
function usualDeparture(times: string[]): string {
  return times.find((time) => istClock(time) === "5 am") ?? times[2]!;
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
  canDescribe: boolean;
  onPlan(trip: TripRequest): void;
}

export function TripForm({ initial, busy, canDescribe, onPlan }: Props) {
  const times = useMemo(departureTimes, []);
  const [origin, setOrigin] = useState<Place | null>(initial.origin);
  const [via, setVia] = useState<Place | null>(initial.via?.[0] ?? null);
  const [destination, setDestination] = useState<Place | null>(initial.destination);
  const [departAt, setDepartAt] = useState(initial.departAt);
  const [error, setError] = useState("");
  const [locating, setLocating] = useState(false);
  // The place boxes keep their own text, so replace them when we fill them in or the language changes.
  const [filled, setFilled] = useState(0);
  const boxes = `${filled}${currentLang()}`;
  const today = istDay(new Date().toISOString());
  /** A described trip can leave a little later than the list goes. */
  const choices = times.includes(departAt) ? times : [...times, departAt].sort();

  const fill = (draft: TripDraft) => {
    setOrigin(draft.origin && toPlace(draft.origin));
    setVia(draft.via && toPlace(draft.via));
    setDestination(draft.destination && toPlace(draft.destination));
    if (draft.departAt) setDepartAt(draft.departAt);
    setError("");
    setFilled(filled + 1);
  };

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
        setError(t("We couldn't get your location. Type your town instead.", "आपकी जगह पता नहीं चल पाई। अपने शहर का नाम लिखें।"));
        setLocating(false);
      },
      { timeout: 10_000, maximumAge: 600_000 },
    );
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!origin || !destination) {
      setError(
        t(
          `Choose ${origin ? "where you're going" : "where you start"} from the list that appears as you type.`,
          `लिखते समय जो सूची आती है, उसमें से ${origin ? "मंज़िल" : "शुरुआत की जगह"} चुनें।`,
        ),
      );
      return;
    }
    setError("");
    onPlan({ origin, destination, via: via ? [via] : [], departAt });
  };

  return (
    <>
      {canDescribe && <DescribeTrip onDraft={fill} />}
      <form className="trip-form" onSubmit={submit} noValidate>
        <div className="trip-help">
          {"geolocation" in navigator && (
            <button type="button" onClick={locate} disabled={locating}>
              {locating ? t("Finding you…", "आपकी जगह ढूँढ रहे हैं…") : t("Start from my location", "मेरी जगह से शुरू करें")}
            </button>
          )}
          <button type="button" onClick={swap}>
            {t("Swap start and end", "शुरुआत और मंज़िल बदलें")}
          </button>
        </div>
        <PlaceInput key={`from${boxes}`} label={t("From", "कहाँ से")} value={origin} onChange={setOrigin} />
        <PlaceInput key={`through${boxes}`} label={t("Through", "किस शहर से होकर")} value={via} onChange={setVia} optional />
        <PlaceInput key={`to${boxes}`} label={t("To", "कहाँ तक")} value={destination} onChange={setDestination} />
        <div className="field">
          <label htmlFor="depart">{t("Leaving", "निकलने का समय")}</label>
          <select id="depart" value={departAt} onChange={(e) => setDepartAt(e.target.value)}>
            {choices.map((time) => (
              <option key={time} value={time}>
                {istDay(time) === today ? t("Today", "आज") : t("Tomorrow", "कल")}, {clock(time)}
              </option>
            ))}
          </select>
        </div>
        <button className="primary" disabled={busy}>
          {busy ? t("Checking the road…", "सड़क जाँच रहे हैं…") : t("Check for fog", "कोहरा जाँचें")}
        </button>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </form>
    </>
  );
}
