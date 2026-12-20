# Kohra

Enter a road trip in north India and see where you're likely to hit fog, and when to leave instead.

**Live site: https://main.d2nq7p2x43ubev.amplifyapp.com**

It's 9 pm in Delhi. A family plans to drive to Lucknow at 5 am. Kohra checks the road stretch by stretch, at the time they'd reach each one, and compares the next six hours.

## How it works

1. Gets the road route and splits it into stretches of about 20 km.
2. Works out when you'd reach each stretch.
3. Checks the UK fog forecast, the humidity in the UK and European forecasts, and visibility readings from 24 airports and 72 government weather offices. Airports are our fog sensors; this is not about flights.
4. Applies fixed rules ([shared/fogRules.ts](shared/fogRules.ts)) to say **fog likely**, **fog possible**, **not sure** or **no fog signs**, always with the reason.
5. Every 30 minutes, rechecks the trips people are watching and sends a Telegram message if the risk changes. Alerts stay off until a Telegram bot is connected (see below).

It also shows the **last fuel pump before the fog**, on your side of the road, and a **Fog now** map that plays back the last 24 hours of fog, town by town. The windscreen puts two leaving times side by side, so you can see the difference.

If the forecast doesn't load, the site says so and suggests nothing, instead of guessing. Any trip can be shared as a link.

You can also type the trip in your own words, in English, Hindi or a mix: "kal subah 5 baje Dilli se Lucknow". Claude, on Amazon Bedrock, looks the places up with our town search and fills in the form for you to check ([server/describeTrip.ts](server/describeTrip.ts)). It can only pick places the search found, our code works out the date, nothing it writes is shown, and it has no part in the fog ratings.

It never says a road is safe. Fog can form without any of these signs.

You can also:

- **Compare other roads** for the same trip and hour. It says when a road only looks better because we know less about it, and it treats gaps under 15 km as a tie, since a stretch is about 20 km.
- **Send the plan** on WhatsApp or as a link. The link opens the same trip with a new fog check, and the trip stays in the part of the address after `#`, which isn't sent to our server.
- **Open the trip in Google Maps**, through the same towns.

## Accuracy

Scored on 7,740 hours from last winter at six airports, 726 of them with dense fog (about 200 m or less). Run `npm run score` to repeat it.

| When we check | Dense fog we warned about | Called "likely" | "Likely" warnings that were right |
|---|---|---|---|
| The evening before | 97% | 78% | 84% |
| 5 hours before | 99% | 91% | 81% |
| 2 hours before | 99% | 97% | 82% |

Away from the big airports we use weather offices. At eight of them last winter (3,309 reports, 372 with dense fog), the evening check warned about 95% of dense fog, against 82% with the forecasts alone. Of all warnings, 63% were right, against 67%. Run `npm run score:offices` to repeat it.

We measured this at airports and weather offices, not on highways. We chose the rules using the same winter, so new results may be worse.

### Where nobody reports

Many offices are silent overnight, so part of the road has only the forecast. We scored the evening check on the forecasts alone at weather offices more than 50 km from any airport, at 8:30 am, when they all report. "Before" is our first humidity rule: the UK forecast at 95%. "Now" is the average of the UK and European forecasts, at 90%.

| Period | Dense-fog mornings | Warned about, before | Warned about, now | Warnings that were right, before | Now |
|---|---|---|---|---|---|
| Dec 2024 to Feb 2025 | 79 of 1,181 | 41% | 75% | 57% | 49% |
| Dec 2025 to Feb 2026 | 208 of 2,517 | 37% | 79% | 55% | 55% |
| 1 to 18 Dec 2026 | 34 of 992 | 38% | 50% | 43% | 39% |

We chose the rule using the first two winters. December 2026 is the only period it hadn't seen, and it is a small sample. Half its dense fog still came without a warning.

### Training data

`scripts/data/fog_rows.csv.gz` has 47,582 hours from 110 places: whether there was fog, next to what was known the evening before. `scripts/training/build_dataset.py` rebuilds it and `scripts/training/train.py` tests models on it (Python, with pandas and scikit-learn).

We train models to check the rules, not to replace them. On the two full winters, tested on places and a winter it hadn't seen, no model clearly beat the simple rule at the same number of warnings. On 1 to 18 December 2026 the best one was right 53% of the time, against 45% for the rule, but that is a small sample. So the website keeps fixed rules, and every warning can show its reason.

### Would a language model do better?

We gave two small ones, running on our own computer, a random 400 of those December 2026 mornings, with what was known the evening before. Everyone had to give 42 warnings. 66 of the mornings had fog. This is a different, smaller set from the table above.

