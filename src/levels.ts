import type { Words } from "../shared/lang";
import type { Level, RiskSummary } from "../shared/types";
import { say } from "./lang";

/** One source for the words and colours of each risk level. Colours match the CSS variables. */
export const LEVELS: Record<Level, { label: Words; color: string; km: keyof RiskSummary }> = {
  HIGH: { label: { en: "Fog likely", hi: "कोहरे के पूरे आसार" }, color: "#b3202a", km: "highKm" },
  POSSIBLE: { label: { en: "Fog possible", hi: "कोहरा हो सकता है" }, color: "#d98300", km: "possibleKm" },
  NOT_SURE: { label: { en: "Not sure", hi: "पक्का नहीं" }, color: "#7f8b93", km: "notSureKm" },
  NO_SIGNS: { label: { en: "No fog signs", hi: "कोहरे के संकेत नहीं" }, color: "#2b6ca3", km: "noSignsKm" },
};

export const LEVEL_ORDER: Level[] = ["HIGH", "POSSIBLE", "NOT_SURE", "NO_SIGNS"];

export const levelName = (level: Level) => say(LEVELS[level].label);
