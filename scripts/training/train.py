"""Asks which inputs help, and whether a trained model beats the simple rule on the website.

    python scripts/training/train.py

Needs pandas and scikit-learn. Nothing here runs on the website: it keeps fixed rules, so every warning can show its reason.
Each test uses a winter AND stations the model never saw, at weather offices away from airports, 8:30 am IST.
"""
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.tree import DecisionTreeClassifier, export_text

rows = pd.read_csv(Path(__file__).parents[1] / "data" / "fog_rows.csv.gz", dtype={"station": str})
rows = rows[(rows.kind == "ground") & rows.time.str.endswith("T03:00Z")].copy()
rows["humidity"] = (rows.uk_humidity + rows.ecmwf_humidity) / 2
rows["old_rule"] = (rows.uk_visibility_m <= 1000) | (rows.uk_humidity >= 95)
rows["new_rule"] = (rows.uk_visibility_m <= 1000) | (rows.humidity >= 90)

stations = sorted(rows.station.unique())
rows["fold"] = rows.station.map(dict(zip(stations, np.random.RandomState(0).permutation(len(stations)) % 5)))

INPUTS = {"UK forecast only": ["uk_visibility_m", "uk_humidity"]}
INPUTS["+ European humidity"] = [*INPUTS["UK forecast only"], "ecmwf_humidity", "humidity"]
INPUTS["+ cold, dew gap, wind, cloud, rain"] = [*INPUTS["+ European humidity"], "temperature_c", "dew_gap_c", "night_wind_kmh", "night_cloud_pct", "rain_48h_mm"]
INPUTS["+ fog nearby yesterday"] = [*INPUTS["+ cold, dew gap, wind, cloud, rain"], "nearby_fog_yesterday", "nearby_km"]
INPUTS["+ PM2.5"] = [*INPUTS["+ fog nearby yesterday"], "pm25_12h_before"]
MODELS = {
    "logistic": lambda: make_pipeline(SimpleImputer(strategy="median"), StandardScaler(), LogisticRegression(C=0.3, max_iter=800)),
    "trees": lambda: HistGradientBoostingClassifier(max_depth=3, learning_rate=0.05, max_iter=120, min_samples_leaf=40, random_state=0),
}


def result(name, warned, test, chance=None):
    return {
        "warning from": name,
        "dense caught": (warned & (test.dense == 1)).sum() / test.dense.sum(),
        "fog caught": (warned & (test.fog == 1)).sum() / test.fog.sum(),
        "right": test.fog[warned].mean(),
        "warned": warned.mean(),
        "ranking (AUC)": np.nan if chance is None else roc_auc_score(test.fog, chance),
    }


winters = {w: g for w, g in rows.groupby("winter")}
for train_on, test_on in (("2025-26", "2024-25"), ("2024-25", "2025-26"), ("both", "2026-27")):
    seen = rows[rows.winter != "2026-27"] if train_on == "both" else winters[train_on]
    test = winters[test_on]
    table = [result("old rule", test.old_rule, test), result("new rule", test.new_rule, test)]
    for inputs, columns in INPUTS.items():
        for kind, build in MODELS.items():
            chance = pd.Series(0.0, test.index)
            for fold in range(5):
                here = test[test.fold == fold]
                learn = seen[seen.fold != fold]
                chance[here.index] = build().fit(learn[columns], learn.fog).predict_proba(here[columns])[:, 1]
            # Same number of warnings as the new rule, so the comparison is fair.
            warned = chance.rank(ascending=False, method="first") <= test.new_rule.sum()
            table.append(result(f"{inputs} ({kind})", warned, test, chance))
    print(f"\nTrained on {train_on}, tested on {test_on}: {len(test)} mornings, {test.fog.sum()} with fog, {test.dense.sum()} dense")
    print(pd.DataFrame(table).round(2).to_string(index=False))

both = rows[rows.winter != "2026-27"]
columns = INPUTS["+ cold, dew gap, wind, cloud, rain"]
tree = DecisionTreeClassifier(max_depth=3, min_samples_leaf=80).fit(both[columns].fillna(both[columns].median()), both.fog)
print("\nWhere a small decision tree puts its cut-offs, trained on both winters:")
print(export_text(tree, feature_names=columns, decimals=1))

print("How often fog formed when the forecast was already humid (85% or more), by PM2.5 at 8:30 pm the evening before:")
humid = rows[rows.humidity >= 85]
print(humid.groupby(["winter", pd.cut(humid.pm25_12h_before, [0, 80, 120, 1000])], observed=True).fog.agg(["size", "mean"]).round(2).to_string())
