# Kohra: know where the fog is before you drive into it

**Live site:** https://main.d2nq7p2x43ubev.amplifyapp.com
**Code:** https://github.com/Sanchit1248/kohra

## The problem

It's 9 pm in Delhi. A family plans to drive to Lucknow at 5 am. Should they leave at 5, or wait?

A weather app tells them about fog in a city. It doesn't tell them about the road between two cities, at the hour they'll reach each part of it. In 2022, India had 34,262 road accidents in fog or mist, up from 28,934 the year before (Ministry of Road Transport and Highways).

## What we built

Enter any road trip in north India. Kohra works out when you'd reach each 20 km stretch, checks the fog risk there at that time, and compares leaving up to six hours later.

- **See the difference.** One windscreen shows the same road at two leaving times, drawn from the visibility each one is based on.
- **Know where to stop.** It finds the last mapped fuel pump before the fog, on your side of the road.
- **Drive it first.** Press one button and watch the whole road go by, with the reason for each warning.
- **Try another road.** It checks up to three other roads for the same trip and hour, and says when a road only looks better because we know less about it.
- **Watch the night.** Fog now plays back the last 24 hours of fog, town by town.
- **Use it in Hindi.** The whole site works in Hindi, and place search understands Hindi names and common misspellings.

Our fog sensors are 24 airports and 72 government weather offices that already publish how far people can see. Fixed rules combine those readings with the forecast, so every warning comes with its reason. We never call a road safe, and when we don't have enough data we say "not sure".

**Does it work?** We ran the same rules on last winter's data. At six airports, the evening-before check warned about 97% of dense-fog hours. At eight weather offices it warned about 95% of dense-fog reports, against 82% using the forecasts alone. The price is false alarms: more than a third of those weather office warnings were wrong. This is one winter, we chose the rules using that same winter, and we haven't been able to measure fog on the highways themselves.

## Where AWS fits

- **AWS Amplify** hosts the site and deploys the whole backend from our GitHub repo.
- **Amazon API Gateway and AWS Lambda** plan each trip.
- **Amazon Location Service** provides the road routes.
- **Amazon EventBridge** starts a second Lambda every 30 minutes to collect new visibility readings.
- **Amazon DynamoDB** stores the readings and deletes old ones automatically.

None of us had used AWS before this weekend.

## AI tools used

Claude Code (Claude Opus 5.5), for research, code, tests and design. We also tested two small Qwen models on our own computer to see if they could predict fog better than our rules. We kept the rules, because they can explain every warning. The demo video was recorded from the live site by a script Claude wrote, and its narration is Kokoro, an open-source computer voice.

## What's next

Telegram alerts, so your phone tells you if the risk changes overnight. The button and the bot are live, but we haven't yet confirmed an alert arriving on a real phone. After that: bus operators and truck fleets.

## Data

Open-Meteo (UK Met Office and European ECMWF models), Aviation Weather Center, Iowa Environmental Mesonet, Indian weather office reports through Ogimet, OpenStreetMap and OpenFreeMap.
