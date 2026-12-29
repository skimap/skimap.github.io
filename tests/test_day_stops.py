"""The stops of a ski day (day/stops.py), on made-up recordings with made-up lifts and huts."""
import json
from pathlib import Path

import pytest

from day import stops
from day.gpx import plain_gpx
from day.stops import stops_of, timed_stops

M = 1 / 111195  # degrees of latitude in a metre
LIFT, TOP = (47.0, 12.0), (47.0 + 1000 * M, 12.0)
ROOT = Path(__file__).resolve().parents[1]


class Made(stops.Places):
    """A lift from 47, 12 straight north for 1 km, with a slope beside it."""
    huts, toilets = [], []

    def __init__(self, points):
        pass

    def stations(self, p):
        return [LIFT, TOP]

    def on_slope(self, p):
        return -30 * M <= p[0] - LIFT[0] <= 1030 * M


@pytest.fixture(autouse=True)
def made(monkeypatch):
    monkeypatch.setattr(stops, "Places", Made)
    monkeypatch.setattr(Made, "huts", [])
    monkeypatch.setattr(Made, "toilets", [])


def north(metres):
    return LIFT[0] + metres * M


def day(*steps):
    """A recording of a point every 5 s. steps: (metres north to be at, its height, seconds it takes), or (seconds,): stay."""
    at, ele, t, out = 0.0, 1000.0, 1_760_000_000.0, [(LIFT[0], LIFT[1], 1000.0, 1_760_000_000.0)]
    for step in steps:
        to, high, secs = step if len(step) == 3 else (at, ele, step[0])
        n = int(secs // 5)
        for k in range(1, n + 1):
            out.append((north(at + (to - at) * k / n), LIFT[1], ele + (high - ele) * k / n, t + 5 * k))
        at, ele, t = to, high, t + 5 * n
    return [out]


RIDE, DOWN = (1000, 1300, 400), (0, 1000, 200)
kinds = lambda segments: [(k, round(e - s, -1)) for k, _, s, e in timed_stops(segments)]


def test_a_wait_for_the_lift_and_for_others():
    got = kinds(day((180,), RIDE, (120,), (500, 1150, 100), (90,), (0, 1000, 100), (240,), RIDE, DOWN))
    assert [k for k, _ in got] == ["lift", "wait", "wait", "lift"]
    assert got[0][1] == pytest.approx(190, abs=20) and got[3][1] == pytest.approx(250, abs=30)


@pytest.mark.parametrize("away,seconds,kind", [
    (20, 1500, "hut"), (120, 1500, "hut"), (120, 720, "other"), (200, 1500, "other"),
    (20, 300, "hut"), (20, 180, "wait"), (70, 300, "wait"),
])
def test_a_hut_by_its_distance_and_the_length(monkeypatch, away, seconds, kind):
    monkeypatch.setattr(Made, "huts", [(north(500), LIFT[1] + away * M / .682, "Alm")])
    got = timed_stops(day(RIDE, (500, 1150, 100), (seconds,), (0, 1000, 100), RIDE))
    assert [(k, n) for k, n, *_ in got] == [(kind, "Alm" if kind == "hut" else "")]


def test_a_toilet_break_beside_the_lift(monkeypatch):
    stop = day(RIDE, (60, 1010, 180), (420,), RIDE)
    assert kinds(stop)[0][0] == "lift"
    monkeypatch.setattr(Made, "toilets", [(north(70), LIFT[1], "")])  # nearer than the lift
    assert kinds(stop)[0][0] == "toilet"
    monkeypatch.setattr(Made, "toilets", [(north(100), LIFT[1], "")])  # the lift is nearer or as near: the queue
    monkeypatch.setattr(Made, "huts", [(north(5), LIFT[1], "Bar")])
    assert kinds(day(RIDE, DOWN, (420,), RIDE))[0][0] == "lift"


@pytest.mark.parametrize("away,asleep,kind", [
    (65, False, "lift"),   # the hut is over there, the person stood here and rode
    (65, True, "hut"),     # the phone slept nearly all the time: it does not know where they were
    (30, False, "hut"),    # hut and lift side by side: long is a hut, whatever comes after
])
def test_a_long_queue_near_a_hut(monkeypatch, away, asleep, kind):
    monkeypatch.setattr(Made, "huts", [(north(-away), LIFT[1], "Bar")])
    (points,) = day(RIDE, DOWN, (1500,), RIDE, DOWN)
    if asleep:
        points = [p for p in points if not points[0][3] + 640 < p[3] < points[0][3] + 2060]
    assert [k for k, _ in kinds([points])] == [kind]


def test_a_lunch_is_often_one_hole_in_the_recording(monkeypatch):
    monkeypatch.setattr(Made, "huts", [(north(500), LIFT[1], "Alm")])
    (points,) = day(RIDE, (500, 1150, 100), (3000,), (0, 1000, 100), RIDE)
    inside = [p for p in points if not points[0][3] + 540 < p[3] < points[0][3] + 3450]
    assert stops_of(plain_gpx([inside])) == [{"kind": "hut", "s": pytest.approx(3000, abs=60), "name": "Alm"}]


def test_out_to_the_terrace_and_back_is_one_visit(monkeypatch):
    monkeypatch.setattr(Made, "huts", [(north(500), LIFT[1], "Alm")])
    got = stops_of(plain_gpx(day(RIDE, (500, 1150, 100), (1200,), (400, 1150, 90), (500, 1150, 90), (900,), (0, 1000, 100))))
    assert got == [{"kind": "hut", "s": pytest.approx(2280, abs=60), "name": "Alm"}]


def test_the_way_home_and_a_night_are_not_stops():
    home = kinds(day((120,), RIDE, DOWN, (-9000, 700, 900), (1800,)))
    assert [k for k, _ in home] == ["lift"]
    assert kinds(day(RIDE, (500, 1150, 100), (6 * 3600,), (0, 1000, 100), RIDE)) == []


def test_nothing_recorded_and_no_lift_near(monkeypatch):
    assert timed_stops([]) == [] and timed_stops([[]]) == []
    monkeypatch.setattr(Made, "stations", lambda self, p: [])
    assert timed_stops(day((600,), RIDE, DOWN)) == []


def test_the_real_places_open(monkeypatch):
    monkeypatch.undo()
    places = stops.Places([(47.19, 12.68)])  # Kitzsteinhorn
    assert len(places.stations((47.19, 12.68))) > 50 and places.huts and places.toilets
    assert timed_stops(day((60,), RIDE)) is not None


def test_the_server_has_the_newest_huts():
    assert stops.HUTS_FILE.read_bytes() == (ROOT / "tools/huts.tsv.gz").read_bytes()  # python -m tools.huts writes both


def test_the_answer_has_no_place_and_no_clock_time():
    for s in stops_of(plain_gpx(day((180,), RIDE, (120,), DOWN))):
        assert set(s) <= {"kind", "s", "name"} and s["s"] < 86400
        json.dumps(s)
