import { useCallback, useEffect, useRef, useState } from "react";
import type { PlanResponse, TripRequest } from "../shared/types";
import { Accuracy } from "./Accuracy";
import { planTrip, watchTrip } from "./api";
import { Replay } from "./Replay";
import { Result } from "./Result";
import { demoTrip, TripForm } from "./TripForm";

const PAGES = [
  ["#trip", "Plan a trip"],
  ["#replay", "Last winter's fog"],
  ["#accuracy", "How accurate is it?"],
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
  const [trip, setTrip] = useState<TripRequest | null>(null);
  const [plan, setPlan] = useState<PlanResponse | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const running = useRef<AbortController | null>(null);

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
    } catch (problem) {
      if (controller.signal.aborted) return;
      setPlan(null);
      setError((problem as Error).message);
    }
    setBusy(false);
  }, []);

  // Open on a real answer for tomorrow morning instead of an empty page.
  useEffect(() => {
    void run(demoTrip());
    return () => running.current?.abort();
  }, [run]);

  return (
    <>
      <div className="ask">
        <h1>Will there be fog on your drive?</h1>
        <p>Enter a road trip in north India. We'll show where you're likely to hit fog and whether leaving later helps.</p>
        <TripForm busy={busy} onPlan={run} />
      </div>
      {error && (
        <p className="status error" role="alert">
          {error}
        </p>
      )}
      {!plan && busy && <p className="status">Checking airport readings and the forecast along the road…</p>}
      {plan && trip && (
        <div className={busy ? "stale" : undefined}>
          <Result key={plan.plannedAt} plan={plan} from={trip.origin.name} to={trip.destination.name}>
            {plan.alertsAvailable && <WatchButton trip={trip} />}
          </Result>
          {plan.summary.highKm === 0 && (
            <p className="status">
              Quiet night? <a href="#replay">See what it said on a foggy one.</a>
            </p>
          )}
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
        Watch this trip
      </button>
      {message && <p role="status">{message}</p>}
    </>
  );
}
