import { cityName } from "./cities";
import { formatVisibility, NEAR_STATION_KM, type PlaceReading } from "./fogRules";
import type { Lang } from "./lang";
import { istClock } from "./time";
import type { Reason, Stretch } from "./types";

/** "Agra airport had", "आगरा एयरपोर्ट पर". */
function placeName({ city, kind }: PlaceReading["place"], lang: Lang): string {
  const name = cityName(city, lang);
  if (lang === "hi") return `${name} ${kind === "airport" ? "एयरपोर्ट" : "मौसम केंद्र"} पर`;
  return `${name} ${kind === "airport" ? "airport" : "weather office"}`;
}

/** Weather offices report a range, such as 50 to 200 m, so theirs is "about". */
function seen({ place, visibilityM }: PlaceReading, lang: Lang): string {
  const text = formatVisibility(visibilityM, lang);
  const about = place.kind === "office" && visibilityM >= 50;
  if (lang === "hi") return `${about ? "करीब " : ""}${text}${visibilityM >= 50 ? " तक" : ""} दिख रहा था`;
  return about ? `about ${text}` : text;
}

/** One reason for a rating, as a sentence without its full stop. */
export function reasonText(reason: Reason, lang: Lang): string {
  const hi = lang === "hi";
  switch (reason.kind) {
    case "forecastVisibility": {
      const text = formatVisibility(reason.visibilityM, lang);
      return hi ? `पूर्वानुमान में दृश्यता ${text} है` : `Forecast visibility is ${text}`;
    }
    case "forecastHumidity":
      return hi ? `पूर्वानुमान में हवा की नमी ${reason.pct}% है` : `Forecast humidity is ${reason.pct}%`;
    case "reported":
    case "alreadyFoggy": {
      const { reading, kind } = reason;
      const at = istClock(reading.observedAt, lang);
      if (hi) return `${at}${kind === "alreadyFoggy" ? " ही" : ""} ${placeName(reading.place, lang)} ${seen(reading, lang)}`;
      return `${placeName(reading.place, lang)} ${kind === "reported" ? "reported" : "already had"} ${seen(reading, lang)} at ${at}`;
    }
    case "dayEarlier":
    case "noFogDayEarlier": {
      const { reading, sameHour, kind } = reason;
      const at = istClock(reading.observedAt, lang);
      const place = placeName(reading.place, lang);
      const when = hi ? `एक दिन पहले ${sameHour ? "इसी समय" : at}` : `${sameHour ? "at this hour" : `at ${at}`} a day earlier`;
      if (kind === "dayEarlier") return hi ? `${when} ${place} ${seen(reading, lang)}` : `${place} had ${seen(reading, lang)} ${when}`;
      return hi ? `पूर्वानुमान 1 किमी से ऊपर है, और ${when} ${place} कोहरा नहीं था` : `Forecast is above 1 km and ${place} had no fog ${when}`;
    }
    case "someMissing":
      return hi ? "इस हिस्से की कुछ जानकारी नहीं मिली" : "Some of the data for this stretch is missing";
    case "forecastMissing":
      return hi ? "इस हिस्से का पूर्वानुमान नहीं मिला" : "The forecast for this stretch is missing";
    case "nobodyReporting":
      return hi ? "आसपास कहीं से दृश्यता की रिपोर्ट नहीं मिल रही" : "Nobody is reporting visibility near here";
    case "farReading":
      return hi ? `दृश्यता की सबसे पास की रिपोर्ट ${reason.km} किमी दूर की है` : `The nearest visibility reading is ${reason.km} km away`;
  }
}

/** All the reasons, as full sentences. */
export function reasonSentences(reasons: Reason[], lang: Lang): string {
  const stop = lang === "hi" ? "।" : ".";
  return reasons.map((reason) => reasonText(reason, lang) + stop).join(" ");
}

/** "near Agra", or "about 140 km in" when nobody reports close by. */
export function whereabouts({ nearestStation, fromKm }: Pick<Stretch, "nearestStation" | "fromKm">, lang: Lang): string {
  if (nearestStation && nearestStation.distanceKm <= NEAR_STATION_KM) {
    const name = cityName(nearestStation.city, lang);
    return lang === "hi" ? `${name} के पास` : `near ${name}`;
  }
  return lang === "hi" ? `करीब ${fromKm} किमी आगे` : `about ${fromKm} km in`;
}
