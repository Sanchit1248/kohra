import type { Lang } from "./lang";

const HOUR_MS = 3_600_000;

const clock = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

const DAY = { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric" } as const;
const day = {
  en: new Intl.DateTimeFormat("en-IN", { ...DAY, month: "short" }),
  hi: new Intl.DateTimeFormat("hi-IN-u-nu-latn", { ...DAY, month: "long" }),
};

/** "4:30 am" or "सुबह 4:30 बजे", always in India time. */
export function istClock(iso: string, lang: Lang = "en"): string {
  const text = clock.format(new Date(iso)).replace(":00", "").replace(/\u202f/g, " ").toLowerCase();
  if (lang === "en") return text;
  const hour = Number(istStamp(iso).slice(-5, -3));
  // "कल रात 2 बजे" could mean the next night, so the hours before dawn get their own word.
  const part = hour >= 1 && hour < 4 ? "तड़के" : hour < 1 || hour >= 20 ? "रात" : hour < 12 ? "सुबह" : hour < 16 ? "दोपहर" : "शाम";
  return `${part} ${text.split(" ")[0]} बजे`;
}

export function istDay(iso: string, lang: Lang = "en"): string {
  return day[lang].format(new Date(iso));
}

/** "Sunday 2026-12-20 05:00" in India time. */
export function istStamp(iso: string): string {
  const date = new Date(iso);
  const weekday = date.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", weekday: "long" });
  return `${weekday} ${new Date(date.getTime() + 5.5 * HOUR_MS).toISOString().slice(0, 16).replace("T", " ")}`;
}

export function addMs(iso: string, ms: number): string {
  return new Date(Date.parse(iso) + ms).toISOString();
}

export function addHours(iso: string, hours: number): string {
  return addMs(iso, hours * HOUR_MS);
}

export function hoursBetween(fromIso: string, toIso: string): number {
  return (Date.parse(toIso) - Date.parse(fromIso)) / HOUR_MS;
}
