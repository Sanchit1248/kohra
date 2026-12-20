"""Builds scripts/data/fog_rows.csv.gz: what people could see, next to what was known the evening before.

    python scripts/training/build_dataset.py

Needs pandas. Downloads are kept in scripts/training/raw, so a second run only fetches what is missing.
Everything in a row except the visibility we are trying to predict was known by about 9 pm the day before.
"""
import concurrent.futures as cf
import csv
import gzip
import io
import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).parent
RAW = HERE / "raw"
OUT = HERE.parent / "data" / "fog_rows.csv.gz"
DAY = pd.Timedelta("1D")

# No forecast archive reaches back further than December 2024.
PERIODS = {"2024-25": ("2024-12-01", "2025-02-15"), "2025-26": ("2025-12-01", "2026-02-15"), "2026-27": ("2026-12-01", "2026-12-18")}
MODELS = {
    "ukmo_seamless": {"visibility": "uk_visibility_m", "relative_humidity_2m": "uk_humidity"},
    "ecmwf_ifs025": {
        "relative_humidity_2m": "ecmwf_humidity",
        "temperature_2m": "temperature_c",
        "dew_point_2m": "dew_point_c",
        "wind_speed_10m": "wind_kmh",
        "cloud_cover": "cloud_pct",
        "precipitation": "rain_mm",
    },
}


def fetch(url, tries=6):
    for attempt in range(tries):
        try:
            request = urllib.request.Request(url, headers={"Accept-Encoding": "gzip"})
            with urllib.request.urlopen(request, timeout=90) as reply:
                body = reply.read()
                return gzip.decompress(body) if reply.headers.get("Content-Encoding") == "gzip" else body
        except urllib.error.HTTPError as error:
            if error.code == 404:
                return None
            time.sleep(61 if error.code == 429 else 4)
        except OSError:
            time.sleep(4)
    raise RuntimeError(f"No answer from {url[:90]}")


# ---------- What people could see


def ground_file(station, year):
    """NOAA GHCNh, one station and year. Winter rows only."""
    path = RAW / f"ground_{station}_{year}.csv.gz"
    if path.exists():
        return
    body = fetch(f"https://www.ncei.noaa.gov/oa/global-historical-climatology-network/hourly/access/by-year/{year}/psv/GHCNh_INM000{station}_{year}.psv")
    keep = ["DATE", "visibility", "visibility_Report_Type"]
    with gzip.open(path, "wt", encoding="utf8", newline="") as file:
        rows = csv.writer(file)
        rows.writerow(keep)
        for row in csv.DictReader(io.StringIO(body.decode("utf8", "replace")), delimiter="|") if body else []:
            if row["DATE"][5:7] in ("12", "01", "02") and row.get("visibility"):
                rows.writerow([row[k] for k in keep])


def airport_file(label, start, end, airports):
    """Airport readings, Iowa Environmental Mesonet."""
    path = RAW / f"airports_{label}.csv"
    if path.exists():
        return
    # The service stops before the end date, so ask for one more day.
    (y1, m1, d1), (y2, m2, d2) = start.split("-"), str((pd.Timestamp(end) + DAY).date()).split("-")
    query = [("station", a) for a in airports] + [("data", "vsby"), ("year1", y1), ("month1", m1), ("day1", d1), ("year2", y2), ("month2", m2), ("day2", d2), ("tz", "Etc/UTC"), ("format", "onlycomma"), ("missing", "M"), ("report_type", "3"), ("report_type", "4")]
    path.write_bytes(fetch("https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?" + urllib.parse.urlencode(query)))


def december_2026_file():
    """8:30 am ground reports that NOAA hasn't filed yet. Ogimet is run by volunteers: one small request a day, with pauses."""
    path = RAW / "ogimet_dec2026_03utc.csv"
    if path.exists():
        return
    days = []
    for day in range(1, 19):
        at = f"202612{day:02d}0300"
        days.append(fetch(f"https://www.ogimet.com/cgi-bin/getsynop?block=42&begin={at}&end={at}").decode("latin1"))
        time.sleep(1.5)
    path.write_text("\n".join(days), encoding="latin1")


def synop_km(code):
    """WMO table 4377, as the lower edge of the range in km."""
    special = {90: 0.049, 91: 0.05, 92: 0.2, 93: 0.5, 94: 1, 95: 2, 96: 4, 97: 10, 98: 20, 99: 50}
    if code in special:
        return special[code]
    return code / 10 if code <= 50 else code - 50 if code <= 80 else 35 + 5 * (code - 81)


