import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { istClock, istDay } from "../shared/time";
import type { PlanResponse, TripRequest } from "../shared/types";
import { Accuracy } from "./Accuracy";
import { planTrip, watchTrip } from "./api";
import { FogNow } from "./FogNow";
import { Replay } from "./Replay";
import { Result } from "./Result";
import { ShareButton } from "./ShareButton";
import { demoTrip, TripForm, withUsableTime } from "./TripForm";
import { lastTrip, readTripHash, rememberTrip, tripHash } from "./tripLink";
import { Windscreen } from "./Windscreen";

const PAGES = [
  ["#trip", "Trip"],
  ["#now", "Fog now"],
  ["#replay", "Replay"],
  ["#accuracy", "Accuracy"],
] as const;

function currentPage(): string {
  const page = location.hash.split("?")[0]!;
  return PAGES.some(([hash]) => hash === page) ? page : "#trip";
}

function usePage(): string {
  const [page, setPage] = useState(currentPage);
  useEffect(() => {
    const update = () => {
      setPage(currentPage());
      scrollTo(0, 0);
    };
    addEventListener("hashchange", update);
    return () => removeEventListener("hashchange", update);
  }, []);
  return page;
}

export function App() {
  const page = usePage();
  // Leads back to the planned trip, so a refresh after visiting another page keeps it.
  const [tripLink, setTripLink] = useState(() => (readTripHash(location.hash) ? location.hash : "#trip"));
  return (
    <>
      <header>
        <a className="brand" href={tripLink}>
          Kohra
        </a>
        <nav aria-label="Pages">
          {PAGES.map(([hash, label]) => (
            <a key={hash} href={hash === "#trip" ? tripLink : hash} aria-current={page === hash ? "page" : undefined}>
              {label}
            </a>
          ))}
        </nav>
      </header>
      <main>
        {/* Kept mounted so a planned trip survives a look at the other pages. */}
        <div hidden={page !== "#trip"}>
          <TripPage onLink={setTripLink} />
        </div>
        {page === "#now" && <FogNow />}
        {page === "#replay" && <Replay />}
        {page === "#accuracy" && <Accuracy />}
      </main>
      <footer>
        <p>
          <strong>Never drive on our word alone.</strong> Fog can form without any of the signs we check. If you can't see the road, slow down, use
          low beam, and stop somewhere off the road.
        </p>
        <p>
          Forecast by <a href="https://open-meteo.com/">Open-Meteo</a> using the UK Met Office model. Airport readings from the{" "}
          <a href="https://aviationweather.gov/">Aviation Weather Center</a> and the{" "}
          <a href="https://mesonet.agron.iastate.edu/">Iowa Environmental Mesonet</a>. Indian weather office reports through{" "}
          <a href="https://www.ogimet.com/">Ogimet</a>. Roads and fuel pumps from{" "}
          <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>.
        </p>
      </footer>
    </>
  );
}

interface Opening {
  trip: TripRequest;
  isExample: boolean;
  /** The link's leaving time couldn't be checked, so we used another. */
  moved: boolean;
}

function openingTrip(): Opening {
  const linked = readTripHash(location.hash);
  if (linked) return { ...withUsableTime(linked), isExample: false };
  const last = lastTrip();
  // The heading shows the new leaving time, so there is no need to explain it for your own trip.
  if (last) return { trip: withUsableTime(last).trip, isExample: false, moved: false };
  return { trip: demoTrip(), isExample: true, moved: false };
}

