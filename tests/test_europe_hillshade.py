import json

from tools.europe_hillshade import PREFIX, TEMPLATE, build_eu_hillshade, eu_tiles, pyramid
from tools.upload_r2 import LocalClient


def _runs(path, lines):
    with open(path, "w") as f:
        for coords in lines:
            f.write(json.dumps({"type": "Feature", "properties": {"id": "r", "area": "A"},
                                "geometry": {"type": "LineString", "coordinates": coords}}) + "\n")
    return path


def test_eu_tiles_cover_each_runs_bounds(tmp_path):
    # z10 tile edges at lon 11.25 and lat ~47.040: the first run crosses the x edge, the second is one tile
    p = _runs(tmp_path / "r.geojsonl", [[[11.2, 47.1], [11.3, 47.1]], [[6.1, 45.1], [6.11, 45.11]],
                                        [[6.1, 45.1], [6.105, 45.105]]])
    t = eu_tiles(p)
    assert len(t) == 3
    xs = sorted(x for x, y in t)
    assert xs[1] + 1 == xs[2]


def test_pyramid_lowest_zoom_first(tmp_path):
    tiles = pyramid({(544, 361), (545, 361)})
    assert [z for z, _, _ in tiles] == [8, 9, 10, 10]
    assert tiles[0] == (8, 136, 90) and tiles[1] == (9, 272, 180)


def _setup(tmp_path):
    runs = _runs(tmp_path / "r.geojsonl", [[[11.26, 47.1], [11.3, 47.1]]])  # one tile at each zoom
    return runs, LocalClient(tmp_path / "bucket")


def test_tiles_are_rendered_once_and_cached(tmp_path):
    runs, client = _setup(tmp_path)
    drawn = []
    render = lambda z, x, y: (drawn.append((z, x, y)), b"png")[1]
    assert build_eu_hillshade(runs, client, "b", 1e9, render=render) == TEMPLATE
    assert drawn == [(8, 136, 89), (9, 272, 179), (10, 544, 359)]
    z, x, y = drawn[-1]
    assert (tmp_path / "bucket" / f"{PREFIX}{z}/{x}/{y}.png").read_bytes() == b"png"
    drawn.clear()
    assert build_eu_hillshade(runs, client, "b", 1e9, render=render) == TEMPLATE
    assert drawn == []


def test_budget_stops_and_nothing_cached_means_no_layer(tmp_path):
    runs, client = _setup(tmp_path)
    drawn = []
    render = lambda z, x, y: (drawn.append(z), b"png")[1]
    assert build_eu_hillshade(runs, client, "b", 0, render=render) is None
    ticks = iter([0.0, 0.0, 0.0, 50.0, 50.0, 50.0])
    assert build_eu_hillshade(runs, client, "b", 10, render=render, clock=lambda: next(ticks)) == TEMPLATE
    assert drawn == [8, 9]


def test_budget_zero_still_publishes_cached_tiles(tmp_path):
    runs, client = _setup(tmp_path)
    build_eu_hillshade(runs, client, "b", 1e9, render=lambda z, x, y: b"png")
    drawn = []
    assert build_eu_hillshade(runs, client, "b", 0, render=lambda z, x, y: (drawn.append(z), b"png")[1]) == TEMPLATE
    assert drawn == []


def test_old_version_tiles_are_ignored(tmp_path):
    runs, client = _setup(tmp_path)
    client.put_object(Bucket="b", Key="europe/hillshade/v0/8/136/89.png", Body=b"old")
    drawn = []
    build_eu_hillshade(runs, client, "b", 1e9, render=lambda z, x, y: (drawn.append(z), b"png")[1])
    assert drawn[0] == 8


