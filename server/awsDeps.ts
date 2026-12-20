import { searchPlaces } from "../shared/places";
import { amazonLocationRoute } from "./amazonLocation";
import { askBedrock } from "./describeTrip";
import { dynamoStore } from "./dynamo";
import { cachedForecast } from "./forecastCache";
import { telegramSender, type ApiDeps } from "./http";
import { currentReadings } from "./readings";

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

export function awsDeps(): ApiDeps {
  const store = dynamoStore(required("READINGS_TABLE"), required("TRIPS_TABLE"));
  const now = () => new Date().toISOString();
  const botName = process.env.TELEGRAM_BOT_NAME;
  const model = process.env.BEDROCK_MODEL_ID;
  return {
    providers: { route: amazonLocationRoute(), forecast: cachedForecast(), readings: () => currentReadings(store, now()) },
    store,
    telegram: botName
      ? { botName, webhookSecret: required("TELEGRAM_WEBHOOK_SECRET"), send: telegramSender(required("TELEGRAM_BOT_TOKEN")) }
      : null,
    describer: model ? { ask: askBedrock(model), findPlaces: searchPlaces } : null,
    now,
  };
}
