import type { Place, PlanResponse } from "../shared/types";
import { clock, t } from "./lang";
import { LEVEL_ORDER, levelName, LEVELS } from "./levels";
import { compareRoads, formatDuration, roadName } from "./compareRoads";

export interface Road {
  via: Place[];
  plan: PlanResponse;
}

interface Props {
  /** Every road checked so far, starting with the one that was asked for. */
  roads: Road[];
  showing: PlanResponse;
  /** Which leaving time is picked, in hours after the first. */
  later: number;
  status: "ready" | "checking" | "done" | "failed";
  onCompare(): void;
  onShow(road: Road): void;
}

/** The same trip by other roads, at the leaving time that's picked above. */
export function Roads({ roads, showing, later, status, onCompare, onShow }: Props) {
  const time = clock(showing.options[later]!.departAt).replaceAll(" ", "\u00a0");
  const rows = roads.map(({ via, plan }) => ({ name: roadName(via), durationMin: plan.durationMin, summary: plan.options[later]!.summary }));
  // No winner until every road is in.
  const result = status === "done" && roads.length > 1 ? compareRoads(rows, time) : null;

  return (
    <section className="roads" aria-labelledby="roads-title">
      <h3 id="roads-title">{t("Try another road", "दूसरी सड़क देखें")}</h3>
      <div role="status">
        {status === "ready" && (
          <p>
            {t(
              "Fog can be patchy, so another road may have fewer warnings at the same hour.",
              "कोहरा हर जगह एक जैसा नहीं होता, इसलिए उसी समय दूसरी सड़क पर चेतावनियाँ कम हो सकती हैं।",
            )}
          </p>
        )}
        {status === "checking" && <p>{t("Checking other roads…", "दूसरी सड़कें जाँच रहे हैं…")}</p>}
        {status === "failed" && <p className="error">{t("We couldn't check other roads just now.", "दूसरी सड़कें अभी नहीं जाँच पाए।")}</p>}
        {status === "done" && (
          <p>{result ? result.text : t("We didn't find another road that's different enough to compare.", "तुलना करने लायक कोई अलग सड़क नहीं मिली।")}</p>
        )}
      </div>
      {roads.length > 1 && (
        <ul className="road-options">
          {roads.map((road, i) => {
            const { name, durationMin, summary } = rows[i]!;
            return (
              <li key={name} data-showing={road.plan === showing || undefined}>
                <div className="road-option-head">
                  <strong>{name}</strong>
                  {result?.best.includes(i) && <span className="tag">{t("Fewest fog warnings", "सबसे कम चेतावनियाँ")}</span>}
                </div>
                <p>
                  {road.plan.distanceKm} {t("km, about", "किमी, करीब")} {formatDuration(durationMin)}
                </p>
                <span className="road-bar" aria-hidden="true">
                  {LEVEL_ORDER.map((level) => (
                    <i key={level} data-level={level} style={{ width: `${(100 * summary[LEVELS[level].km]) / road.plan.distanceKm}%` }} />
                  ))}
                </span>
                <p className="road-counts">
                  {LEVEL_ORDER.filter((level) => summary[LEVELS[level].km] > 0)
                    .map((level) => `${levelName(level)} ${summary[LEVELS[level].km]} ${t("km", "किमी")}`)
                    .join(", ")}
                </p>
                {road.plan === showing ? (
                  <span className="showing">{t("Showing this road", "यही सड़क दिख रही है")}</span>
                ) : (
                  <button className="secondary" onClick={() => onShow(road)}>
                    {t("Show this road", "यह सड़क दिखाएँ")}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {(status === "ready" || status === "failed") && (
        <button className="secondary" onClick={onCompare}>
          {status === "failed" ? t("Try again", "फिर कोशिश करें") : t("Compare other roads", "दूसरी सड़कों से तुलना करें")}
        </button>
      )}
    </section>
  );
}