| | Warnings that were right | Foggy mornings warned about |
|---|---|---|
| Our rule | 40% | 26% |
| Trained model | 52% | 33% |
| Qwen 3.5 (4B) | 45% | 29% |
| Qwen 2.5 (3B) | 31% | 20% |

With 42 warnings each, gaps this small can be luck, and we didn't test Claude. Neither gave us a reason to swap a rule we can explain for a model we can't, so a language model only helps fill in the form. `scripts/training/llm_test.py` repeats this.

## AWS

| Service | Job |
|---|---|
| Amplify | Hosts the website and deploys everything from this repo |
| API Gateway + Lambda (`api`) | Plans trips, saves watched trips, receives Telegram messages |
| Amazon Location | Road routes, with OSRM as a fallback |
| Amazon Bedrock | Claude fills in the form from a sentence (off until you switch it on) |
| EventBridge + Lambda (`collector`) | Every 30 minutes: saves new visibility readings, rechecks trips |
| DynamoDB | Visibility readings, watched trips and the daily count of sentences read, deleted automatically |

## Run it on your computer

Needs Node 22 or newer. No AWS account or keys are needed.

```
npm ci --ignore-scripts
npm run dev
npm test
```

Use `npm ci`, not `npm install`. Some npm versions drop lines from `package-lock.json` on install, and committing that breaks the Amplify build.

## Put it on AWS

1. Push this repo to GitHub.
2. In the AWS console, switch to **Mumbai (ap-south-1)** and open the [Amplify Gen 2 deploy page](https://console.aws.amazon.com/amplify/create/repo-branch). Connect the repo and keep the default settings. `amplify.yml` does the rest.
3. Open the live link and plan a trip.

### Telegram alerts

1. Create a bot with [@BotFather](https://t.me/BotFather). It gives you the bot's token.
2. In Amplify, under **Hosting > Secrets**, add `TELEGRAM_BOT_TOKEN` and `TELEGRAM_WEBHOOK_SECRET`. The secret is any long random text you make up, using only letters, numbers, `_` and `-`. Telegram refuses anything else, so base64 won't do.
3. Under **Hosting > Environment variables**, add `TELEGRAM_BOT_NAME` (without the @), then redeploy.
4. Copy `.env.example` to `.env`, fill in the same token and secret, and run `node --env-file=.env scripts/setTelegramWebhook.mjs https://YOUR-API-URL`. The API address is `apiUrl` in `amplify_outputs.json`, which Amplify offers under **Deployed backend resources**. The script should print "Webhook was set".
5. Plan a trip on the site, tap **Alert me if this changes**, and press Start in Telegram. The bot should answer within a few seconds.

[tests/telegram.test.ts](tests/telegram.test.ts) runs both Lambda functions and the setup script against a stand-in that follows Telegram's rules, so most mistakes show up before a real bot is involved.

### Trips in your own words

The box stays hidden until you do this.

1. In the AWS console, in **Mumbai (ap-south-1)**, open **Amazon Bedrock**, find **Claude Opus 5.5** in the model catalog, open it in the playground and send one message. This accepts Anthropic's terms for your account and needs a payment method.
2. In Amplify, under **Hosting > Environment variables**, add `BEDROCK_MODEL_ID` with the value `global.anthropic.claude-opus-5-5`, then redeploy.

"global" lets AWS run the model in another country. For a cheaper model that stays in India, use `in.anthropic.claude-haiku-5-5` in both steps. The model must be Claude 4.7 or later.

The site reads at most 200 sentences a day, to keep the bill small. The limit is `DESCRIPTIONS_PER_DAY` in [server/http.ts](server/http.ts).

## AI tools used

- Claude Code (Claude Opus 5.5) for research, code, tests and design.
- Claude on Amazon Bedrock, in the app, to fill in the form from a sentence, once it is switched on.
- Qwen 3.5 and Qwen 2.5, run with Ollama on our own computer, only for testing.

## Data

| Source | What we use |
|---|---|
| [Open-Meteo](https://open-meteo.com/) (CC BY 4.0) | Forecasts from the UK Met Office and ECMWF, live and as they stood a day earlier, PM2.5 from CAMS, and town search from GeoNames |
| [Aviation Weather Center](https://aviationweather.gov/) | Live airport readings |
| [Ogimet](https://www.ogimet.com/) | Indian weather office reports, live and past |
| [NOAA GHCNh](https://www.ncei.noaa.gov/products/global-historical-climatology-network-hourly) | Past visibility at Indian weather offices |
| [Iowa Environmental Mesonet](https://mesonet.agron.iastate.edu/) | Past airport readings |
| [OpenStreetMap](https://www.openstreetmap.org/copyright), [OpenFreeMap](https://openfreemap.org/) | Roads, fuel pumps and the map |
