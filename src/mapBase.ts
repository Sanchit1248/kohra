import { Map as MapLibre, NavigationControl, setWorkerUrl } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";

setWorkerUrl(workerUrl);

/** The plain grey map both pages draw on. Throws if the device can't show maps. */
export function createMap(container: HTMLElement): MapLibre {
  const map = new MapLibre({
    container,
    style: "https://tiles.openfreemap.org/styles/positron",
    center: [79, 27.7],
    zoom: 5.5,
    attributionControl: { compact: true },
    cooperativeGestures: true,
  });
  map.addControl(new NavigationControl({ showCompass: false }), "top-right");
  return map;
}
