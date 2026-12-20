import { useState } from "react";
import type { TripRequest } from "../shared/types";
import { tripHash } from "./tripLink";

/** Opens the phone's share sheet, or copies the link on a computer. */
export function ShareButton({ trip }: { trip: TripRequest }) {
  const [status, setStatus] = useState<"" | "copied" | "failed">("");
  const url = `${location.origin}${location.pathname}${tripHash(trip)}`;

  const share = async () => {
    setStatus("");
    if ("share" in navigator && matchMedia("(pointer: coarse)").matches) {
      try {
        await navigator.share({ title: `Fog check: ${trip.origin.name} to ${trip.destination.name}`, url });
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
        Share this trip
      </button>
      {status === "copied" && <p role="status">Link copied.</p>}
      {status === "failed" && (
        <p role="status">
          We couldn't copy it. Copy the address of <a href={url}>this link</a> instead.
        </p>
      )}
    </>
  );
}
