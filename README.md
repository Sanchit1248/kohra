# Kohra

Enter a road trip in north India and see where you're likely to hit fog, and when to leave instead.

**Live site: https://main.d2nq7p2x43ubev.amplifyapp.com**

It's 9 pm in Delhi. A family plans to drive to Lucknow at 5 am. Kohra checks the road stretch by stretch, at the time they'd reach each one, and compares the next six hours.

## How it works

1. Gets the road route and splits it into stretches of about 20 km.
2. Works out when you'd reach each stretch.
3. Checks the fog forecast, humidity, and visibility readings from 24 airports and 72 government weather offices. Airports are our fog sensors; this is not about flights.
4. Applies fixed rules ([shared/fogRules.ts](shared/fogRules.ts)) to say **fog likely**, **fog possible**, **not sure** or **no fog signs**, always with the reason.
5. Every 30 minutes, rechecks the trips people are watching and sends a Telegram message if the risk changes. Alerts stay off until a Telegram bot is connected (see below).

It also shows the **last fuel pump before the fog**, on your side of the road, and a **Fog now** map that plays back the last 24 hours of fog, town by town. The windscreen puts two leaving times side by side, so you can see the difference.

If the forecast doesn't load, the site says so and suggests nothing, instead of guessing. Any trip can be shared as a link.

It never says a road is safe. Fog can form without any of these signs.

## Accuracy

Scored on 7,740 hours from last winter at six airports, 726 of them with dense fog (about 200 m or less). Run `npm run score` to repeat it.

| When we check | Dense fog we warned about | Called "likely" | "Likely" warnings that were right |
|---|---|---|---|
| The evening before | 93% | 56% | 90% |
| 5 hours before | 96% | 83% | 86% |
| 2 hours before | 99% | 97% | 82% |

Away from the big airports we use weather offices. At eight of them last winter (3,309 reports, 372 with dense fog), the evening check warned about 87% of dense fog, up from 51% with the forecast alone. Of all warnings, 67% were right, down from 74%. Run `npm run score:offices` to repeat it.

This is one winter, measured at airports and weather offices, not on highways. We chose the rules using the same winter, so new results may be worse.

## AWS

| Service | Job |
|---|---|
| Amplify | Hosts the website and deploys everything from this repo |
| API Gateway + Lambda (`api`) | Plans trips, saves watched trips, receives Telegram messages |
| Amazon Location | Road routes, with OSRM as a fallback |
| EventBridge + Lambda (`collector`) | Every 30 minutes: saves new visibility readings, rechecks trips |
| DynamoDB | Visibility readings and watched trips, deleted automatically |

## Run it on your computer

Needs Node 22 or newer. No AWS account or keys are needed.

```
npm install --ignore-scripts
npm run dev
npm test
```

## Put it on AWS

1. Push this repo to GitHub.
2. In the AWS console, switch to **Mumbai (ap-south-1)** and open the [Amplify Gen 2 deploy page](https://console.aws.amazon.com/amplify/create/repo-branch). Connect the repo and keep the default settings. `amplify.yml` does the rest.
3. Open the live link and plan a trip.

### Telegram alerts

1. Create a bot with [@BotFather](https://t.me/BotFather).
2. In Amplify, under **Hosting > Secrets**, add `TELEGRAM_BOT_TOKEN` and `TELEGRAM_WEBHOOK_SECRET`.
3. Under **Hosting > Environment variables**, add `TELEGRAM_BOT_NAME` (without the @), then redeploy.
4. Copy `.env.example` to `.env`, fill it in, and run `node --env-file=.env scripts/setTelegramWebhook.mjs https://YOUR-API-URL`.

## AI tools used

Claude Code (Claude Opus 5.5) for research, code, tests and design.

## Data

[Open-Meteo](https://open-meteo.com/) (UK Met Office model, CC BY 4.0), [Aviation Weather Center](https://aviationweather.gov/), [Iowa Environmental Mesonet](https://mesonet.agron.iastate.edu/), Indian weather office reports through [Ogimet](https://www.ogimet.com/), [OpenStreetMap](https://www.openstreetmap.org/copyright), [OpenFreeMap](https://openfreemap.org/).
