"""The snow model: what it reads from the weather, and what it learns from answers."""
import math
import random
import time
from types import SimpleNamespace

import pytest

from day.snowmodel import NAMES, POINTS, _shift, chances, inputs, learned, loss, predict, train

NOON = 1768561200  # 2026-01-16 11:00 UTC, close to noon at 13 degrees east
LAT, LON = 47.2, 13.0
START = {"w": [0.0] * len(NAMES), "cuts": [-3.0, -1.0, 1.0, 3.0], "sd": [1.0] * len(NAMES), "shifts": {}}


def weather(elev=1800, **hours):
    """Five calm, cold, cloudy days that end 5 hours after NOON; a list replaces the hours before NOON, the last one last."""
    calm = {"temperature_2m": -5, "relative_humidity_2m": 80, "visibility": 20000, "cloud_cover_low": 100, "cloud_cover_mid": 0,
            "snowfall": 0, "rain": 0, "showers": 0, "wind_speed_10m": 5, "direct_normal_irradiance": 0, "diffuse_radiation": 0}
    out = {k: [v] * 125 for k, v in calm.items()}
    for name, values in hours.items():
        values = values if isinstance(values, list) else [values] * 120
        out[name][120 - len(values) + 1:121] = values
    return SimpleNamespace(elev=elev, start=NOON - 120 * 3600, hours=out)


def see(w, at=NOON, aspect=None, slope=None):
    return dict(zip(NAMES, inputs(w, at, LAT, LON, aspect, slope)))


def test_a_calm_cold_day():
    x = see(weather())
    assert (x["frost"], x["warm"], x["thaw"], x["refrozen"], x["night"]) == (0.5, 0, 0, 0, 0.5)
    assert (x["clear"], x["sun"], x["fresh"], x["rain"], x["fog"], x["high"], x["steep"]) == (0,) * 7
    assert abs(x["hour"]) < 0.1


def test_frost_after_a_thaw_or_rain_and_snow_on_top():
    thaw = [6] * 10 + [-6] * 12
    assert see(weather(temperature_2m=thaw))["refrozen"] == 1
    assert see(weather(rain=[4] * 3 + [0] * 12))["refrozen"] == 1
    assert see(weather(temperature_2m=thaw, snowfall=[1] * 10))["refrozen"] == 0
    assert see(weather(temperature_2m=[-6] * 10 + [6] * 5))["refrozen"] == 0


def test_the_sun_reaches_a_south_slope_and_a_low_sun_misses_a_steep_north_one():
    w = weather(direct_normal_irradiance=800, diffuse_radiation=60)
    south, flat, north = (see(w, aspect=a, slope=50)["sun"] for a in (180, None, 0))
    assert south > 1.1 > flat > 0.5 > north > 0
    assert see(w, at=NOON - 12 * 3600 + 1)["sun"] == 0  # at night
    assert see(w, at=NOON - 3 * 3600, aspect=90, slope=50)["sun"] > see(w, at=NOON - 3 * 3600, aspect=270, slope=50)["sun"]


def test_fog_counts_on_the_day_before_only():
    assert see(weather(visibility=[200] * 24 + [20000] * 12))["fog"] == 2
    assert see(weather(visibility=[200] * 6))["fog"] == 0
    assert see(weather(visibility=[None] * 60, relative_humidity_2m=99))["fog"] == 2  # an older file without visibility
    assert see(weather(visibility=[None] * 60))["fog"] == 0


def test_the_weather_has_to_reach_the_moment():
    w = weather()
    assert inputs(w, NOON + 10 * 3600, LAT, LON) is None
    assert inputs(w, NOON - 60 * 3600, LAT, LON) is None
    w.hours["temperature_2m"][100] = None
    assert inputs(w, NOON, LAT, LON) is None
    assert see(weather(wind_speed_10m=[None] * 5, snowfall=[None] * 5))["wind"] == 0


def test_chances():
    x = [0.0] * len(NAMES)
    assert math.isclose(sum(chances(START, x)), 1) and predict(START, x) == 2
    soft = {**START, "shifts": {"R": [2.0, 3]}}
    assert predict(soft, x, "R") == 3 and predict(soft, x, "other") == 2 and predict(soft, x) == 2
    assert all(0 <= p <= 1 for p in chances({**START, "cuts": [-900.0, -1.0, 1.0, 900.0]}, x))


def people(n, truth, resorts=("A",), per_day=1, seed=1, answer=None):
    """Answers of skiers who live in the world of the model `truth`."""
    rng, out = random.Random(seed), []
    for i in range(n):
        resort, day = resorts[i % len(resorts)], f"d{i // len(resorts) // per_day}"
        x = [rng.choice((0.0, 1.0)) for _ in NAMES]
        point = rng.choices(range(POINTS), chances(truth, x, resort))[0] if answer is None else answer
        out.append((x, point, 1.0, resort, day))
    return out


def test_no_answers_give_the_start_back():
    got = train([], START)
    assert got["w"] == START["w"] and got["cuts"] == START["cuts"] and got["shifts"] == {}
    assert got["sd"][0] == 0.5


def test_it_finds_what_fog_does():
    fog = NAMES.index("fog")
    truth = {**START, "w": [-2.0 if i == fog else 0.0 for i in range(len(NAMES))]}
    answers = people(600, truth, resorts=tuple("ABCDEFGH"))
    began = time.monotonic()
    got = train(answers, START)
    assert time.monotonic() - began < 20
    assert -2.4 < got["w"][fog] < -1.4
    assert dict(learned(got))["fog"] == -1 and dict(learned(got))["wind"] == 0
    fresh = people(300, truth, seed=2)
    assert loss(got, fresh) < loss(START, fresh)
    assert dict(learned(train(answers[:8], START)))["fog"] == 0  # too few to be sure


@pytest.mark.parametrize("point", [0, 2, 4])
def test_everybody_says_the_same(point):
    got = train(people(200, START, answer=point), START)
    assert all(math.isfinite(v) and abs(v) < 6 for v in got["w"] + got["cuts"])
    assert got["cuts"] == sorted(got["cuts"])
    assert predict(got, [0.5] * len(NAMES), "A") == point


def test_a_resort_counts_by_half_after_ten_days():
    """A resort whose snow is one step of the hidden number softer than the common model says."""
    x = [0.0] * len(NAMES)
    softer = chances({**START, "shifts": {"soft": [1.0, 1]}}, x, "soft")
    day = [(x, k, p) for k, p in enumerate(softer)]
    one, ten, many = (_shift(START, [day] * n) for n in (1, 10, 1000))
    assert 0.05 < one < 0.12 and 0.45 < ten < 0.55 and 0.98 < many < 1
    assert _shift(START, [day * 50]) == pytest.approx(one)  # days count, not answers


def test_each_resort_gets_its_own_shift():
    truth = {**START, "shifts": {"soft": [2.0, 1]}}
    got = train(people(400, truth, resorts=("A", "B", "C", "soft")), START)["shifts"]
    assert [n for _, n in got.values()] == [100] * 4
    assert got["soft"][0] - got["A"][0] > 1.2


def test_a_hundred_answers_of_one_day_weigh_ten():
    x = [1.0] + [0.0] * (len(NAMES) - 1)
    crowd = train([(x, 4, 1.0, None, "d")] * 100, START)
    days = train([(x, 4, 1.0, None, f"d{i}") for i in range(10)], START)
    assert crowd["w"] == pytest.approx(days["w"], abs=0.002)
