"""Make day/snow_start.json, the snow model's beginning: it learns the sun view's rules (frontend/src/sun/hints.ts) from the
weather of past winters, because nobody has answered yet.

    python3 -m tools.snow_start --weather http://127.0.0.1:8789 --keep /tmp/snow-weather

Needs our own weather copy (live/deploy/weather.sh); its files go back to about 2023. The answers are kept in the
folder, so a second run asks for nothing. Run it again when day/snowmodel.py reads the weather differently.
"""
import argparse
import json
import random
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from day.snowmodel import LAYOUT, NAMES, POINTS, _on_slope, _sun, inputs, predict, train
from day.snowweather import VARIABLES, read_weather

TARGET = Path(__file__).resolve().parent.parent / "day/snow_start.json"
# name, latitude, longitude, height; one winter each
PLACES = (
    ("Kitzsteinhorn", 47.2407, 12.7288, 1845, 2024), ("Hochkar", 47.7171, 14.9184, 1583, 2025),
    ("Stuhleck", 47.5924, 15.7708, 1284, 2024), ("Zermatt", 45.9606, 7.7235, 2716, 2025),
    ("Val Thorens", 45.2638, 6.5755, 2473, 2024), ("Grandvalira", 42.5485, 1.6609, 2146, 2025),
    ("Åre", 63.4125, 13.0335, 853, 2024), ("Trysil", 61.2974, 12.1027, 756, 2025),
    ("Levi", 67.7854, 24.8564, 363, 2024), ("Bansko", 41.7924, 23.4560, 1754, 2025),
    ("Livigno", 46.5044, 10.1210, 2301, 2024), ("Kronplatz", 46.7405, 11.9517, 1599, 2025),
    ("Cairngorm", 57.1286, -3.6560, 783, 2024), ("Feldberg", 47.8567, 8.0197, 1189, 2025),
    ("Špindler", 50.7119, 15.6110, 982, 2024), ("Pohorje", 46.5144, 15.5474, 822, 2025),
    ("Poiana", 45.5794, 25.5551, 1373, 2024), ("Les Houches", 45.8840, 6.7499, 1432, 2025),
    ("Arlberg", 47.1830, 10.1884, 1962, 2024), ("Saalbach", 47.4137, 12.7114, 1443, 2025),
    ("Davos", 46.8068, 9.8480, 1626, 2024), ("Baqueira", 42.6972, 0.9684, 2052, 2025),
)
MONTHS = (("12-01", "12-31"), ("01-01", "01-31"), ("02-01", "02-28"), ("03-01", "03-31"), ("04-01", "04-20"))
A_DAY = 3  # moments taken from each day, each on another slope
MOST = 9000  # moments it learns from
# What the rules look at. The other inputs start at zero, "not known yet": fog on the day before is one of them.
KNOWN = ("frost", "warm", "thaw", "refrozen", "sun", "sunwarm", "fresh", "older", "rain")


