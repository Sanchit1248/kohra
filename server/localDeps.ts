import { searchPlaces } from "../shared/places";
import { askBedrock } from "./describeTrip";
import type { ApiDeps } from "./http";
import { cachedForecast } from "./forecastCache";
import { routeWithOsrm } from "./providers";
import { currentReadings } from "./readings";
import { memoryStore } from "./store";

export function localDeps(): ApiDeps {
  const store = memoryStore();
  const model = process.env.BEDROCK_MODEL_ID;
  const now = () => new Date().toISOString();
  return {
    providers: { route: routeWithOsrm, forecast: cachedForecast(), readings: () => currentReadings(store, now()) },
    store,
    telegram: null,
    describer: model ? { ask: askBedrock(model), findPlaces: searchPlaces } : null,
    now,
  };
}
