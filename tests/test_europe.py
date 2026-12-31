import json
import math
import shutil
import subprocess

import pytest

import numpy as np

from tools import fetch_lifts, fetch_runs
from tests.test_osm_files import feed  # noqa: F401  (fixture)
from tools import europe
from tools.clip_runs import Cover
from tools.europe import EUROPE, area_entry, estimate, fill_heights, has_heights, in_europe, keep_run, write_layers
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
    assert 'wild' not in k and keep_run({**f, "properties": {**f["properties"], "grooming": "backcountry"}})['wild'] is True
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


def read(path):
    return [json.loads(x) for x in open(path)]


def test_write_layers_gives_one_run_line_and_its_pieces(tmp_path):
    runs = [{"id": "r1", "name": "Hang", "ref": None, "diff": "easy", "area": "a1", "c": line(300, .2)},
            {"id": "r2", "name": None, "ref": None, "diff": None, "area": None, "c": [[11, 47], [11, 46.99]]}]
    assert write_layers(runs, tmp_path) == 1  # r2 has no heights
    (r,) = read(tmp_path / "eu_runs.geojsonl")
    assert r["properties"] == {"id": "r1", "name": "Hang", "diff": "easy", "area": "a1", "avg": 20.0, "max": 20.0,
                               "len": 300, "drop": 60}
    pieces = read(tmp_path / "eu_pieces.geojsonl")
    assert pieces and all(p["properties"] == {"id": "r1", "g": 20.0} for p in pieces)
    assert all(len(c) == 2 for p in pieces for c in p["geometry"]["coordinates"])  # heights dropped
    assert read(tmp_path / "eu_covered.geojsonl") == []
    assert read(tmp_path / "eu_all_runs.geojsonl") == [r]


def square(id, lat_top, lat_bottom, lon=11.0):
    d = 0.001
    ring = [[lon - d, lat_top], [lon + d, lat_top], [lon + d, lat_bottom], [lon - d, lat_bottom], [lon - d, lat_top]]
    return {"type": "Feature", "properties": {"id": id}, "geometry": {"type": "Polygon", "coordinates": [ring]}}


def metres(features):
    return sum(abs(f["geometry"]["coordinates"][0][1] - f["geometry"]["coordinates"][-1][1]) / M for f in features)


def test_a_clipped_run_keeps_the_whole_runs_numbers(tmp_path):
    steep, flat = line(400, 0.4), line(400, 0.1, lat0=47.0 - 400 * M)
    for p in flat:
        p[2] -= 160  # continue from the bottom of the steep part
    run = {"id": "r1", "name": None, "ref": "7", "diff": "easy", "area": "a1", "c": steep + flat[1:]}
    write_layers([run], tmp_path, Cover([square("s1", 47.001, 47.0 - 400 * M)]))
    whole = {"id": "r1", "name": "7", "diff": "easy", "area": "a1", "avg": 25.0, "max": 40.0, "len": 800,
             "drop": 200}
    (dashed,) = read(tmp_path / "eu_runs.geojsonl")
    assert dashed["properties"] == whole and metres([dashed]) == pytest.approx(415, abs=5)
    pieces = read(tmp_path / "eu_pieces.geojsonl")
    assert metres(pieces) == pytest.approx(415, abs=5)
    assert {p["properties"]["g"] for p in pieces} == {10.0, 40.0}  # the 15 m overlap keeps the steep grade
    covered = read(tmp_path / "eu_covered.geojsonl")
    assert metres(covered) == pytest.approx(400, abs=5)
    assert all(c["properties"] == {**whole, "g": 40.0, "seg": "s1"} for c in covered)
    (full,) = read(tmp_path / "eu_all_runs.geojsonl")
    assert full["properties"] == whole and metres([full]) == pytest.approx(800, abs=2)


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
    loose = {**lift, "properties": {**lift["properties"], "id": "loose", "name": "Loose", "skiAreas": []}}
    feeds = {europe.RUNS_URL: [feat("r1", "A", True), feat("r2", "B", False)],
             europe.AREAS_URL: [area("A"), area("B")], europe.LIFTS_URL: [lift, far, closed, loose]}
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


