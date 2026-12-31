"""The snow model's beginning: the sun view's rules, and that the shipped file gives them."""
import json
import re
from pathlib import Path

import pytest

from day.snowmodel import LAYOUT, NAMES, inputs, predict
from tests.test_day_snowmodel import LAT, LON, NOON, weather
from tools.snow_start import KNOWN, PLACES, TARGET, learn, moments, rules

SUN = {"direct_normal_irradiance": 800, "diffuse_radiation": 60}
START = json.loads(TARGET.read_text(encoding="utf-8"))
# the weather, the direction of the slope, the rules' point
DAYS = {
    "warm and sunny": (weather(temperature_2m=[-1] * 6 + [5] * 5, **SUN), 180, 4),
    "raining": (weather(temperature_2m=[2] * 8, rain=[2] * 6), 90, 4),
    "wet new snow": (weather(temperature_2m=[1] * 20, snowfall=[2.5] * 12), 0, 3),
    "powder in the cold": (weather(temperature_2m=-8, snowfall=[1] * 12), 0, 2),
    "cold and cloudy": (weather(temperature_2m=-9), 0, 1),
    "frost after a warm day": (weather(temperature_2m=[7] * 10 + [-5] * 14), 0, 0),
}


@pytest.mark.parametrize("day", DAYS)
def test_the_rules_and_the_shipped_start_agree(day):
    w, aspect, point = DAYS[day]
    assert rules(w, NOON, LAT, LON, aspect, 30) == point
    assert predict({**START, "shifts": {}}, inputs(w, NOON, LAT, LON, aspect, 30)) == point


def test_the_shipped_start():
    assert START["layout"] == LAYOUT and len(START["w"]) == len(START["sd"]) == len(NAMES)
    assert START["cuts"] == sorted(START["cuts"]) and START["shifts"] == {}
    assert [n for n, w in zip(NAMES, START["w"]) if w == 0] == [n for n in NAMES if n not in KNOWN]


def test_learning_from_made_up_months():
    months = [(LAT, LON, w) for w, _, _ in DAYS.values()] * 6
    model, same, near = learn(moments(months))
    assert near > 0.8 and same > 0.5 and model["w"][NAMES.index("fog")] == 0


def test_no_place_of_a_person():
    assert all(re.fullmatch(r"\D+", name) for name, *_ in PLACES) and Path(TARGET).stat().st_size < 4000