def ground_reports(stations):
    parts = []
    for path in RAW.glob("ground_*.csv.gz"):
        part = pd.read_csv(path, dtype={"visibility_Report_Type": str})
        part["station"] = path.name.split("_")[1]
        parts.append(part[part.visibility_Report_Type == "FM12"])
    noaa = pd.concat([p for p in parts if len(p)], ignore_index=True)
    noaa = pd.DataFrame({"station": noaa.station, "time": pd.to_datetime(noaa.DATE, utc=True), "km": pd.to_numeric(noaa.visibility, errors="coerce")})
    found = []
    for line in (RAW / "ogimet_dec2026_03utc.csv").read_text(encoding="latin1").splitlines():
        match = re.match(r"(\d{5}),(\d{4}),(\d\d),(\d\d),03,00,AAXX \d{5} \1 [0-4/]\d.(\d\d) ", line)
        if match:
            found.append((match[1], f"{match[2]}-{match[3]}-{match[4]}T03:00Z", synop_km(int(match[5]))))
    recent = pd.DataFrame(found, columns=["station", "time", "km"])
    recent["time"] = pd.to_datetime(recent.time)
    both = pd.concat([noaa, recent], ignore_index=True).dropna().drop_duplicates(["station", "time"])
    both = both[both.station.isin(stations)]
    # The value is the lower edge of a range, so "1 km" means 1 to 2 km: not fog.
    return both.assign(kind="ground", fog=both.km < 1, dense=both.km < 0.2)


def airport_reports(stations):
    parts = [pd.read_csv(p, na_values="M", low_memory=False) for p in RAW.glob("airports_*.csv")]
    air = pd.concat(parts, ignore_index=True)
    air = air[air.station.isin(stations)].dropna(subset=["vsby"])
    air["time"] = pd.to_datetime(air.valid, utc=True).dt.floor("h")
    air["km"] = air.vsby * 1.60934
    # Lowest reading in each hour, and a rounded "1 km" counts as fog, as in shared/fogRules.ts.
    lowest = air.groupby(["station", "time"], as_index=False).km.min()
    return lowest.assign(kind="airport", fog=lowest.km <= 1.011, dense=lowest.km <= 0.211)


# ---------- What was known the evening before


def forecast_file(name, label, cells, host, variables, model=None):
    """Open-Meteo, six places at a time. `_previous_day1` is the forecast as it stood a day earlier."""
    path = RAW / f"{name}_{label}.json"
    saved = json.loads(path.read_text()) if path.exists() else {}
    missing = [c for c in cells.itertuples() if c.Index not in saved]
    start, end = PERIODS[label]

    def load(group):
        query = {"latitude": ",".join(f"{c.lat:.2f}" for c in group), "longitude": ",".join(f"{c.lon:.2f}" for c in group), "start_date": start, "end_date": end, "timezone": "UTC", "hourly": ",".join(variables)}
        if model:
            query["models"] = model
        body = json.loads(fetch(f"https://{host}?" + urllib.parse.urlencode(query, safe=",")))
        return {c.Index: place["hourly"] for c, place in zip(group, body if isinstance(body, list) else [body])}

    with cf.ThreadPoolExecutor(4) as pool:
        for part in pool.map(load, [missing[i : i + 6] for i in range(0, len(missing), 6)]):
            saved.update(part)
    if missing:
        path.write_text(json.dumps(saved))


def read_forecasts(name, rename):
    frames = []
    for path in RAW.glob(f"{name}_*.json"):
        for cell, hourly in json.loads(path.read_text()).items():
            frames.append(pd.DataFrame(hourly).assign(cell=cell))
    table = pd.concat(frames, ignore_index=True)
    table["time"] = pd.to_datetime(table.time, utc=True)
    table.columns = [c.replace("_previous_day1", "") for c in table.columns]
    return table.rename(columns=rename).drop_duplicates(["cell", "time"]).set_index(["cell", "time"])[list(rename.values())].sort_index()