function TripPage({ onLink }: { onLink(link: string): void }) {
  const [opening, setOpening] = useState(openingTrip);
  const [trip, setTrip] = useState(opening.trip);
  const [isExample, setIsExample] = useState(opening.isExample);
  const [moved, setMoved] = useState(opening.moved);
  const shownLink = useRef("");
  const [editing, setEditing] = useState(false);
  const [plan, setPlan] = useState<PlanResponse | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const running = useRef<AbortController | null>(null);
  const places = useMemo(() => [trip.origin, ...(trip.via ?? []), trip.destination], [trip]);

  const run = useCallback(async (request: TripRequest, example: boolean) => {
    running.current?.abort();
    const controller = new AbortController();
    running.current = controller;
    setBusy(true);
    setError("");
    try {
      const result = await planTrip(request, controller.signal);
      setTrip(request);
      setPlan(result);
      setIsExample(example);
      setEditing(false);
      if (!example) {
        const link = tripHash(request);
        shownLink.current = link;
        onLink(link);
        if (currentPage() === "#trip") history.replaceState(null, "", link);
      }
    } catch (problem) {
      if (controller.signal.aborted) return;
      setError((problem as Error).message);
    }
    setBusy(false);
  }, [onLink]);

  // Open on a real answer for tomorrow morning instead of an empty page.
  useEffect(() => {
    void run(opening.trip, opening.isExample);
    return () => running.current?.abort();
  }, [run, opening]);

  // Someone pasted another trip link into this tab.
  useEffect(() => {
    const open = () => {
      if (location.hash === shownLink.current || !readTripHash(location.hash)) return;
      const next = openingTrip();
      setTrip(next.trip);
      setIsExample(false);
      setMoved(next.moved);
      setPlan(null);
      setEditing(false);
      setOpening(next);
      onLink(location.hash);
    };
    addEventListener("hashchange", open);
    return () => removeEventListener("hashchange", open);
  }, [onLink]);

  const day = istDay(trip.departAt) === istDay(new Date().toISOString()) ? "today" : "tomorrow";
  return (
    <>
      <div className="trip-bar">
        <h1>
          {trip.origin.name} to {trip.destination.name}
        </h1>
        <p>
          {isExample && "Example. "}
          {trip.via?.[0] ? `Through ${trip.via[0].name}, ${day}` : `Leaving ${day}`} at {istClock(trip.departAt)}
        </p>
        <button className="secondary" aria-expanded={editing} aria-controls="trip-form" onClick={() => setEditing(!editing)}>
          {editing ? "Close" : isExample ? "Check your trip" : "Change trip"}
        </button>
      </div>
      <div id="trip-form" hidden={!editing}>
        <TripForm
          key={tripHash(opening.trip)}
          initial={opening.trip}
          busy={busy}
          onPlan={(request) => {
            setMoved(false);
            rememberTrip(request);
            void run(request, false);
          }}
        />
      </div>
      {error && (
        <div className="status error" role="alert">
          <p>{error}</p>
          {!editing && (
            <button className="secondary" onClick={() => run(trip, isExample)}>
              Try again
            </button>
          )}
        </div>
      )}
      {!plan && busy && (
        <div className="loading" role="status">
          <Windscreen visibilityM={60} at={trip.departAt} label="" />
          <p>Checking visibility readings and the forecast along the road…</p>
        </div>
      )}
      {plan && moved && (
        <p className="status">
          The leaving time in this link has passed or is too far ahead, so we checked {day} at {istClock(trip.departAt)} instead.
        </p>
      )}
      {plan && plan.forecastMissingKm > 0 && (
        <div className="status error" role="alert">
          <p>
            The forecast didn't load for {plan.forecastMissingKm >= plan.distanceKm - 1 ? "this road" : `${plan.forecastMissingKm} km of this road`}, so
            this check may miss fog.
          </p>
          <button className="secondary" disabled={busy} onClick={() => run(trip, isExample)}>
            {busy ? "Checking…" : "Check again"}
          </button>
        </div>
      )}
      {plan && (
        <div className={busy ? "stale" : undefined} aria-busy={busy}>
          <Result key={plan.plannedAt} plan={plan} places={places}>
            {plan.alertsAvailable && <WatchButton trip={trip} />}
            <ShareButton trip={trip} />
          </Result>
          <a className="teaser" href="#replay">
            <Windscreen visibilityM={48} at="2025-12-23T02:30:00Z" label="Illustration of dense fog, with a truck just visible ahead" />
            <span>
              <strong>See a really foggy morning, Delhi to Lucknow</strong>
              On 23 December 2025, people at Delhi airport could see about 50 m. See what we'd have told you the evening before.
            </span>
          </a>
        </div>
      )}
    </>
  );
}

function WatchButton({ trip }: { trip: TripRequest }) {
  const [link, setLink] = useState("");
  const [message, setMessage] = useState("");
  const watch = async () => {
    setMessage("Setting up your alerts…");
    try {
      setLink((await watchTrip(trip)).telegramLink);
      setMessage("");
    } catch (problem) {
      setMessage((problem as Error).message);
    }
  };
  if (link) {
    return (
      <a className="secondary" href={link} target="_blank" rel="noreferrer">
        Open Telegram and tap Start
      </a>
    );
  }
  return (
    <>
      <button className="secondary" onClick={watch}>
        Alert me if this changes
      </button>
      {message && <p role="status">{message}</p>}
    </>
  );
}
