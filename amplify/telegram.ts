import { secret } from "@aws-amplify/backend";

type BackendSecret = ReturnType<typeof secret>;

const botName = process.env.TELEGRAM_BOT_NAME;

/** Alerts stay off, and nothing needs a secret, until TELEGRAM_BOT_NAME is set in Amplify. */
export const telegramEnvironment: Record<string, string | BackendSecret> = botName
  ? {
      TELEGRAM_BOT_NAME: botName,
      TELEGRAM_BOT_TOKEN: secret("TELEGRAM_BOT_TOKEN"),
      TELEGRAM_WEBHOOK_SECRET: secret("TELEGRAM_WEBHOOK_SECRET"),
    }
  : {};