def evening_before():
    table = read_forecasts("ukmo_seamless", MODELS["ukmo_seamless"])
    table = table.join(read_forecasts("ecmwf_ifs025", MODELS["ecmwf_ifs025"]), how="outer").sort_index()
    table = table.join(read_forecasts("pm25", {"pm2_5": "pm25"}))
    by_place = table.groupby(level=0)
    table["dew_gap_c"] = table.temperature_c - table.dew_point_c
    table["night_wind_kmh"] = by_place.wind_kmh.transform(lambda s: s.rolling(9, min_periods=4).mean())
    table["night_cloud_pct"] = by_place.cloud_pct.transform(lambda s: s.rolling(9, min_periods=4).mean())
    table["rain_48h_mm"] = by_place.rain_mm.transform(lambda s: s.rolling(48, min_periods=24).sum())
    # Pollution is measured, not forecast here, so use the value 12 hours earlier. For 8:30 am that is 8:30 pm.
    table["pm25_12h_before"] = by_place.pm25.shift(12)
    return table.drop(columns=["dew_point_c", "wind_kmh", "cloud_pct", "rain_mm", "pm25"])


def fog_nearby_yesterday(rows, stations):
    """Same hour the day before, at the nearest other station within 150 km."""
    fog = rows.pivot_table(index="time", columns="station", values="fog", aggfunc="max").astype(float)
    rows["nearby_fog_yesterday"] = np.nan
    rows["nearby_km"] = np.nan
    for station, mine in rows.groupby("station"):
        here = stations.loc[station]
        other = stations.loc[fog.columns]
        km = 111.2 * np.hypot(other.lat - here.lat, (other.lon - here.lon) * np.cos(np.radians(here.lat)))
        km = km[(km > 3) & (km <= 150)].sort_values()
        if km.empty:
            continue
        seen = fog[km.index].reindex(mine.time - DAY).to_numpy()
        have = ~np.isnan(seen)
        first = have.argmax(axis=1)
        any_seen = have.any(axis=1)
        rows.loc[mine.index, "nearby_fog_yesterday"] = np.where(any_seen, seen[np.arange(len(seen)), first], np.nan)
        rows.loc[mine.index, "nearby_km"] = np.where(any_seen, km.to_numpy()[first], np.nan)


def main():
    RAW.mkdir(exist_ok=True)
    stations = pd.read_csv(HERE / "stations.csv", dtype={"station": str, "cell": str}).set_index("station")
    ground = stations.index[stations.kind == "ground"]
    airports = stations.index[stations.kind == "airport"]
    with cf.ThreadPoolExecutor(6) as pool:
        list(pool.map(lambda job: ground_file(*job), [(s, y) for s in ground for y in (2024, 2025, 2026)]))
    december_2026_file()
    cells = stations.loc[stations.cell.unique()]
    for label, (start, end) in PERIODS.items():
        airport_file(label, start, end, airports)
        for model, variables in MODELS.items():
            forecast_file(model, label, cells, "previous-runs-api.open-meteo.com/v1/forecast", [f"{v}_previous_day1" for v in variables], model)
        forecast_file("pm25", label, cells, "air-quality-api.open-meteo.com/v1/air-quality", ["pm2_5"])

    rows = pd.concat([ground_reports(ground), airport_reports(airports)], ignore_index=True)
    rows = rows[rows.time.dt.month.isin([12, 1, 2])].reset_index(drop=True)
    fog_nearby_yesterday(rows, stations)
    rows["cell"] = rows.station.map(stations.cell)
    rows = rows.join(evening_before(), on=["cell", "time"]).dropna(subset=["uk_visibility_m", "uk_humidity", "ecmwf_humidity"])
    start_year = rows.time.dt.year.where(rows.time.dt.month == 12, rows.time.dt.year - 1)
    rows.insert(0, "winter", start_year.astype(str) + "-" + (start_year + 1).astype(str).str[2:])
    rows["visibility_m"] = (rows.km * 1000).round().astype(int)
    rows["time"] = rows.time.dt.strftime("%Y-%m-%dT%H:%MZ")
    rows[["fog", "dense"]] = rows[["fog", "dense"]].astype(int)
    columns = ["winter", "kind", "station", "time", "visibility_m", "fog", "dense", "uk_visibility_m", "uk_humidity", "ecmwf_humidity", "temperature_c", "dew_gap_c", "night_wind_kmh", "night_cloud_pct", "rain_48h_mm", "pm25_12h_before", "nearby_fog_yesterday", "nearby_km"]
    rows = rows[columns].round(1).sort_values(["kind", "station", "time"])
    with gzip.GzipFile(OUT, "wb", mtime=0) as file:
        file.write(rows.to_csv(index=False, lineterminator="\n").encode())
    print(rows.groupby(["kind", "winter"]).agg(rows=("fog", "size"), stations=("station", "nunique"), fog=("fog", "sum"), dense=("dense", "sum")))
    print(f"{OUT.name}: {OUT.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
