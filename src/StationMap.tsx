import { useEffect, useRef, useState } from "react";
import { LngLatBounds, type GeoJSONSource, type Map as MapLibre } from "maplibre-gl";
import type { FeatureCollection } from "geojson";
import { t } from "./lang";
import { createMap } from "./mapBase";

export interface Dot {
  id: string;
  lat: number;
  lon: number;
  color: string;
  /** Foggier dots are larger and drawn on top. */
  weight: number;
}

interface Props {
  dots: Dot[];
  selected: string | null;
  onPick(id: string): void;
}

const toFeatures = (dots: Dot[], selected: string | null): FeatureCollection => ({
  type: "FeatureCollection",
  features: dots.map(({ id, lat, lon, color, weight }) => ({
    type: "Feature",
    properties: { id, color, weight, selected: id === selected },
    geometry: { type: "Point", coordinates: [lon, lat] },
  })),
});

export function StationMap({ dots, selected, onPick }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibre | null>(null);
  const pick = useRef(onPick);
  pick.current = onPick;
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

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
      instance.addSource("dots", { type: "geojson", data: toFeatures([], null) });
      instance.addLayer({
        id: "dots",
        type: "circle",
        source: "dots",
        layout: { "circle-sort-key": ["get", "weight"] },
        paint: {
          "circle-color": ["get", "color"],
          "circle-radius": ["+", 6, ["*", 2, ["get", "weight"]], ["case", ["get", "selected"], 4, 0]],
          "circle-stroke-color": ["case", ["get", "selected"], "#20272c", "#fbfbf8"],
          "circle-stroke-width": ["case", ["get", "selected"], 4, 2],
        },
      });
      // A finger is wider than a dot, so take the nearest one around the tap.
      instance.on("click", ({ point }) => {
        const around = instance.queryRenderedFeatures([[point.x - 14, point.y - 14], [point.x + 14, point.y + 14]], { layers: ["dots"] });
        const away = (f: (typeof around)[number]) => {
          const at = instance.project((f.geometry as GeoJSON.Point).coordinates as [number, number]);
          return Math.hypot(at.x - point.x, at.y - point.y);
        };
        const nearest = around.sort((a, b) => away(a) - away(b))[0];
        if (nearest) pick.current(String(nearest.properties.id));
      });
      instance.on("mouseenter", "dots", () => {
        instance.getCanvas().style.cursor = "pointer";
      });
      instance.on("mouseleave", "dots", () => {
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
    if (ready) (map.current?.getSource("dots") as GeoJSONSource | undefined)?.setData(toFeatures(dots, selected));
  }, [ready, dots, selected]);

  const hasDots = dots.length > 0;
  useEffect(() => {
    if (!ready || !hasDots) return;
    const bounds = dots.reduce((b, d) => b.extend([d.lon, d.lat]), new LngLatBounds());
    map.current?.fitBounds(bounds, { padding: 28, animate: false });
    // Only frame the map once; after that the person is in charge of it.
  }, [ready, hasDots]);

  return (
    <div className="map">
      {failed ? (
        <p className="map-failed">{t("The map can't be drawn on this device. The list has the same information.", "इस डिवाइस पर नक्शा नहीं बन पाया। सूची में यही जानकारी है।")}</p>
      ) : (
        <div ref={box} className="map-canvas" role="region" aria-label={t("Map of how far people can see in each town", "हर शहर में कितनी दूर तक दिख रहा है, इसका नक्शा")} />
      )}
    </div>
  );
}
