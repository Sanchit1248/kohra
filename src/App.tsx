import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { istDay } from "../shared/time";
import type { Place, PlanResponse, TripRequest } from "../shared/types";
import { Accuracy } from "./Accuracy";
import { planTrip, watchTrip } from "./api";
import { FogNow } from "./FogNow";
import { city, clock, say, setLang, t, useLang } from "./lang";
import { Replay } from "./Replay";
import { Result } from "./Result";
import { Roads, type Road } from "./Roads";
import { addRoad, otherRoutes } from "./compareRoads";
import { Send } from "./Send";
import { ShareButton } from "./ShareButton";
import { demoTrip, TripForm, withUsableTime } from "./TripForm";
import { lastTrip, readTripHash, rememberTrip, tripHash } from "./tripLink";
import { Windscreen } from "./Windscreen";

const PAGES = [
  ["#trip", { en: "Trip", hi: "सफ़र" }],
  ["#now", { en: "Fog now", hi: "अभी कोहरा" }],
  ["#replay", { en: "Replay", hi: "रीप्ले" }],
  ["#accuracy", { en: "Accuracy", hi: "कितना सही" }],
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
  const lang = useLang();
  useEffect(() => {
    document.documentElement.lang = lang === "hi" ? "hi" : "en-IN";
    document.title = t("Kohra: fog on your road trip", "कोहरा: आपके सफ़र में कोहरे की जाँच");
  }, [lang]);
  // Leads back to the planned trip, so a refresh after visiting another page keeps it.
  const [tripLink, setTripLink] = useState(() => (readTripHash(location.hash) ? location.hash : "#trip"));
  return (
    <>
      <header>
        <a className="brand" href={tripLink}>
          {t("Kohra", "कोहरा")}
        </a>
        <nav aria-label={t("Pages", "पेज")}>
          {PAGES.map(([hash, label]) => (
            <a key={hash} href={hash === "#trip" ? tripLink : hash} aria-current={page === hash ? "page" : undefined}>
              {say(label)}
            </a>
          ))}
        </nav>
        <button className="lang" lang={t("hi", "en")} onClick={() => setLang(t("hi", "en"))}>
          {t("हिंदी", "English")}
        </button>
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
          <strong>{t("Never drive on our word alone.", "सिर्फ़ हमारे भरोसे गाड़ी न चलाएँ।")}</strong>{" "}
          {t(
            "Fog can form without any of the signs we check. If you can't see the road, slow down, use low beam, and stop somewhere off the road.",
            "जिन संकेतों को हम जाँचते हैं, उनके बिना भी कोहरा बन सकता है। सड़क न दिखे तो रफ़्तार कम करें, लो बीम जलाएँ और सड़क से हटकर कहीं रुक जाएँ।",
          )}
        </p>
        <Credits />
      </footer>
    </>
  );
}

