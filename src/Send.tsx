import type { TripPlan, TripRequest } from "../shared/types";
import { t } from "./lang";
import { googleMapsLink, shareText, tripUrl } from "./tripLink";

/** Hands the plan on: to the people travelling, or to the app they'll navigate with. */
export function Send({ trip, plan, later }: { trip: TripRequest; plan: TripPlan; later: number }) {
  const { departAt } = plan.options[later] ?? plan.options[0]!;
  const link = tripUrl({ ...trip, departAt });
  return (
    <section className="send" aria-labelledby="send-title">
      <h3 id="send-title">{t("Send this plan", "यह जानकारी भेजें")}</h3>
      <div className="send-actions">
        <a className="secondary" href={`https://wa.me/?text=${encodeURIComponent(shareText(trip, plan, later, link))}`} target="_blank" rel="noreferrer">
          {t("Send on WhatsApp", "WhatsApp पर भेजें")}
        </a>
        <a className="secondary" href={googleMapsLink(trip)} target="_blank" rel="noreferrer">
          {t("Open in Google Maps", "Google Maps में खोलें")}
        </a>
      </div>
      <p className="fine">
        {t(
          "Google Maps may choose a different road, so check it against the map here before you leave.",
          "Google Maps दूसरी सड़क चुन सकता है, इसलिए निकलने से पहले यहाँ के नक्शे से मिला लें।",
        )}
      </p>
    </section>
  );
}