def test_build_europe_says_that_a_failed_lifts_stream_leaves_the_names_out(monkeypatch, tmp_path, capsys):
    _fake_europe(monkeypatch)
    feeds = europe._stream

    def stream(url):
        if url == europe.LIFTS_URL:
            raise OSError("cut off")
        return feeds(url)

    monkeypatch.setattr(europe, "_stream", stream)
    europe.build_europe(tmp_path / "a")
    assert ("warning: europe route inputs not written, and lift names are missing from the map: OSError: cut off"
            in capsys.readouterr().err)

    def cannot_write(*a):
        raise OSError("disk full")

    monkeypatch.setattr(europe, "_stream", feeds)  # the lifts are read: only the route files are lost
    monkeypatch.setattr(europe, "write_route_inputs", cannot_write)
    europe.build_europe(tmp_path / "b")
    assert "warning: europe route inputs not written: OSError: disk full" in capsys.readouterr().err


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
    segments = tmp_path / "drawn_segments.geojsonl"
    segments.write_text(json.dumps(square("s1", 47.001, 46.989)) + "\n")
    europe.build_europe(tmp_path / "a", segments=segments)
    runs = [json.loads(line) for line in (tmp_path / "a" / "eu_route_runs.jsonl").read_text().splitlines()]
    # r1 is covered by a segment and so not drawn, but its route file input and its sun input are kept
    assert read(tmp_path / "a" / "eu_runs.geojsonl") == []
    assert read(tmp_path / "a" / "eu_covered.geojsonl")[0]["properties"]["seg"] == "s1"
    assert [r["properties"]["id"] for r in read(tmp_path / "a" / "eu_all_runs.geojsonl")] == ["r1"]
    assert [a["id"] for a in json.loads((tmp_path / "a" / "areas.json").read_text())["areas"]] == ["A"]
    assert [r["id"] for r in runs] == ["r1", "r2"]
    assert runs[0]["c"][0] == [11.0, 47.0, 2000.0] and runs[0]["area"] == "A"
    lifts = [json.loads(line) for line in (tmp_path / "a" / "eu_lifts.jsonl").read_text().splitlines()]
    assert [(lf["id"], lf["areas"], lf["type"]) for lf in lifts] == [("l1", ["A"], "chair_lift")]
    assert lifts[0]["c"] == [[11.0, 46.99], [11.0, 47.0]]
    assert set(lifts[0]) == {"id", "name", "type", "areas", "c"}


def test_a_level_lift_that_runs_both_ways_says_so_in_the_route_input():
    f = {"geometry": {"type": "LineString", "coordinates": [[11.0, 46.99, 1600.0], [11.0, 47.0, 1620.0]]},
         "properties": {"id": "l", "liftType": "chair_lift", "oneway": False, "skiAreas": [{"properties": {"id": "A"}}]}}
    assert europe.keep_lift(europe.lift_line(f))["back"] is True


def test_build_europe_leaves_out_a_lift_that_a_circuit_gives_as_a_run(monkeypatch, tmp_path):
    _fake_europe(monkeypatch)
    feeds = europe._stream
    (lift, *_) = feeds(europe.LIFTS_URL)
    ride = {**lift, "properties": {"id": "ride", "name": "Sellaronda", "uses": ["downhill"],
                                   "sources": [{"type": "openstreetmap", "id": "relation/1"}],
                                   "skiAreas": lift["properties"]["skiAreas"]}}
    runs = [*feeds(europe.RUNS_URL), ride]
    monkeypatch.setattr(europe, "_stream", lambda url: iter(runs) if url == europe.RUNS_URL else feeds(url))
    europe.build_europe(tmp_path / "a")
    # neither drawn nor routed on
    assert [r["properties"]["id"] for r in read(tmp_path / "a" / "eu_all_runs.geojsonl")] == ["r1"]
    assert [r["id"] for r in read(tmp_path / "a" / "eu_route_runs.jsonl")] == ["r1", "r2"]


def test_build_europe_keeps_every_run_whole_without_a_segments_file(monkeypatch, tmp_path):
    _fake_europe(monkeypatch)
    europe.build_europe(tmp_path / "a", segments=tmp_path / "missing.geojsonl")
    assert [r["properties"]["id"] for r in read(tmp_path / "a" / "eu_runs.geojsonl")] == ["r1"]
    assert read(tmp_path / "a" / "eu_covered.geojsonl") == []


def test_names_hold_every_named_european_line_also_without_a_ski_area(monkeypatch, tmp_path):
    _fake_europe(monkeypatch)
    europe.build_europe(tmp_path / "a")
    names = read(tmp_path / "a" / "names.geojsonl")
    assert sorted((n["properties"]["kind"], n["properties"]["name"]) for n in names) == [("lift", "Lift"),
                                                                                       ("lift", "Loose")]


