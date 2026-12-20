import { useState } from "react";
import type { TripRequest } from "../shared/types";
import { city, t } from "./lang";
import { tripUrl } from "./tripLink";

/** Opens the phone's share sheet, or copies the link on a computer. */
export function ShareButton({ trip }: { trip: TripRequest }) {
  const [status, setStatus] = useState<"" | "copied" | "failed">("");
  const url = tripUrl(trip);
  const [from, to] = [city(trip.origin.name), city(trip.destination.name)];

  const share = async () => {
    setStatus("");
    if ("share" in navigator && matchMedia("(pointer: coarse)").matches) {
      try {
        await navigator.share({ title: t(`Fog check: ${from} to ${to}`, `कोहरे की जाँच: ${from} से ${to}`), url });
        return;
      } catch (problem) {
        if ((problem as Error).name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
  };

  return (
    <>
      <button className="secondary" onClick={share}>
        {t("Share this trip", "यह सफ़र भेजें")}
      </button>
      {status === "copied" && <p role="status">{t("Link copied.", "लिंक कॉपी हो गया।")}</p>}
      {status === "failed" && (
        <p role="status">
          {t(
            <>
              We couldn't copy it. Copy the address of <a href={url}>this link</a> instead.
            </>,
            <>
              लिंक कॉपी नहीं हुआ। <a href={url}>इस लिंक</a> का पता कॉपी कर लें।
            </>,
          )}
        </p>
      )}
    </>
  );
}
