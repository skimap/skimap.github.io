import json
import math

import pytest

import numpy as np

from tools import europe
from tools.europe import (EUROPE, area_entry, estimate, fill_heights, has_heights, in_europe, keep_run,
                          uncovered_runs, write_layers)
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


def points_along(run, every_m=10.0, d="1", skip_from=0.0, skip_to=1.0):
    """Rows of a points.csv lying on the straight run, between the fractions skip_from and skip_to."""
    (lon0, lat0), (lon1, lat1) = [c[:2] for c in (run["c"][0], run["c"][-1])]
    n = int(math.hypot((lon1 - lon0) * 111_320 * math.cos(math.radians(lat0)), (lat1 - lat0) * 111_320) / every_m)
    return [(d, lon0 + (lon1 - lon0) * i / n, lat0 + (lat1 - lat0) * i / n)
            for i in range(n + 1) if skip_from <= i / n <= skip_to]


def write_points(path, rows):
    path.write_text("d,lon,lat\n" + "".join(f"{d},{lon},{lat}\n" for d, lon, lat in rows))
    return path


def south_run(id, lon, length_m=1000):
    return {"id": id, "c": [[lon, 47.0, 2000], [lon, 47.0 - length_m * M, 1800]]}


def test_a_run_with_no_track_near_it_is_kept_inside_a_tracked_resort(tmp_path):
    tracked, bare = south_run("a", 11.000), south_run("b", 11.010)  # ~750 m apart, same zoom-12 tile
    assert tile_of(11.0, 46.995, 12) == tile_of(11.010, 46.995, 12)
    pts = write_points(tmp_path / "points.csv", points_along(tracked))
    assert [r["id"] for r in uncovered_runs([tracked, bare], pts)] == ["b"]


def test_a_run_mostly_covered_by_tracks_is_left_out(tmp_path):
    run = south_run("a", 11.0)
    pts = write_points(tmp_path / "points.csv", points_along(run, skip_to=0.7))  # 70% covered
    assert uncovered_runs([run], pts) == []


def test_a_run_touched_by_a_track_at_one_end_is_kept(tmp_path):
    run = south_run("a", 11.0)
    pts = write_points(tmp_path / "points.csv", points_along(run, skip_to=0.2))  # 20% covered
    assert [r["id"] for r in uncovered_runs([run], pts)] == ["a"]


def test_a_track_beside_the_run_but_beyond_the_radius_does_not_cover_it(tmp_path):
    run = south_run("a", 11.0)
    beside = south_run("t", 11.0 + 60 / (111_320 * math.cos(math.radians(47))))  # 60 m east
    pts = write_points(tmp_path / "points.csv", points_along(beside))
    assert [r["id"] for r in uncovered_runs([run], pts)] == ["a"]


def test_without_points_every_run_is_kept(tmp_path):
    runs = [south_run("a", 11.0), south_run("b", 11.01)]
    assert [r["id"] for r in uncovered_runs(runs, None)] == ["a", "b"]
    empty = write_points(tmp_path / "points.csv", [])
    assert [r["id"] for r in uncovered_runs(runs, empty)] == ["a", "b"]


def test_tile_of_matches_the_tile_math():
    from tools.tilemath import tile_lat, tile_lon
    x, y = tile_of(12.69, 47.21, 12)
    assert tile_lon(x, 12) <= 12.69 < tile_lon(x + 1, 12)
    assert tile_lat(y + 1, 12) < 47.21 <= tile_lat(y, 12)


def fake_dem(lon, lat):
    return 1000 + np.asarray(lat) * 10


def test_fill_heights_fills_only_missing_points():
    run = {"id": "a", "c": [[11, 47], [11, 46.99, 1500.0], [11, 46.98]]}
    assert not has_heights(run)
    assert fill_heights([run], fake_dem) == (1, 0)
    assert has_heights(run) and run["c"][1][2] == 1500.0
    assert run["c"][0][2] == pytest.approx(1470.0) and run["c"][2][2] == pytest.approx(1469.8)
    assert estimate(run["c"]) is not None


def test_fill_heights_leaves_unplaceable_runs():
    bad = {"id": "bad", "c": [[11, 47], [11, 46.99]]}
    good = {"id": "good", "c": [[12, 46], [12, 45.99]]}

    def dem(lon, lat):
        return np.where(np.asarray(lon) < 11.5, np.nan, 1000.0)

    assert fill_heights([bad, good], dem) == (1, 1)
    assert bad["c"] == [[11, 47], [11, 46.99]] and not has_heights(bad)
    assert has_heights(good)


def test_fill_heights_survives_a_failing_or_missing_dem():
    runs = [{"id": "a", "c": [[11, 47], [11, 46.99]]}, {"id": "b", "c": [[11, 46], [11, 45.99]]},
            {"id": "c", "c": [[11, 46, 1.0], [11, 45.99, 2.0]]}]

    def boom(lon, lat):
        raise RuntimeError("no tiles")

    assert fill_heights(runs, boom) == (0, 2)
    assert fill_heights(runs, None) == (0, 2)
    assert not has_heights(runs[0]) and has_heights(runs[2])


