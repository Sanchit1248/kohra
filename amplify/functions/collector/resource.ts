import { defineFunction } from "@aws-amplify/backend";
import { telegramEnvironment } from "../../telegram";

export const collector = defineFunction({
  name: "collector",
  schedule: "every 30m",
  timeoutSeconds: 300,
  memoryMB: 512,
  runtime: 22,
  environment: telegramEnvironment,
});
