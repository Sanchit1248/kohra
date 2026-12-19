import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { istClock, istDay } from "../shared/time";
import type { PlanResponse, TripRequest } from "../shared/types";
import { Accuracy } from "./Accuracy";
import { planTrip, watchTrip } from "./api";
import { Replay } from "./Replay";
import { Result } from "./Result";
import { demoTrip, TripForm } from "./TripForm";
import { Windscreen } from "./Windscreen";

const PAGES = [
  ["#trip", "Your trip"],
  ["#replay", "A foggy night"],
  ["#accuracy", "Accuracy"],
] as const;

const currentPage = () => (PAGES.some(([hash]) => hash === location.hash) ? location.hash : "#trip");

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
  return (
    <>
      <header>
        <a className="brand" href="#trip">
          Kohra
        </a>
        <nav aria-label="Pages">
          {PAGES.map(([hash, label]) => (
            <a key={hash} href={hash} aria-current={page === hash ? "page" : undefined}>
              {label}
            </a>
          ))}
        </nav>
      </header>
      <main>
        {/* Kept mounted so a planned trip survives a look at the other pages. */}
        <div hidden={page !== "#trip"}>
          <TripPage />
        </div>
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
          <a href="https://mesonet.agron.iastate.edu/">Iowa Environmental Mesonet</a>. Roads from{" "}
          <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>.
        </p>
      </footer>
    </>
  );
}

function TripPage() {
  const [trip, setTrip] = useState<TripRequest>(demoTrip);
  const [isExample, setIsExample] = useState(true);
  const [editing, setEditing] = useState(false);
  const [plan, setPlan] = useState<PlanResponse | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const running = useRef<AbortController | null>(null);
  const places = useMemo(() => [trip.origin, ...(trip.via ?? []), trip.destination], [trip]);

  const run = useCallback(async (request: TripRequest) => {
    running.current?.abort();
    const controller = new AbortController();
    running.current = controller;
    setBusy(true);
    setError("");
    try {
      const result = await planTrip(request, controller.signal);
      setTrip(request);
      setPlan(result);
      setEditing(false);
    } catch (problem) {
      if (controller.signal.aborted) return;
      setError((problem as Error).message);
    }
    setBusy(false);
  }, []);

  // Open on a real answer for tomorrow morning instead of an empty page.
  useEffect(() => {
    void run(demoTrip());
    return () => running.current?.abort();
  }, [run]);

  const day = istDay(trip.departAt) === istDay(new Date().toISOString()) ? "today" : "tomorrow";
  return (
    <>
      <div className="trip-bar">
        <div>
          <h1>
            {trip.origin.name} to {trip.destination.name}
          </h1>
          <p>
            {trip.via?.[0] && `Through ${trip.via[0].name}, `}
            {trip.via?.[0] ? "leaving" : "Leaving"} {day} at {istClock(trip.departAt)}
            {isExample && ". This is an example."}
          </p>
        </div>
        <button className="secondary" aria-expanded={editing} aria-controls="trip-form" onClick={() => setEditing(!editing)}>
          {editing ? "Close" : isExample ? "Check your trip" : "Change trip"}
        </button>
      </div>
      <div id="trip-form" hidden={!editing}>
        <TripForm
          busy={busy}
          onPlan={(request) => {
            setIsExample(false);
            void run(request);
          }}
        />
      </div>
      {error && (
        <div className="status error" role="alert">
          <p>{error}</p>
          {!editing && (
            <button className="secondary" onClick={() => run(trip)}>
              Try again
            </button>
          )}
        </div>
      )}
      {!plan && busy && (
        <div className="loading" role="status">
          <Windscreen visibilityM={60} at={trip.departAt} label="" />
          <p>Checking airport readings and the forecast along the road…</p>
        </div>
      )}
      {plan && (
        <div className={busy ? "stale" : undefined} aria-busy={busy}>
          <Result key={plan.plannedAt} plan={plan} places={places}>
            {plan.alertsAvailable && <WatchButton trip={trip} />}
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