function Credits() {
  const meteo = <a href="https://open-meteo.com/">Open-Meteo</a>;
  const awc = <a href="https://aviationweather.gov/">Aviation Weather Center</a>;
  const iem = <a href="https://mesonet.agron.iastate.edu/">Iowa Environmental Mesonet</a>;
  const ogimet = <a href="https://www.ogimet.com/">Ogimet</a>;
  const osm = <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>;
  const geonames = <a href="https://www.geonames.org/">GeoNames</a>;
  return t(
    <p>
      Forecast by {meteo} using the UK Met Office and European (ECMWF) models. Airport readings from the {awc} and the {iem}. Indian weather
      office reports through {ogimet}. Roads and fuel pumps from {osm}. Town names from {geonames}.
    </p>,
    <p>
      पूर्वानुमान {meteo} से, जो ब्रिटेन के Met Office और यूरोप के ECMWF मॉडल इस्तेमाल करता है। एयरपोर्ट की रिपोर्ट {awc} और {iem} से। भारत के
      मौसम केंद्रों की रिपोर्ट {ogimet} से। सड़कें और पेट्रोल पंप {osm} से। शहरों के नाम {geonames} से।
    </p>,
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
  const [roads, setRoads] = useState<Road[]>([]);
  const [roadStatus, setRoadStatus] = useState<"ready" | "checking" | "done" | "failed">("ready");
  const [startLater, setStartLater] = useState(0);
  const running = useRef<AbortController | null>(null);
  const comparing = useRef<AbortController | null>(null);
  const places = useMemo(() => [trip.origin, ...(trip.via ?? []), trip.destination], [trip]);

  /** Puts the trip in the address, so it survives a refresh. */
  const showLink = useCallback((request: TripRequest) => {
    const link = tripHash(request);
    shownLink.current = link;
    onLink(link);
    if (currentPage() === "#trip") history.replaceState(null, "", link);
  }, [onLink]);

  const run = useCallback(async (request: TripRequest, example: boolean) => {
    running.current?.abort();
    const controller = new AbortController();
    running.current = controller;
    setBusy(true);
    setError("");
    // Starting again also stops a comparison that was under way.
    comparing.current?.abort();
    setRoadStatus((status) => (status === "checking" ? "ready" : status));
    try {
      const result = await planTrip(request, controller.signal);
      // One may have started on the old plan while this one loaded.
      comparing.current?.abort();
      setTrip(request);
      setPlan(result);
      setStartLater(0);
      setRoads([{ via: request.via ?? [], plan: result }]);
      setRoadStatus("ready");
      setIsExample(example);
      setEditing(false);
      if (!example) showLink(request);
    } catch (problem) {
      if (controller.signal.aborted) return;
      setError((problem as Error).message);
    }
    setBusy(false);
  }, [showLink]);

  // Open on a real answer for tomorrow morning instead of an empty page.
  useEffect(() => {
    void run(opening.trip, opening.isExample);
    return () => {
      running.current?.abort();
      comparing.current?.abort();
    };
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

  const compare = async (current: PlanResponse) => {
    comparing.current = new AbortController();
    const { signal } = comparing.current;
    let found: Road[] = [{ via: trip.via ?? [], plan: current }];
    const routes = otherRoutes(trip, current.geometry);
    let failed = 0;
    setRoads(found);
    setRoadStatus("checking");
    const check = async (via: Place[]) => {
      try {
        const plan = await planTrip({ ...trip, via }, signal);
        if (signal.aborted) return;
        found = addRoad(found, { via, plan });
        setRoads(found);
      } catch {
        failed++;
      }
    };
    await Promise.all(routes.map(check));
    if (!signal.aborted) setRoadStatus(routes.length > 0 && failed === routes.length ? "failed" : "done");
  };
  const show = (road: Road, later: number) => {
    const request = { ...trip, via: road.via };
    setTrip(request);
    setPlan(road.plan);
    setStartLater(later);
    if (isExample) return;
    rememberTrip(request);
    showLink(request);
  };

  const day = istDay(trip.departAt) === istDay(new Date().toISOString()) ? t("today", "आज") : t("tomorrow", "कल");
  const at = clock(trip.departAt);
  const stop = trip.via?.[0] && city(trip.via[0].name);
  const missingKm = plan?.forecastMissingKm ?? 0;
  const allMissing = plan !== null && missingKm >= plan.distanceKm - 1;
  return (
    <>
      <div className="trip-bar">
        <h1>
          {city(trip.origin.name)} {t("to", "से")} {city(trip.destination.name)}
        </h1>
        <p>
          {isExample && t("Example. ", "उदाहरण। ")}
          {t(stop ? `Through ${stop}, ${day} at ${at}` : `Leaving ${day} at ${at}`, `${stop ? `${stop} होकर, ` : ""}${day} ${at} निकलना`)}
        </p>
        <button className="secondary" aria-expanded={editing} aria-controls="trip-form" onClick={() => setEditing(!editing)}>
          {editing ? t("Close", "बंद करें") : isExample ? t("Check your trip", "अपना सफ़र जाँचें") : t("Change trip", "सफ़र बदलें")}
        </button>
      </div>
      <div id="trip-form" hidden={!editing}>
        <TripForm
          key={tripHash(trip)}
          initial={trip}
          busy={busy}
          canDescribe={plan?.describeAvailable ?? false}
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
              {t("Try again", "फिर कोशिश करें")}
            </button>
          )}
        </div>
      )}
      {!plan && busy && (
        <div className="loading" role="status">
          <Windscreen visibilityM={60} at={trip.departAt} label="" />
          <p>{t("Checking visibility readings and the forecast along the road…", "रास्ते की दृश्यता और पूर्वानुमान जाँच रहे हैं…")}</p>
        </div>
      )}
      {plan && moved && (
        <p className="status">
          {t(
            `The leaving time in this link has passed or is too far ahead, so we checked ${day} at ${at} instead.`,
            `इस लिंक में दिया निकलने का समय बीत चुका है या बहुत आगे का है, इसलिए हमने ${day} ${at} के लिए जाँच की।`,
          )}
        </p>
      )}
      {missingKm > 0 && (
        <div className="status error" role="alert">
          <p>
            {t(
              `The forecast didn't load for ${allMissing ? "this road" : `${missingKm} km of this road`}, so this check may miss fog.`,
              `${allMissing ? "इस सड़क" : `इस सड़क के ${missingKm} किमी`} का पूर्वानुमान नहीं मिला, इसलिए इस जाँच में कोहरा छूट सकता है।`,
            )}
          </p>
          <button className="secondary" disabled={busy} onClick={() => run(trip, isExample)}>
            {busy ? t("Checking…", "जाँच रहे हैं…") : t("Check again", "दोबारा जाँचें")}
          </button>
        </div>
      )}
      {plan && (
        <div className={busy ? "stale" : undefined} aria-busy={busy}>
          <Result
            key={plan.plannedAt + tripHash(trip)}
            plan={plan}
            places={places}
            startLater={startLater}
            tools={(later) => (
              <>
                <Roads roads={roads} showing={plan} later={later} status={roadStatus} onCompare={() => compare(plan)} onShow={(road) => show(road, later)} />
                <Send trip={trip} plan={plan} later={later} />
              </>
            )}
          >
            {plan.alertsAvailable && <WatchButton trip={trip} />}
            <ShareButton trip={trip} />
          </Result>
          <a className="teaser" href="#replay">
            <Windscreen
              visibilityM={48}
              at="2025-12-23T02:30:00Z"
              label={t("Illustration of dense fog, with a truck just visible ahead", "घने कोहरे की तस्वीर, जिसमें आगे एक ट्रक मुश्किल से दिख रहा है")}
            />
            <span>
              <strong>{t("See a really foggy morning, Delhi to Lucknow", "दिल्ली से लखनऊ, घने कोहरे वाली एक सुबह देखें")}</strong>
              {t(
                "On 23 December 2025, people at Delhi airport could see about 50 m. See what we'd have told you the evening before.",
                "23 दिसंबर 2025 को दिल्ली एयरपोर्ट पर करीब 50 मीटर तक ही दिख रहा था। देखें कि हम एक शाम पहले क्या बताते।",
              )}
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
    setMessage(t("Setting up your alerts…", "अलर्ट चालू कर रहे हैं…"));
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
        {t("Open Telegram and tap Start", "Telegram खोलें और Start दबाएँ")}
      </a>
    );
  }
  return (
    <>
      <button className="secondary" onClick={watch}>
        {t("Alert me if this changes", "बदलाव हो तो मुझे बताएँ")}
      </button>
      {message && <p role="status">{message}</p>}
    </>
  );
}
