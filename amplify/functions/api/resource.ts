import { defineFunction } from "@aws-amplify/backend";
import { telegramEnvironment } from "../../telegram";

export const api = defineFunction({
  name: "api",
  timeoutSeconds: 29,
  memoryMB: 1024,
  runtime: 22,
  environment: telegramEnvironment,
});
