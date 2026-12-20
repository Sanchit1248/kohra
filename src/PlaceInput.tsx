import { useEffect, useId, useState } from "react";
import { regionName } from "../shared/cities";
import { searchPlaces } from "../shared/places";
import type { FoundPlace, Place } from "../shared/types";
import { city, currentLang, t } from "./lang";

/** The place to plan with. A Hindi name is kept only when we know it and can't translate it later. */
export const toPlace = ({ name, hindi, lat, lon }: FoundPlace): Place => ({ name: city(name) === name ? t(name, hindi ?? name) : name, lat, lon });
export const shownName = (place: FoundPlace) => city(toPlace(place).name);
export const shownRegion = (place: FoundPlace) => regionName(place.region, currentLang());

interface Props {
  label: string;
  value: Place | null;
  onChange(place: Place | null): void;
  optional?: boolean;
}

export function PlaceInput({ label, value, onChange, optional }: Props) {
  const id = useId();
  const [text, setText] = useState(value ? city(value.name) : "");
  const [results, setResults] = useState<FoundPlace[]>([]);
  const [status, setStatus] = useState<"idle" | "empty" | "failed">("idle");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  useEffect(() => {
    const query = text.trim();
    setResults([]);
    setStatus("idle");
    if (!open || query.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      searchPlaces(query, controller.signal)
        .then((found) => {
          setResults(found);
          setActive(0);
          setStatus(found.length ? "idle" : "empty");
        })
        .catch(() => {
          if (!controller.signal.aborted) setStatus("failed");
        });
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [text, open]);

  const choose = (place: FoundPlace) => {
    onChange(toPlace(place));
    setText(shownName(place));
    setOpen(false);
  };
  const showList = open && results.length > 0;

  return (
    <div className="field">
      <label htmlFor={id}>
        {label}
        {optional && <span className="optional"> {t("(optional)", "(ज़रूरी नहीं)")}</span>}
      </label>
      <input
        id={id}
        role="combobox"
        aria-expanded={showList}
        aria-controls={`${id}-list`}
        aria-activedescendant={showList ? `${id}-${active}` : undefined}
        aria-autocomplete="list"
        autoComplete="off"
        placeholder={t("Type a town or city", "शहर का नाम लिखें")}
        value={text}
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
          onChange(null);
        }}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
          if (!showList) return;
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setActive((active + (e.key === "ArrowDown" ? 1 : results.length - 1)) % results.length);
          }
          if (e.key === "Enter") {
            e.preventDefault();
            choose(results[active]!);
          }
        }}
      />
      {showList && (
        <ul className="suggestions" role="listbox" id={`${id}-list`} aria-label={label}>
          {results.map((place, i) => (
            <li
              key={`${place.lat},${place.lon}`}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === active}
              // Mouse down fires before the input loses focus.
              onMouseDown={(e) => {
                e.preventDefault();
                choose(place);
              }}
            >
              {shownName(place)} <span>{shownRegion(place)}</span>
            </li>
          ))}
        </ul>
      )}
      {open && status === "empty" && <p className="hint">{t("No town by that name in India. Check the spelling.", "भारत में इस नाम का शहर नहीं मिला। वर्तनी जाँचें।")}</p>}
      {open && status === "failed" && <p className="hint">{t("Place search isn't answering. Try again in a moment.", "शहर की खोज अभी काम नहीं कर रही। थोड़ी देर में फिर कोशिश करें।")}</p>}
    </div>
  );
}
