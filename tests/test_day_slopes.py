"""Where the lift stations and slopes are: the file, its question and the tool that writes it."""
import json
import math
from pathlib import Path

import pytest

from day.slopes import AT_LIFT_M, M_PER_DEG, ON_SLOPE_M, SLOPES_FILE, Slopes, load_slopes
from tools.day_slopes import lift_stations, simplified, slopes_file

REPO = Path(__file__).resolve().parent.parent
AREA = [{"properties": {"id": "a", "activities": ["downhill"]}}]


def away(p, north=0.0, east=0.0):
    return p[0] + north / M_PER_DEG, p[1] + east / (M_PER_DEG * math.cos(math.radians(p[0])))


def feature(coords, **props):
    return {"geometry": {"type": "LineString", "coordinates": [[lon, lat, 900.0] for lat, lon in coords]},
            "properties": {"status": "operating", "skiAreas": AREA, **props}}


def lift(coords, **props):
    return feature(coords, liftType="chair_lift", **props)


def run(coords, **props):
    return feature(coords, **{"uses": ["downhill"], **props})


BASE = (47.0005, 12.99995)  # beside a border of two cells, so that both must hold it
TOP = away(BASE, north=1500)


@pytest.mark.parametrize("where, want", [
    (BASE, True), (away(BASE, east=AT_LIFT_M - 2), True), (away(BASE, east=AT_LIFT_M + 2), False),
    (TOP, True), (away(BASE, north=700), False),  # under the lift, between its stations
])
def test_at_a_lift_is_at_one_of_its_stations(where, want):
    assert Slopes(slopes_file([lift([BASE, TOP])], []))(where) is want


@pytest.mark.parametrize("east, want", [(0, True), (ON_SLOPE_M - 2, True), (ON_SLOPE_M + 2, False), (-ON_SLOPE_M - 2, False)])
def test_on_a_slope_is_near_its_line_and_not_only_near_a_point_of_it(east, want):
    assert Slopes(slopes_file([], [run([BASE, TOP])]))(away(BASE, north=700, east=east)) is want


def test_a_run_ends_where_its_line_ends():
    slopes = Slopes(slopes_file([], [run([BASE, TOP])]))
    assert slopes(away(BASE, north=-20)) and not slopes(away(BASE, north=-30))


def test_south_and_west_and_nowhere():
    p = (-33.35, -70.25)
    slopes = Slopes(slopes_file([lift([p, away(p, north=500)])], []))
    assert slopes(p) and not slopes((0.0, 0.0)) and not slopes((33.35, 70.25))


@pytest.mark.parametrize("props", [{"status": "abandoned"}, {"liftType": "railway"}, {"skiAreas": []},
                                   {"skiAreas": [{"properties": {"activities": ["nordic"]}}]}])
def test_lifts_that_do_not_count(props):
    assert lift_stations(feature([BASE, TOP], **{"liftType": "funicular", **props})) == []


def test_a_station_between_the_ends_counts():
    mid = away(BASE, north=700)
    stations = [{"geometry": {"type": "Point", "coordinates": [mid[1], mid[0], 1.0]}}]
    assert Slopes(slopes_file([lift([BASE, TOP], stations=stations)], []))(mid)


@pytest.mark.parametrize("props", [{"status": "proposed"}, {"uses": ["nordic"]}, {"skiAreas": []}])
def test_runs_that_do_not_count(props):
    assert not Slopes(slopes_file([], [run([BASE, TOP], **props)]))(BASE)


def test_simplified_keeps_what_is_further_off_than_the_tolerance():
    assert simplified([(4700000, 1200000), (4700050, 1200001), (4700100, 1200000)]) == [(4700000, 1200000), (4700100, 1200000)]
    bend = [(4700000, 1200000), (4700050, 1200020), (4700100, 1200000)]
    assert simplified(bend) == bend


def test_a_missing_or_broken_file_leaves_no_end_open(tmp_path, capsys):
    assert load_slopes(tmp_path / "nope.bin") is None
    (tmp_path / "bad.bin").write_bytes(b"not json\n")
    assert load_slopes(tmp_path / "bad.bin") is None
    assert capsys.readouterr().err.count("both ends of every day are cut") == 2


def test_committed_file():
    data = SLOPES_FILE.read_bytes()
    assert data == (REPO / "frontend/public/day-slopes.bin").read_bytes()  # run tools/day_slopes.py, it writes both
    head = data[:data.index(b"\n")]
    assert len(head) < 65536  # HEAD_BYTES in frontend/src/day/slopes.ts
    assert sum(n for _, n in json.loads(head)["cells"].values()) == len(data) - len(head) - 1
    slopes = load_slopes()
    assert slopes((47.72215, 14.91752))  # a chair lift at Hochkar
    assert not slopes((47.4979, 19.0399))  # the funicular of Buda Castle
