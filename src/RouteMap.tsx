import { useEffect, useMemo, useRef, useState } from "react";
import { LngLatBounds, Marker, type GeoJSONSource, type Map as MapLibre } from "maplibre-gl";
import type { FeatureCollection } from "geojson";
import { cumulativeKm, pointAtKm, sliceByKm } from "../shared/geo";
import type { LonLat, Stretch } from "../shared/types";
import { t } from "./lang";
import { LEVELS } from "./levels";
import { createMap } from "./mapBase";

interface Props {
  geometry: LonLat[];
  stretches: Stretch[];
  /** Where the car is, from 0 (start) to 1 (destination). */
  share: number;
  onPick(stretch: Stretch): void;
}

function toFeatures(geometry: LonLat[], stretches: Stretch[]): FeatureCollection {
  const line = cumulativeKm(geometry);
  // Thinning the line shortens it slightly, so scale stretch distances to match.
  const scale = line[line.length - 1]! / (stretches[stretches.length - 1]?.toKm || 1);
  return {
    type: "FeatureCollection",
    features: stretches.map((s) => ({
      type: "Feature",
      properties: { index: s.index, level: s.level, color: LEVELS[s.level].color },
      geometry: { type: "LineString", coordinates: sliceByKm(geometry, line, s.fromKm * scale, s.toKm * scale) },
    })),
  };
}

export function RouteMap({ geometry, stretches, share, onPick }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibre | null>(null);
  const latest = useRef(stretches);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  latest.current = stretches;
  const pick = useRef(onPick);
  pick.current = onPick;
  const car = useRef<Marker | null>(null);
  const line = useMemo(() => cumulativeKm(geometry), [geometry]);
  const here = pointAtKm(geometry, line, share * line[line.length - 1]!);
  const spot = useRef(here);
  spot.current = here;

  useEffect(() => {
    let instance: MapLibre;
    try {
      instance = createMap(box.current!);
    } catch {
      setFailed(true);
      return;
    }
    map.current = instance;
    instance.on("load", () => {
      instance.addSource("route", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      const layout = { "line-cap": "butt", "line-join": "round" } as const;
      instance.addLayer({ id: "edge", type: "line", source: "route", layout, paint: { "line-color": "#fff", "line-width": 11 } });
      instance.addLayer({
        id: "known",
        type: "line",
        source: "route",
        layout,
        filter: ["!=", ["get", "level"], "NOT_SURE"],
        paint: { "line-color": ["get", "color"], "line-width": 7 },
      });
      instance.addLayer({
        id: "unsure",
        type: "line",
        source: "route",
        layout,
        filter: ["==", ["get", "level"], "NOT_SURE"],
        paint: { "line-color": ["get", "color"], "line-width": 5, "line-dasharray": [1.4, 1] },
      });
      instance.on("click", "edge", (event) => {
        const stretch = latest.current[Number(event.features?.[0]?.properties.index)];
        if (stretch) pick.current(stretch);
      });
      instance.on("mouseenter", "edge", () => {
        instance.getCanvas().style.cursor = "pointer";
      });
      instance.on("mouseleave", "edge", () => {
        instance.getCanvas().style.cursor = "";
      });
      setReady(true);
    });
    return () => {
      map.current = null;
      setReady(false);
      instance.remove();
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    (map.current?.getSource("route") as GeoJSONSource | undefined)?.setData(toFeatures(geometry, stretches));
  }, [ready, geometry, stretches]);

  useEffect(() => {
    const instance = map.current;
    if (!ready || !instance || geometry.length < 2) return;
    const bounds = geometry.reduce((b, p) => b.extend(p), new LngLatBounds(geometry[0], geometry[0]));
    instance.fitBounds(bounds, { padding: 48, animate: false });
    const ends = [geometry[0]!, geometry[geometry.length - 1]!].map((p) => {
      const dot = document.createElement("div");
      dot.className = "map-end";
      return new Marker({ element: dot }).setLngLat(p).addTo(instance);
    });
    const marker = document.createElement("div");
    marker.className = "map-car";
    car.current = new Marker({ element: marker, anchor: "bottom" }).setLngLat(spot.current).addTo(instance);
    return () => {
      ends.forEach((m) => m.remove());
      car.current?.remove();
      car.current = null;
    };
  }, [ready, geometry]);

  useEffect(() => {
    car.current?.setLngLat([here[0], here[1]]);
  }, [here[0], here[1]]);

  return (
    <div className="map">
      {failed ? (
        <p className="map-failed">{t("The map can't be drawn on this device. The list below has the same information.", "इस डिवाइस पर नक्शा नहीं बन पाया। नीचे की सूची में यही जानकारी है।")}</p>
      ) : (
        <div ref={box} className="map-canvas" role="region" aria-label={t("Route map coloured by fog risk", "रास्ते का नक्शा, कोहरे के खतरे के रंगों में")} />
      )}
    </div>
  );
}
