import type { Level, RiskSummary } from "../shared/types";

/** One source for the words and colours of each risk level. Colours match the CSS variables. */
export const LEVELS: Record<Level, { label: string; color: string; km: keyof RiskSummary }> = {
  HIGH: { label: "Fog likely", color: "#b3202a", km: "highKm" },
  POSSIBLE: { label: "Fog possible", color: "#d98300", km: "possibleKm" },
  NOT_SURE: { label: "Not sure", color: "#6f7b83", km: "notSureKm" },
  NO_SIGNS: { label: "No fog signs", color: "#2b6ca3", km: "noSignsKm" },
};

export const LEVEL_ORDER: Level[] = ["HIGH", "POSSIBLE", "NOT_SURE", "NO_SIGNS"];