def test_fill_heights_asks_the_dem_once():
    calls = []

    def dem(lon, lat):
        calls.append(len(lon))
        return fake_dem(lon, lat)

    runs = [{"id": i, "c": [[11.1, 46.1 + i / 10], [11.1, 46.15 + i / 10]]} for i in range(3)]  # one cell
    assert fill_heights(runs, dem) == (3, 0)
    assert calls == [6]
    fill_heights(runs, dem)
    assert calls == [6]


def _fake_europe(monkeypatch, with_heights_run=True):
    def feat(i, area, heights):
        c = [[11.0, 47.0, 2000.0], [11.0, 46.99, 1900.0]] if heights else [[12.0, 47.0], [12.0, 46.99]]
        return {"type": "Feature", "geometry": {"type": "LineString", "coordinates": c},
                "properties": {"id": i, "uses": ["downhill"], "skiAreas": [{"properties": {"id": area}}]}}

    def area(i):
        return {"type": "Feature", "geometry": {"type": "Point", "coordinates": [11.0, 47.0]},
                "properties": {"id": i, "name": i, "activities": ["downhill"]}}

    lift = {"type": "Feature", "geometry": {"type": "LineString", "coordinates": [[11.0, 46.99, 1900.0], [11.0, 47.0, 2000.0]]},
            "properties": {"id": "l1", "name": "Lift", "liftType": "chair_lift", "status": "operating",
                           "skiAreas": [{"properties": {"id": "A"}}]}}
    far = {**lift, "geometry": {"type": "LineString", "coordinates": [[-100.0, 40.0], [-100.0, 40.1]]},
           "properties": {**lift["properties"], "id": "far"}}
    closed = {**lift, "properties": {**lift["properties"], "id": "closed", "status": "abandoned"}}
    feeds = {europe.RUNS_URL: [feat("r1", "A", True), feat("r2", "B", False)],
             europe.AREAS_URL: [area("A"), area("B")], europe.LIFTS_URL: [lift, far, closed]}
    monkeypatch.setattr(europe, "_stream", lambda url: iter(feeds[url]))
    monkeypatch.setattr(europe.subprocess, "run", lambda *a, **k: None)


def test_build_europe_lists_only_areas_with_estimable_runs(monkeypatch, tmp_path, capsys):
    _fake_europe(monkeypatch)
    europe.build_europe(tmp_path / "a")
    assert [a["id"] for a in json.loads((tmp_path / "a" / "areas.json").read_text())["areas"]] == ["A"]
    assert "1 with heights" in capsys.readouterr().out
    europe.build_europe(tmp_path / "b", dem=fake_dem)
    assert [a["id"] for a in json.loads((tmp_path / "b" / "areas.json").read_text())["areas"]] == ["A", "B"]
    out = capsys.readouterr().out
    assert "2 with heights" in out and "1 filled" in out and "0 left out" in out


def test_fill_heights_asks_the_dem_once_per_cell():
    calls = []

    def dem(lon, lat):
        calls.append((int(np.floor(lon[0])), int(np.floor(lat[0]))))
        assert len({(int(np.floor(a)), int(np.floor(b))) for a, b in zip(lon, lat)}) == 1
        return fake_dem(lon, lat)

    runs = [{"id": 1, "c": [[11.1, 47.1], [11.2, 47.2]]}, {"id": 2, "c": [[11.3, 47.3], [11.4, 47.4]]},
            {"id": 3, "c": [[12.1, 47.1], [12.2, 47.2]]}]
    assert fill_heights(runs, dem) == (3, 0)
    assert sorted(calls) == [(11, 47), (12, 47)]


def test_fill_heights_keeps_other_cells_when_one_cell_fails(capsys):
    def dem(lon, lat):
        if np.floor(lon[0]) == 12:
            raise RuntimeError("cell down")
        return fake_dem(lon, lat)

    runs = [{"id": 1, "c": [[11.1, 47.1], [11.2, 47.2]]}, {"id": 2, "c": [[12.1, 47.1], [12.2, 47.2]]},
            {"id": 3, "c": [[11.5, 46.1], [11.6, 46.2]]}]
    assert fill_heights(runs, dem) == (2, 1)
    assert has_heights(runs[0]) and has_heights(runs[2]) and not has_heights(runs[1])
    out = capsys.readouterr()
    assert "3 cells" in out.out + out.err and "1 failed" in out.out + out.err


def test_build_europe_writes_route_inputs_for_every_run_and_the_european_lifts(monkeypatch, tmp_path):
    _fake_europe(monkeypatch)
    pts = tmp_path / "points.csv"
    pts.write_text("d,lon,lat,ele,t\n" + "".join(f"1,11.0,{46.99 + i * 0.0005},1900,{i}\n" for i in range(21)))
    europe.build_europe(tmp_path / "a", points_csv=pts)
    runs = [json.loads(line) for line in (tmp_path / "a" / "eu_route_runs.jsonl").read_text().splitlines()]
    # r1 is covered by the tracks and so left out of the map layers, but its route file input is kept
    assert [r["id"] for r in runs] == ["r1", "r2"]
    assert runs[0]["c"][0] == [11.0, 47.0, 2000.0] and runs[0]["area"] == "A"
    lifts = [json.loads(line) for line in (tmp_path / "a" / "eu_lifts.jsonl").read_text().splitlines()]
    assert [(lf["id"], lf["areas"], lf["type"]) for lf in lifts] == [("l1", ["A"], "chair_lift")]
    assert lifts[0]["c"] == [[11.0, 46.99], [11.0, 47.0]]
