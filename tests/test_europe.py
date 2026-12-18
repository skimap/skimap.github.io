import json
import math

import pytest

from tools.europe import EUROPE, area_entry, estimate, in_europe, keep_run, outside_tracks, write_layers
from tools.tilemath import tile_of

M = 1 / 111_320  # degrees of latitude per metre


def line(length_m, grade, n=None, lon=11.0, lat0=47.0):
    """A straight run due south from lat0, falling `grade` per metre, vertices every 10 m (or n of them)."""
    n = n or int(length_m / 10) + 1
    return [[lon, lat0 - i * length_m / (n - 1) * M, 2000 - i * length_m / (n - 1) * grade] for i in range(n)]


def test_estimate_on_an_even_slope():
    e = estimate(line(600, 0.25))
    assert abs(e['avg'] - 25) < 0.5 and abs(e['max'] - 25) < 0.5
    assert abs(e['len'] - 600) < 3 and abs(e['drop'] - 150) < 1
    assert all(abs(g - 25) < 0.5 for _, g in e['pieces'])
    assert sum(len(c) for c, _ in e['pieces']) >= 6


def test_estimate_finds_the_steep_pitch():
    flat, steep = line(400, 0.10), line(200, 0.40, lat0=47.0 - 400 * M)
    for p in steep:
        p[2] -= 40  # continue from the bottom of the flat part
    e = estimate(flat + steep[1:])
    assert abs(e['max'] - 40) < 3
    assert 15 < e['avg'] < 22  # 120 m over 600 m


def test_sparse_vertices_still_give_pieces_that_follow_the_line():
    e = estimate(line(500, 0.2, n=3))
    assert abs(e['avg'] - 20) < 0.5 and len(e['pieces']) >= 4
    first = e['pieces'][0][0]
    assert first[0] == [11.0, 47.0]


def test_a_run_drawn_uphill_gives_the_same_numbers():
    e = estimate(list(reversed(line(300, 0.3))))
    assert abs(e['avg'] - 30) < 0.5


def test_no_heights_gives_none():
    assert estimate([[11, 47], [11, 46.99]]) is None
    assert estimate([[11, 47, 2000]]) is None


def test_a_very_short_run_is_one_piece():
    e = estimate(line(40, 0.2))
    assert len(e['pieces']) == 1 and abs(e['avg'] - 20) < 1


def test_keep_run_filters_like_the_main_fetch_and_keeps_europe_only():
    f = {"geometry": {"type": "LineString", "coordinates": line(100, .2)},
         "properties": {"id": "r1", "name": "Hang", "ref": "4", "difficulty": "easy", "uses": ["downhill"],
                        "status": "operating", "skiAreas": [{"properties": {"id": "a1", "name": "Area"}}]}}
    k = keep_run(f)
    assert k['id'] == 'r1' and k['area'] == 'a1' and k['diff'] == 'easy' and len(k['c'][0]) == 3
    assert keep_run({**f, "properties": {**f["properties"], "uses": ["nordic"]}}) is None
    far = {**f, "geometry": {"type": "LineString", "coordinates": [[-100, 40, 1], [-100, 40.1, 0]]}}
    assert keep_run(far) is None
    assert in_europe(11, 47) and not in_europe(-100, 40) and not in_europe(60, 47)
    assert EUROPE == (-25.0, 34.0, 45.0, 72.0)


def test_area_entry_takes_name_centre_elevation_and_country():
    f = {"geometry": {"type": "Polygon", "coordinates": [[[10, 47], [10.1, 47], [10.1, 47.1], [10, 47]]]},
         "properties": {"id": "a1", "name": "Zöld", "activities": ["downhill"], "status": "operating",
                        "viewportHint": {"center": [10.05, 47.05]}, "statistics": {"maxElevation": 2400, "minElevation": 1200},
                        "places": [{"iso3166_1Alpha2": "AT"}]}}
    a = area_entry(f)
    assert a == {"id": "a1", "name": "Zöld", "lon": 10.05, "lat": 47.05, "elev": 1800, "country": "AT"}
    assert area_entry({**f, "properties": {**f["properties"], "activities": ["nordic"]}}) is None
    assert area_entry({**f, "properties": {**f["properties"], "viewportHint": None}})["lon"] == pytest.approx(10.05, abs=0.03)


def test_write_layers_gives_one_run_line_and_its_pieces(tmp_path):
    runs = [{"id": "r1", "name": "Hang", "ref": None, "diff": "easy", "area": "a1", "c": line(300, .2)},
            {"id": "r2", "name": None, "ref": None, "diff": None, "area": None, "c": [[11, 47], [11, 46.99]]}]
    n = write_layers(runs, tmp_path / "runs.geojsonl", tmp_path / "pieces.geojsonl")
    assert n == 1  # r2 has no heights
    (r,) = [json.loads(x) for x in open(tmp_path / "runs.geojsonl")]
    assert r["properties"] == {"id": "r1", "name": "Hang", "diff": "easy", "area": "a1", "avg": 20.0, "max": 20.0,
                               "len": 300, "drop": 60}
    pieces = [json.loads(x) for x in open(tmp_path / "pieces.geojsonl")]
    assert pieces and all(p["properties"]["id"] == "r1" and p["properties"]["g"] == 20.0 for p in pieces)
    assert all(len(c) == 2 for p in pieces for c in p["geometry"]["coordinates"])  # heights dropped


def test_runs_where_tracks_are_measured_are_left_out():
    near = {"id": "a", "c": [[12.68, 47.20, 2000], [12.69, 47.21, 1900], [12.70, 47.22, 1800]]}
    far = {"id": "b", "c": [[11.0, 46.0, 2000], [11.01, 46.01, 1900]]}
    tracks = {tile_of(12.69, 47.21, 12)}
    assert [r["id"] for r in outside_tracks([near, far], tracks, 12)] == ["b"]
    assert [r["id"] for r in outside_tracks([near, far], set(), 12)] == ["a", "b"]


def test_tile_of_matches_the_tile_math():
    from tools.tilemath import tile_lat, tile_lon
    x, y = tile_of(12.69, 47.21, 12)
    assert tile_lon(x, 12) <= 12.69 < tile_lon(x + 1, 12)
    assert tile_lat(y + 1, 12) < 47.21 <= tile_lat(y, 12)
