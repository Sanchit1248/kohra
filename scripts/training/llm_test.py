"""Asks whether a language model reads tonight's forecast better than the simple rule on the website.

    python scripts/training/llm_test.py qwen3.5:4b-8k 400

Needs pandas, scikit-learn and Ollama running on this computer. Nothing here runs on the website.
Everyone gets the same December 2026 mornings, the same evening-before numbers and the same number of warnings.
The model also sees 16 mornings from the two earlier winters as examples.
"""
import json
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

MODEL, MORNINGS = sys.argv[1], int(sys.argv[2])
INPUTS = {
    "uk_visibility_m": "UK model forecast visibility, m",
    "uk_humidity": "UK model humidity, %",
    "ecmwf_humidity": "European model humidity, %",
    "temperature_c": "temperature, C",
    "dew_gap_c": "temperature minus dew point, C",
    "night_wind_kmh": "overnight wind, km/h",
    "night_cloud_pct": "overnight cloud, %",
    "rain_48h_mm": "rain in last 48 h, mm",
    "pm25_12h_before": "PM2.5 the evening before",
    "nearby_fog_yesterday": "share of nearby stations foggy yesterday morning (0 to 1)",
}

rows = pd.read_csv(Path(__file__).parents[1] / "data" / "fog_rows.csv.gz", dtype={"station": str})
rows = rows[(rows.kind == "ground") & rows.time.str.endswith("T03:00Z")].copy()
rows["humidity"] = (rows.uk_humidity + rows.ecmwf_humidity) / 2
rows["rule"] = (rows.uk_visibility_m <= 1000) | (rows.humidity >= 90)
seen, test = rows[rows.winter != "2026-27"], rows[rows.winter == "2026-27"]
test = test.sample(min(MORNINGS, len(test)), random_state=0)


def describe(row) -> str:
    return "; ".join(f"{label}: {'missing' if pd.isna(row[c]) else round(float(row[c]), 1)}" for c, label in INPUTS.items())


examples = pd.concat([seen[seen.fog == fog].sample(8, random_state=1) for fog in (1, 0)]).sample(frac=1, random_state=1)
INSTRUCTIONS = (
    "You forecast morning fog (visibility of 1 km or less at 8:30 am) for places on the north Indian plains in winter, from data known the evening before. "
    "Give the chance of fog from 0 to 100. Use the whole range and precise numbers. About 1 morning in 6 has fog.\nPast mornings:\n"
    + "\n".join(f"{describe(row)} -> {'FOG' if row.fog else 'no fog'}" for _, row in examples.iterrows())
)


def ask(row) -> float:
    body = {
        "model": MODEL,
        "stream": False,
        "think": False,
        "options": {"temperature": 0, "seed": 0, "num_ctx": 4096, "num_predict": 30},
        "format": {"type": "object", "properties": {"chance": {"type": "integer", "minimum": 0, "maximum": 100}}, "required": ["chance"]},
        "messages": [{"role": "system", "content": INSTRUCTIONS}, {"role": "user", "content": describe(row)}],
    }
    request = urllib.request.Request("http://localhost:11434/api/chat", json.dumps(body).encode(), {"Content-Type": "application/json"})
    with urllib.request.urlopen(request, timeout=90) as response:
        return float(json.loads(json.load(response)["message"]["content"])["chance"])


with ThreadPoolExecutor(2) as pool:
    test["llm"] = list(pool.map(ask, [row for _, row in test.iterrows()]))
columns = [*INPUTS, "humidity"]
trained = make_pipeline(SimpleImputer(strategy="median"), StandardScaler(), LogisticRegression(C=0.3, max_iter=800)).fit(seen[columns], seen.fog)
test["trained"] = trained.predict_proba(test[columns])[:, 1]

warnings = int(test.rule.sum())
ties = np.random.RandomState(0).rand(len(test)) * 1e-9
print(f"{MODEL}: {len(test)} mornings, {test.fog.sum()} with fog, {warnings} warnings each")
for name in ("rule", "trained", "llm"):
    score = test[name].astype(float)
    warned = test.rule if name == "rule" else (score + ties).rank(ascending=False) <= warnings
    print(
        f"  {name:8} right {test.fog[warned].mean():.0%}  fog warned about {test.fog[warned].sum() / test.fog.sum():.0%}"
        f"  ranking {roc_auc_score(test.fog, score):.2f}"
    )
