import type { ApiDeps } from "./http";
import { cachedForecast } from "./forecastCache";
import { routeWithOsrm } from "./providers";
import { currentReadings } from "./readings";
import { memoryStore } from "./store";

export function localDeps(): ApiDeps {
  const store = memoryStore();
  const now = () => new Date().toISOString();
  return {
    providers: { route: routeWithOsrm, forecast: cachedForecast(), readings: () => currentReadings(store, now()) },
    store,
    telegram: null,
    now,
  };
}