def test_tiles_under_the_track_resorts_hillshade_are_left_out(tmp_path):
    from tools.tilemath import tile_of
    p = _runs(tmp_path / "r.geojsonl", [[[11.26, 47.1], [11.3, 47.1]], [[6.1, 45.1], [6.11, 45.11]]])
    resort = {tile_of(11.28, 47.1, 12)}  # the resorts' detail hillshade covers this z12 tile
    t = eu_tiles(p, skip=resort, skip_zoom=12)
    assert t == {tile_of(6.1, 45.1, 10)}


def _two_areas(tmp_path):
    p = tmp_path / "r2.geojsonl"
    with open(p, "w") as f:
        for area, coords in (("first", [[6.1, 45.1], [6.105, 45.105]]), ("second", [[11.26, 47.1], [11.3, 47.1]])):
            f.write(json.dumps({"type": "Feature", "properties": {"id": "r", "area": area},
                                "geometry": {"type": "LineString", "coordinates": coords}}) + "\n")
    return p, LocalClient(tmp_path / "bucket")


def test_eu_tiles_by_area_groups_and_unions(tmp_path):
    from tools.europe_hillshade import eu_tiles_by_area
    p, _ = _two_areas(tmp_path)
    by = eu_tiles_by_area(p)
    assert set(by) == {"first", "second"} and all(len(v) == 1 for v in by.values())
    assert by["first"] | by["second"] == eu_tiles(p)
    loose = tmp_path / "l.geojsonl"
    loose.write_text(json.dumps({"type": "Feature", "properties": {"id": "r"},
                                 "geometry": {"type": "LineString", "coordinates": [[6.1, 45.1], [6.11, 45.11]]}}) + "\n")
    assert set(eu_tiles_by_area(loose)) == {None}


def test_priority_area_is_rendered_first(tmp_path):
    p, client = _two_areas(tmp_path)
    drawn = []
    build_eu_hillshade(p, client, "b", 1e9, render=lambda z, x, y: (drawn.append((z, x, y)), b"png")[1],
                       priority=["second"])
    assert drawn[0] == (8, 136, 89) and drawn[1] == (9, 272, 179) and drawn[2] == (10, 544, 359)
    assert len(drawn) == len(set(drawn)) == 6
    assert [z for z, _, _ in drawn[3:]] == [8, 9, 10]


def test_no_priority_or_unknown_priority_is_unchanged(tmp_path):
    p, client = _two_areas(tmp_path)
    base = []
    build_eu_hillshade(p, client, "b", 1e9, render=lambda z, x, y: (base.append((z, x, y)), b"png")[1])
    for pri in ([], ["nope"], ["nope", "nope"]):
        again, c2 = [], LocalClient(tmp_path / ("b" + str(len(pri))))
        build_eu_hillshade(p, c2, "b", 1e9, render=lambda z, x, y: (again.append((z, x, y)), b"png")[1], priority=pri)
        assert again == base


def test_progress_lists_only_fully_drawn_areas(tmp_path):
    p, client = _two_areas(tmp_path)
    progress = {}
    ticks = iter([0.0] + [0.0] * 3 + [50.0] * 20)  # budget ends after the priority area's three tiles
    build_eu_hillshade(p, client, "b", 10, render=lambda z, x, y: b"png", clock=lambda: next(ticks),
                       priority=["second"], progress=progress)
    assert progress["shade"] == ["second"]
    progress = {}
    build_eu_hillshade(p, LocalClient(tmp_path / "other"), "b", 0, render=lambda z, x, y: b"png", progress=progress)
    assert progress["shade"] == []
    progress = {}
    build_eu_hillshade(p, client, "b", 1e9, render=lambda z, x, y: b"png", progress=progress)
    assert sorted(progress["shade"]) == ["first", "second"]


def test_area_with_every_tile_skipped_counts_as_done(tmp_path):
    from tools.tilemath import tile_of
    p, client = _two_areas(tmp_path)
    progress = {}
    build_eu_hillshade(p, client, "b", 1e9, render=lambda z, x, y: b"png", skip={tile_of(11.28, 47.1, 12)},
                       progress=progress)
    assert sorted(progress["shade"]) == ["first", "second"]