def rules(weather, at, lat, lon, aspect, slope):
    """The point that the rules give the snow: those of the sun view, and rain, frost after a thaw and deep wet snow."""
    now = int((at - weather.start) // 3600)
    hours, x = weather.hours, dict(zip(NAMES, inputs(weather, at, lat, lon, aspect, slope)))
    t, lean = hours["temperature_2m"][now], slope / 100
    sunny, since = 0, 0  # hours of sun today, and of shade since then
    for back in reversed(range(12)):
        sun = _sun(at - back * 3600 - 1800, lat, lon)
        if sun[0] <= 0:
            continue
        if _on_slope(hours["direct_normal_irradiance"][now - back] or 0, 0, sun, aspect, lean) > 120:
            sunny, since = sunny + 1, 0
        else:
            since += 1
    fresh = x["fresh"] * 10
    if t > 0 and sum((hours["rain"][i] or 0) + (hours["showers"][i] or 0) for i in range(now - 3, now + 1)) >= 1:
        return 4
    if t >= 3:
        return 4 if sunny >= 2 else 3
    if t >= -2 and 135 <= aspect <= 270 and sunny >= 2:
        return 3
    if t > -1 and fresh >= 10:
        return 3
    if x["refrozen"] > 0.5 or (t <= 0 and sunny >= 1 and since >= 1 and x["warm"] + x["thaw"] > 0):
        return 0
    if fresh >= 5 or x["older"] >= 0.5:
        return 2
    return 1 if t <= -6 or sunny == 0 else 2


def ask(url, keep, place, year, first, last):
    """One month of one place, from the folder when it is there."""
    name, lat, lon, elev, _ = place
    year += first < "12"
    kept = keep / f"{name}-{year}-{first}.json"
    if not kept.exists():
        with urllib.request.urlopen(f"{url}/v1/forecast?latitude={lat}&longitude={lon}&elevation={elev}&hourly={','.join(VARIABLES)}"
                                    f"&start_date={year}-{first}&end_date={year}-{last}&timezone=GMT", timeout=300) as r:
            data = json.loads(r.read())
        read_weather(data)
        kept.write_text(json.dumps(data), encoding="utf-8")
    return lat, lon, read_weather(json.loads(kept.read_text(encoding="utf-8")))


def moments(weathers, seed=1):
    """(inputs, the rules' point, 1, None, day) at hours of the ski day, on slopes of every direction."""
    rng, out = random.Random(seed), []
    for n, (lat, lon, weather) in enumerate(weathers):
        for day in range(3, len(weather.hours["rain"]) // 24):
            for hour in rng.sample(range(8, 17), A_DAY):
                at = weather.start + (day * 24 + hour) * 3600 - lon * 240 + 1
                aspect, slope = rng.uniform(0, 360), rng.uniform(10, 60)
                x = inputs(weather, at, lat, lon, aspect, slope)
                if x:
                    out.append((x, rules(weather, at, lat, lon, aspect, slope), 1.0, None, f"{n}-{day}-{hour}"))
    return out


def learn(answers):
    """The start model, and how often it gives the rules' word or the one beside it, on moments it did not learn from."""
    rng = random.Random(2)
    known = [n in KNOWN for n in NAMES]
    answers = [([v if k else 0.0 for v, k in zip(x, known)], *rest) for x, *rest in answers]
    rng.shuffle(answers)
    apart = len(answers) // 5
    blank = {"w": [0.0] * len(NAMES), "cuts": [-3.0, -1.0, 1.0, 3.0], "sd": [1.0] * len(NAMES), "shifts": {}}
    model = train(answers[apart:][:MOST], blank, prior_sd=1.5, cut_sd=5)
    off = [abs(predict(model, x) - point) for x, point, *_ in answers[:apart]]
    return model, sum(d == 0 for d in off) / apart, sum(d <= 1 for d in off) / apart


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--weather", default="http://127.0.0.1:8789")
    ap.add_argument("--keep", type=Path, required=True)
    a = ap.parse_args()
    a.keep.mkdir(parents=True, exist_ok=True)
    jobs = [(p, p[4], *m) for p in PLACES for m in MONTHS]
    with ThreadPoolExecutor(4) as pool:
        weathers = list(pool.map(lambda j: ask(a.weather.rstrip("/"), a.keep, *j), jobs))
    answers = moments(weathers)
    many = [sum(p == k for _, p, *_ in answers) for k in range(POINTS)]
    model, same, near = learn(answers)
    print(f"{len(answers)} moments, by point {many}; the same word {same:.0%}, at most one off {near:.0%}", file=sys.stderr)
    for name, w, sd in zip(NAMES, model["w"], model["sd"]):
        print(f"  {name:9}{w:+.2f}  {sd:.2f}", file=sys.stderr)
    TARGET.write_text(json.dumps({"layout": LAYOUT, **model}, indent=1) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
