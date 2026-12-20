/**
 * Tells Telegram where to send messages. Run once after deploying:
 *   node --env-file=.env scripts/setTelegramWebhook.mjs https://YOUR-API-URL
 * .env needs TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET, and is never committed.
 */
const [apiUrl] = process.argv.slice(2);
const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_WEBHOOK_SECRET: secret } = process.env;
if (!apiUrl?.startsWith("https://") || !token || !secret) {
  console.error("Need an https API URL, plus TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET in .env");
  process.exit(1);
}
const response = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ url: `${apiUrl.replace(/\/$/, "")}/telegram/webhook`, secret_token: secret, allowed_updates: ["message"] }),
});
const answer = await response.json();
console.log(answer.description);
// Telegram says why it refused, but a refusal must still fail the command.
if (!answer.ok) process.exitCode = 1;
