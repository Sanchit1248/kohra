import { Map as MapLibre, NavigationControl, setWorkerUrl } from "maplibre-gl";
import { t } from "./lang";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";

setWorkerUrl(workerUrl);

const HINDI = {
  "Map.Title": "नक्शा",
  "Marker.Title": "नक्शे पर निशान",
  "NavigationControl.ZoomIn": "पास से देखें",
  "NavigationControl.ZoomOut": "दूर से देखें",
  "AttributionControl.ToggleAttribution": "नक्शे की जानकारी किसकी है",
  "CooperativeGesturesHandler.WindowsHelpText": "नक्शा छोटा-बड़ा करने के लिए Ctrl दबाकर स्क्रोल करें",
  "CooperativeGesturesHandler.MacHelpText": "नक्शा छोटा-बड़ा करने के लिए ⌘ दबाकर स्क्रोल करें",
  "CooperativeGesturesHandler.MobileHelpText": "नक्शा खिसकाने के लिए दो उँगलियाँ इस्तेमाल करें",
};

/** The plain grey map both pages draw on. Throws if the device can't show maps. */
export function createMap(container: HTMLElement): MapLibre {
  const map = new MapLibre({
    container,
    style: "https://tiles.openfreemap.org/styles/positron",
    center: [79, 27.7],
    zoom: 5.5,
    attributionControl: { compact: true },
    cooperativeGestures: true,
    locale: t<Record<string, string>>({}, HINDI),
  });
  map.addControl(new NavigationControl({ showCompass: false }), "top-right");
  return map;
}
