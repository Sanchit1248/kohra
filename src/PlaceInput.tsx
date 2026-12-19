import { useEffect, useId, useState } from "react";
import type { Place } from "../shared/types";
import { searchPlaces } from "./api";

interface Props {
  label: string;
  value: Place | null;
  onChange(place: Place | null): void;
  optional?: boolean;
}

export function PlaceInput({ label, value, onChange, optional }: Props) {
  const id = useId();
  const [text, setText] = useState(value?.name ?? "");
  const [results, setResults] = useState<(Place & { region: string })[]>([]);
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

  const choose = (place: Place) => {
    onChange({ name: place.name, lat: place.lat, lon: place.lon });
    setText(place.name);
    setOpen(false);
  };
  const showList = open && results.length > 0;

  return (
    <div className="field">
      <label htmlFor={id}>
        {label}
        {optional && <span className="optional"> (optional)</span>}
      </label>
      <input
        id={id}
        role="combobox"
        aria-expanded={showList}
        aria-controls={`${id}-list`}
        aria-activedescendant={showList ? `${id}-${active}` : undefined}
        aria-autocomplete="list"
        autoComplete="off"
        placeholder="Type a town or city"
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
              {place.name} <span>{place.region}</span>
            </li>
          ))}
        </ul>
      )}
      {open && status === "empty" && <p className="hint">No town by that name in India. Check the spelling.</p>}
      {open && status === "failed" && <p className="hint">Place search isn't answering. Try again in a moment.</p>}
    </div>
  );
}
