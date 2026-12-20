import { useSyncExternalStore } from "react";
import { cityName } from "../shared/cities";
import { formatVisibility } from "../shared/fogRules";
import type { Lang, Words } from "../shared/lang";
import { istClock, istDay } from "../shared/time";

const SAVED = "kohra.lang";
const isLang = (value: unknown): value is Lang => value === "en" || value === "hi";

function remember(lang: Lang): void {
  try {
    localStorage.setItem(SAVED, lang);
  } catch {}
}

/** A shared link brings its language along. Otherwise it's the last choice made here, then the browser's language. */
function openingLang(): Lang {
  if (typeof document === "undefined") return "en";
  const linked = new URLSearchParams(location.hash.split("?")[1]).get("lang");
  if (isLang(linked)) {
    // The link leaves the address once the trip is planned, and a refresh should keep the language.
    remember(linked);
    return linked;
  }
  try {
    const saved = localStorage.getItem(SAVED);
    if (isLang(saved)) return saved;
  } catch {}
  return navigator.language.startsWith("hi") ? "hi" : "en";
}

let lang = openingLang();
const listeners = new Set<() => void>();

export const currentLang = () => lang;

export function setLang(next: Lang): void {
  lang = next;
  remember(next);
  listeners.forEach((listener) => listener());
}

/** Redraws the component when the language changes. The app uses it at the top, and memo components need their own. */
export const useLang = () =>
  useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, currentLang);

/** Picks the words for the language being read. */
export const t = <T>(en: T, hi: T): T => (lang === "hi" ? hi : en);
export const say = (words: Words) => words[lang];

export const clock = (iso: string) => istClock(iso, lang);
export const day = (iso: string) => istDay(iso, lang);
export const visibility = (metres: number) => formatVisibility(metres, lang);
export const city = (name: string) => cityName(name, lang);
/** "Agra and Kanpur" */
export const listed = (names: string[]) =>
  names.length > 1 ? `${names.slice(0, -1).join(", ")} ${t("and", "और")} ${names[names.length - 1]}` : (names[0] ?? "");
