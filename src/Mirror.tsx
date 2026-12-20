import { useEffect, useState, type RefObject } from "react";
import type { Level } from "../shared/types";
import { clock, t } from "./lang";
import { levelName } from "./levels";
import { Windscreen } from "./Windscreen";

interface Props {
  /** The big windscreen. The mirror appears once that has scrolled away. */
  glass: RefObject<HTMLDivElement | null>;
  visibilityM: number | null;
  at: string;
  level: Level;
}

/** Keeps the view in sight while you tap leaving times, the map or the list further down. */
export function Mirror({ glass, visibilityM, at, level }: Props) {
  const [shown, setShown] = useState(false);
  const [used, setUsed] = useState(false);

  useEffect(() => {
    const view = glass.current!;
    const result = view.closest(".result")!;
    let passed = false;
    let inside = false;
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.target === view) passed = !entry.isIntersecting && entry.boundingClientRect.bottom < 0;
        else inside = entry.isIntersecting;
      }
      setShown(passed && inside);
      if (passed && inside) setUsed(true);
    });
    observer.observe(view);
    observer.observe(result);
    return () => observer.disconnect();
  }, [glass]);

  const back = () => {
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    glass.current?.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "center" });
  };

  return (
    <button
      className="mirror"
      data-shown={shown}
      tabIndex={shown ? 0 : -1}
      aria-hidden={!shown}
      aria-label={`${clock(at)}, ${levelName(level)}${t(". Back to the windscreen", "। वापस शीशे पर जाएँ")}`}
      onClick={back}
    >
      <span className="mirror-glass">{used && <Windscreen visibilityM={visibilityM} at={at} label="" />}</span>
      <span className="mirror-text" data-level={level}>
        <span>{clock(at)}</span>
        <strong>{levelName(level)}</strong>
      </span>
    </button>
  );
}