def zooms_of(pm):
    """{layer: the zooms at which europe.pmtiles has features of it}."""
    from tools.tilemath import tile_of
    out = {}
    for z in range(9, 15):
        x, y = tile_of(11.0, 46.995, z)
        for layer in json.loads(subprocess.run(["tippecanoe-decode", str(pm), str(z), str(x), str(y)],
                                               capture_output=True, text=True, check=True).stdout)["features"]:
            out.setdefault(layer["properties"]["layer"], []).append(z)
    return out


@pytest.mark.skipif(not shutil.which("tippecanoe"), reason="needs tippecanoe")
def test_europe_pmtiles_has_the_four_layers_at_their_zooms(monkeypatch, tmp_path):
    real = europe.subprocess.run
    _fake_europe(monkeypatch)
    monkeypatch.setattr(europe.subprocess, "run", real)
    segments = tmp_path / "drawn_segments.geojsonl"
    segments.write_text(json.dumps(square("s1", 46.996, 46.994)) + "\n")
    pm = europe.build_europe(tmp_path / "a", segments=segments)["europe"]
    assert zooms_of(pm) == {"eu_runs": [9, 10, 11, 12, 13, 14], "eu_pieces": [12, 13, 14],
                            "eu_covered": [12, 13, 14], "names": [13, 14]}
    europe.build_europe(tmp_path / "b")  # an empty eu_covered layer must not stop tippecanoe


@pytest.mark.skipif(not shutil.which("tippecanoe"), reason="needs tippecanoe")
def test_europe_pmtiles_does_not_depend_on_its_folder(monkeypatch, tmp_path):
    real = europe.subprocess.run
    _fake_europe(monkeypatch)
    monkeypatch.setattr(europe.subprocess, "run", real)
    first = europe.build_europe(tmp_path / "one")["europe"]
    second = europe.build_europe(tmp_path / "two" / "deeper")["europe"]
    assert first.read_bytes() == second.read_bytes()


def _serve_europe(feed, monkeypatch):
    """The made-up OpenSkiData of _fake_europe on a local server, with ETags, read for real."""
    real = europe._stream, europe.subprocess.run
    _fake_europe(monkeypatch)
    feeds = {name: list(europe._stream(url)) for name, url in
             (("runs.geojson", europe.RUNS_URL), ("ski_areas.geojson", europe.AREAS_URL),
              ("lifts.geojson", europe.LIFTS_URL))}
    monkeypatch.setattr(europe, "_stream", real[0])
    for name, attr in (("runs.geojson", "RUNS_URL"), ("ski_areas.geojson", "AREAS_URL"), ("lifts.geojson", "LIFTS_URL")):
        feed.files[name] = (json.dumps({"type": "FeatureCollection", "features": feeds[name]}).encode(), '"1"')
        monkeypatch.setattr(europe, attr, feed.url(name))


def test_the_fetch_scripts_and_build_europe_download_each_file_once(feed, monkeypatch, tmp_path):
    _serve_europe(feed, monkeypatch)
    osm = tmp_path / "osm"
    monkeypatch.setenv("SKIMAP_OSM_DIR", str(osm))
    public = tmp_path / "frontend" / "public"
    public.mkdir(parents=True)
    (public / "map_data.json").write_text('{"ski_areas": {"here": [47.0, 11.0]}}')
    for script in (fetch_runs, fetch_lifts):
        monkeypatch.setattr(script, "ROOT", str(tmp_path))
        out = tmp_path / f"{script.__name__}.geojson"
        url = europe.RUNS_URL if script is fetch_runs else europe.LIFTS_URL
        lifts = ["--lifts-url", europe.LIFTS_URL] if script is fetch_runs else []
        monkeypatch.setattr("sys.argv", ["x", "--url", url, "--out", str(out), *lifts])
        script.main()
        assert json.loads(out.read_text())["features"]
    europe.build_europe(tmp_path / "a", osm_dir=osm)
    assert [a["id"] for a in json.loads((tmp_path / "a" / "areas.json").read_text())["areas"]] == ["A"]
    assert sorted(feed.log) == [("lifts.geojson", 200), ("lifts.geojson", 304), ("lifts.geojson", 304), ("runs.geojson", 200),
                                ("runs.geojson", 304), ("ski_areas.geojson", 200)]


def test_input_etags_names_all_three_or_none_for_a_file_it_cannot_get(feed, monkeypatch, tmp_path):
    _serve_europe(feed, monkeypatch)
    assert europe.input_etags(tmp_path) == ['"1"', '"1"', '"1"']
    del feed.files["lifts.geojson"]
    assert europe.input_etags(tmp_path) == ['"1"', '"1"', None]
