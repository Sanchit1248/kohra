import { addMs } from "../shared/time";
import type { DepartureOption, RoadStop, TripPlan } from "../shared/types";
import { clock, t } from "./lang";

/** Expressway pumps can be far apart, but further back than this it's no longer "before the fog". */
const LOOK_BACK_KM = 100;

/** The last pump before the first stretch with the strongest warning. */
export function lastStopBefore(option: DepartureOption, stops: RoadStop[]): { stop: RoadStop; fogKm: number; likely: boolean } | null {
  const likely = option.stretches.find((s) => s.level === "HIGH");
  const fog = likely ?? option.stretches.find((s) => s.level === "POSSIBLE");
  if (!fog) return null;
  const before = stops.filter((s) => s.km <= fog.fromKm && s.km >= fog.fromKm - LOOK_BACK_KM && s.km > 0);
  const stop = before[before.length - 1];
  return stop ? { stop, fogKm: fog.fromKm, likely: Boolean(likely) } : null;
}

interface Props {
  plan: TripPlan;
  option: DepartureOption;
  onShow(km: number): void;
}

/** Drawn like the blue service signs beside Indian highways. */
export function LastStop({ plan, option, onShow }: Props) {
  const found = lastStopBefore(option, plan.stops);
  if (!found) return null;
  const { stop, fogKm, likely } = found;
  const at = addMs(option.departAt, (stop.km / plan.distanceKm) * plan.durationMin * 60_000);
  const gap = fogKm - stop.km;
  return (
    <section className="sign" aria-labelledby="last-stop">
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <rect width="48" height="48" rx="3" fill="#fbfbf8" />
        <path d="M11 41V9a3 3 0 0 1 3-3h13a3 3 0 0 1 3 3v32h2v2H9v-2zM15 10v10h11V10zM32 22h2a3 3 0 0 1 3 3v9a1.5 1.5 0 0 0 3 0V18l-5-5 1.6-1.6L42 17v17a3.8 3.8 0 0 1-7.6 0v-9H32z" fill="#20272c" />
      </svg>
      <div>
        <h3 id="last-stop">{t("Last fuel pump before the fog", "कोहरे से पहले का आखिरी पेट्रोल पंप")}</h3>
        <p>
          {t(
            `${stop.name || "A fuel pump"}, ${stop.km} km from the start. You'd pass it around ${clock(at)}. Fog is ${likely ? "likely" : "possible"} ${gap > 0 ? `${gap} km later` : "right after it"}.`,
            `${stop.name || "एक पेट्रोल पंप"}, शुरुआत से ${stop.km} किमी दूर। आप ${clock(at)} के आसपास यहाँ से गुज़रेंगे। ${gap > 0 ? `इसके ${gap} किमी बाद` : "इसके ठीक बाद"} ${likely ? "कोहरे के पूरे आसार हैं" : "कोहरा हो सकता है"}।`,
          )}
        </p>
        <p className="sign-note">
          {stop.allDay
            ? t("Listed as open all day and night.", "सूची में इसे दिन-रात खुला बताया गया है।")
            : t("We don't know if it's open at night.", "रात में खुला रहता है या नहीं, हमें नहीं पता।")}{" "}
          {t("From OpenStreetMap, so check it on the map first.", "जानकारी OpenStreetMap की है, इसलिए पहले नक्शे पर देख लें।")}
        </p>
      </div>
      <div className="sign-actions">
        <button onClick={() => onShow(stop.km)}>{t("See it on the road", "सड़क पर देखें")}</button>
        <a href={`https://www.google.com/maps/search/?api=1&query=${stop.lat},${stop.lon}`} target="_blank" rel="noreferrer">
          {t("Open in Google Maps", "Google Maps में खोलें")}
        </a>
      </div>
    </section>
  );
}
