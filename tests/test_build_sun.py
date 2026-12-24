import json
import math
import struct

import numpy as np
import pytest

from tools import build_sun
from tools.build_sun import (SkiEdge, assign_resorts, build_resort, build_sun as build, resample, ski_edges,
                             sun_area_bytes, synthetic_dem)
from tools.canopy import CanopyUnavailable, eth_canopy_heights
from tools.sun_format import read_block, read_directory
from tools.sun_horizon import LocalFrame

LAT, LON = 47.2, 12.7
FRAME = LocalFrame(LAT, LON)


def lonlat(x, y):
    lo, la = FRAME.to_lonlat(x, y)
    return float(lo), float(la)


def line(x0, y0, x1, y1):
    return [lonlat(x0, y0), lonlat(x1, y1)]


def flat(lon, lat):
    return np.full(np.shape(lon), 1800.0)


def routes_dict():
    return {"format": 2, "nodes": [], "runs": [["Hang", 3], [None, None], ["Lift", None]],
            "edges": [[0, 1, 1, 60, 20, 0, 0, 0], [1, 2, 0, 60, None, 0, 2, 1],
                      [2, 3, 1, 60, 10, 0, 1, 2], [3, 4, 2, 60, None, 0, 1, 3]],
            "geoms": [line(0, 0, 100, 0), line(0, 0, 0, 100), line(0, 200, 0, 300), line(0, 0, 5, 0)]}


def test_ski_edges_skip_lifts_and_walks():
    es = ski_edges(routes_dict())
    assert [(e.index, e.name) for e in es] == [(0, "Hang"), (2, None)]
    assert es[0].coords == routes_dict()["geoms"][0]


def test_resample_spacing_and_ends():
    r = resample(line(0, 0, 100, 0), 20)
    assert r.shape == (6, 2)
    assert np.allclose(r[0], line(0, 0, 100, 0)[0]) and np.allclose(r[-1], line(0, 0, 100, 0)[1])
    assert resample(line(0, 0, 5, 0), 20).shape == (2, 2)
    assert resample(line(0, 0, 0.5, 0), 20).shape == (1, 2)


def test_assign_to_nearest_resort_within_15_km():
    resorts = {"A": [LAT, LON], "B": [LAT, LON + 0.5]}
    near_a = SkiEdge(0, None, line(1000, 0, 1100, 0))
    lon_b, lat_b = LON + 0.5, LAT
    near_b = SkiEdge(1, None, [(lon_b, lat_b), (lon_b + 0.001, lat_b)])
    far = SkiEdge(2, None, [(LON + 0.25, LAT + 0.3), (LON + 0.251, LAT + 0.3)])
    got = assign_resorts([near_a, near_b, far], resorts)
    assert [e.index for e in got["A"]] == [0] and [e.index for e in got["B"]] == [1]


def one_edge(coords=None):
    return [SkiEdge(7, "Hang", coords or line(0, 0, 100, 0))]


def test_flat_dem_has_zero_horizon_and_no_aspect():
    r = build_resort("R", [LAT, LON], one_edge(), flat, None, "Europe/Vienna")
    assert (r.horizon == 0).all() and (r.aspect == 255).all()
    assert r.elev == 1800 and r.trees is False and r.spacing == 20
    assert r.edges == [(7, 0, 6)] and r.names == ["Hang"]


def test_wall_south_of_the_run_shows_in_the_skyline():
    def dem(lon, lat):
        _, y = FRAME.to_xy(lon, lat)
        return np.where(y < -200, 1800.0 + 300, 1800.0)

    r = build_resort("R", [LAT, LON], one_edge(), dem, None, "Europe/Vienna")
    assert (r.horizon[:, 16] > 2 * 5).all()


def canopy_north(lon, lat):
    x, y = FRAME.to_xy(lon, lat)
    return np.where((y > 38) & (y < 60), 25.0, 0.0)


def test_trees_flag_and_effect():
    r = build_resort("R", [LAT, LON], one_edge(), flat, canopy_north, "Europe/Vienna")
    assert r.trees is True and (r.horizon[:, 0] > 0).all()

    def raising(lon, lat):
        raise CanopyUnavailable("x")

    for c in (lambda lon, lat: None, raising):
        r = build_resort("R", [LAT, LON], one_edge(), flat, c, "Europe/Vienna")
        assert r.trees is False and (r.horizon == 0).all()


def test_sea_samples_are_dropped():
    def dem(lon, lat):
        x, _ = FRAME.to_xy(lon, lat)
        return np.where(x > 50, np.nan, 1800.0)

    edges = [SkiEdge(1, "A", line(0, 0, 100, 0)), SkiEdge(2, "B", line(70, 0, 100, 0))]
    r = build_resort("R", [LAT, LON], edges, dem, None, "Europe/Vienna")
    # bilinear sampling is NaN next to a NaN cell of the 30 m grid, so x = 0 and 20 m survive
    assert r.edges == [(1, 0, 2)] and len(r.lons) == 2 and r.horizon.shape == (2, 32)
    assert build_resort("R", [LAT, LON], edges[1:], dem, None, "Europe/Vienna") is None


def write_routes(tmp_path):
    p = tmp_path / "routes.json"
    p.write_text(json.dumps(routes_dict()))
    return p


def test_resort_without_edges_is_skipped(tmp_path):
    out = build(write_routes(tmp_path), {"Here": [LAT, LON], "Empty": [LAT + 1, LON]}, tmp_path / "sun.bin",
                flat, tz_of=lambda la, lo: "Europe/Vienna")
    d = read_directory(out.read_bytes())
    assert [r["name"] for r in d["resorts"]] == ["Here"]
    r = read_block(out.read_bytes(), d["resorts"][0])
    assert r.tz == "Europe/Vienna" and len(r.edges) == 2


def test_size_cap_rebuilds_at_30_m(tmp_path, capsys):
    args = (write_routes(tmp_path), {"Here": [LAT, LON]}, tmp_path / "sun.bin", flat)
    out = build(*args, tz_of=lambda la, lo: "UTC", hard_cap_bytes=1)
    assert read_directory(out.read_bytes())["resorts"][0]["spacing"] == 30
    assert "warning" in capsys.readouterr().out.lower()
    out = build(*args, tz_of=lambda la, lo: "UTC")
    assert read_directory(out.read_bytes())["resorts"][0]["spacing"] == 20


def test_resort_timezone_innsbruck():
    pytest.importorskip("timezonefinder")
    assert build_sun.resort_timezone(47.27, 11.4) == "Europe/Vienna"


def test_eth_canopy_failure_is_unavailable(monkeypatch):
    from tools import canopy

    def boom(lon, lat):
        raise OSError("network down")

    monkeypatch.setattr(canopy, "_read_canopy", boom)
    assert eth_canopy_heights(np.array([12.7]), np.array([47.2])) is None


def test_sun_area_bytes(tmp_path):
    out = build(write_routes(tmp_path), {"Here": [LAT, LON]}, tmp_path / "sun.bin", flat, tz_of=lambda la, lo: "UTC")
    data = out.read_bytes()
    d = read_directory(data)
    sizes = sun_area_bytes(out)
    assert list(sizes) == ["Here"]
    (dir_len,) = struct.unpack_from("<I", data, 8)
    assert sizes["Here"] == 12 + dir_len + d["resorts"][0]["length"]


def test_synthetic_dem_is_finite_and_ridged():
    lon, lat = np.meshgrid(np.linspace(LON - 0.1, LON + 0.1, 41), np.linspace(LAT - 0.1, LAT + 0.1, 41))
    z = synthetic_dem(lon, lat)
    assert z.shape == lon.shape and np.isfinite(z).all()
    profile = z[:, 20]
    d = np.diff(profile)
    assert (d > 0).any() and (d < 0).any()
    assert np.array_equal(z, synthetic_dem(lon, lat))


def test_cli_updates_manifest(tmp_path, monkeypatch):
    site = tmp_path / "site"
    (site / "v" / "1").mkdir(parents=True)
    (site / "v" / "1" / "routes.json").write_text(json.dumps(routes_dict()))
    (site / "latest.json").write_text(json.dumps({"version": "1", "routes": "v/1/routes.json"}))
    monkeypatch.setattr(build_sun, "load_resorts", lambda: {"Here": [LAT, LON]})
    monkeypatch.setattr(build_sun, "resort_timezone", lambda la, lo: "UTC")
    build_sun.main([str(site), "--dem", "synthetic", "--no-trees"])
    m = json.loads((site / "latest.json").read_text())
    assert m["sun"] == "v/1/sun.bin" and (site / m["sun"]).exists()
    assert m["routes"] == "v/1/routes.json"


def ridge_dem(lon, lat):
    _, y = FRAME.to_xy(lon, lat)
    return 1800.0 + np.maximum(0.0, 150 * math.tan(math.radians(30)) - math.tan(math.radians(30)) * np.abs(y + 150))


def test_terrain_only_keeps_a_near_ridge_unfiltered():
    # no canopy: the GLO-30 surface already holds the forest, so the near field is the raw grid
    expected = 30.0 * 2  # horizon is quantised in half degrees
    for c in (None, lambda lon, lat: None):
        r = build_resort("R", [LAT, LON], one_edge(), ridge_dem, c, "Europe/Vienna")
        assert (r.horizon[:, 16] >= expected - 2 * 1.5).all()


def test_canopy_never_lowers_a_near_ridge_below_the_raw_terrain():
    r = build_resort("R", [LAT, LON], one_edge(), ridge_dem, lambda lon, lat: np.zeros(np.shape(lon)),
                     "Europe/Vienna")
    assert r.trees is True and (r.horizon[:, 16] >= 30 * 2 - 2 * 1.5).all()


def test_canopy_is_cleared_within_12_m_of_a_run_and_kept_beyond():
    from tools.build_sun import PISTE_CLEAR_M, clear_canopy_near_edges
    from tools.sun_horizon import Grid
    xs = np.arange(-100, 101) * 2.0                      # 400 m square, 2 m cells
    grid = Grid(z=np.full((len(xs), len(xs)), 25.0, dtype=np.float32), x0=-200.0, y0=-200.0, step=2.0)
    cleared = clear_canopy_near_edges(grid, FRAME, [SkiEdge(0, "Hang", line(-150, 0, 150, 0))])
    assert PISTE_CLEAR_M == 12.0
    row = lambda y: int(round((y + 200) / 2.0))
    col = lambda x: int(round((x + 200) / 2.0))
    assert cleared.z[row(0), col(0)] == 0 and cleared.z[row(11), col(40)] == 0 and cleared.z[row(-11), col(-40)] == 0
    assert cleared.z[row(14), col(0)] == 25.0 and cleared.z[row(-16), col(0)] == 25.0
    assert cleared.z[row(0), col(190)] == 25.0           # past the run's end
    assert grid.z.min() == 25.0                          # the input is not modified


def test_canopy_clearing_uses_the_true_distance_on_a_10_m_grid():
    from tools.build_sun import PISTE_CLEAR_M, clear_canopy_near_edges
    from tools.sun_horizon import Grid
    n = 41                                               # 410 m square, 10 m cells, centres at x0 + 10 k
    grid = Grid(z=np.full((n, n), 25.0, dtype=np.float32), x0=-200.0, y0=-200.0, step=10.0)
    # a run 4 m off the row of cell centres y = 0
    cleared = clear_canopy_near_edges(grid, FRAME, [SkiEdge(0, "Hang", line(-150, 4, 150, 4))])
    cx = grid.x0 + np.arange(n) * 10.0
    gx, gy = np.meshgrid(cx, cx)
    d = np.abs(gy - 4.0)                                 # distance to the line, where it lies over the cell
    along = (gx >= -150) & (gx <= 150)
    assert (cleared.z[along & (d <= PISTE_CLEAR_M)] == 0).all()
    assert (cleared.z[(d >= 13) | ~along & (np.hypot(np.maximum(np.abs(gx) - 150, 0), d) >= 13)] == 25.0).all()


def test_canopy_lying_on_the_run_does_not_shade_it():
    def on_the_run(lon, lat):                             # a 25 m canopy strip exactly over the run
        x, y = FRAME.to_xy(lon, lat)
        return np.where((np.abs(y) < 10) & (x > -10) & (x < 110), 25.0, 0.0)

    r = build_resort("R", [LAT, LON], one_edge(), flat, on_the_run, "Europe/Vienna")
    assert r.trees is True and (r.horizon == 0).all()


# --- bucket cache of each resort's block ---

from tools.upload_r2 import LocalClient  # noqa: E402


def _counting(monkeypatch):
    calls = []
    real = build_sun.build_resort

    def counting(name, *a, **k):
        calls.append(name)
        return real(name, *a, **k)
    monkeypatch.setattr(build_sun, "build_resort", counting)
    return calls


def _two_resort_routes(tmp_path, dx=0.0):
    r = routes_dict()
    far = [lonlat(40000, 0 + dx), lonlat(40100, 0)]
    r["geoms"].append(far)
    r["edges"].append([4, 5, 1, 60, 20, 0, 0, 4])
    p = tmp_path / "routes.json"
    p.write_text(json.dumps(r))
    return p


RESORTS = {"Here": [LAT, LON], "There": [lonlat(40000, 0)[1], lonlat(40000, 0)[0]]}


def _build(tmp_path, out, client, routes=None, resorts=RESORTS, canopy=None, **kw):
    return build(routes or _two_resort_routes(tmp_path), resorts, tmp_path / out, flat, canopy,
                 tz_of=lambda la, lo: "UTC", client=client, bucket="b", **kw)


def test_second_build_comes_from_the_cache_with_identical_bytes(tmp_path, monkeypatch, capsys):
    client = LocalClient(tmp_path / "bucket")
    calls = _counting(monkeypatch)
    first = _build(tmp_path, "1.bin", client)
    assert sorted(calls) == ["Here", "There"]
    calls.clear()
    second = _build(tmp_path, "2.bin", client)
    assert calls == []
    assert second.read_bytes() == first.read_bytes()
    assert "sun.bin: 2 resorts, 2 from cache" in capsys.readouterr().out
    plain = build(_two_resort_routes(tmp_path), RESORTS, tmp_path / "3.bin", flat, tz_of=lambda la, lo: "UTC")
    assert plain.read_bytes() == first.read_bytes()


def test_changed_edge_or_point_misses_only_that_resort(tmp_path, monkeypatch):
    client = LocalClient(tmp_path / "bucket")
    calls = _counting(monkeypatch)
    _build(tmp_path, "1.bin", client)
    calls.clear()
    _build(tmp_path, "2.bin", client, routes=_two_resort_routes(tmp_path, dx=5.0))
    assert calls == ["There"]
    calls.clear()
    moved = {**RESORTS, "Here": [LAT + 0.0001, LON]}
    _build(tmp_path, "3.bin", client, routes=_two_resort_routes(tmp_path, dx=5.0), resorts=moved)
    assert calls == ["Here"]


def test_corrupt_cached_object_is_rebuilt_with_a_warning(tmp_path, monkeypatch, capsys):
    client = LocalClient(tmp_path / "bucket")
    first = _build(tmp_path, "1.bin", client)
    keys = sorted((tmp_path / "bucket").rglob("*.bin"))
    keys = [k for k in keys if "sun" in k.parts]
    assert len(keys) == 2
    keys[0].write_bytes(b"\xff\xff junk")
    calls = _counting(monkeypatch)
    second = _build(tmp_path, "2.bin", client)
    assert len(calls) == 1
    assert "unreadable, rebuilding" in capsys.readouterr().err
    assert second.read_bytes() == first.read_bytes()


def test_no_client_caches_nothing(tmp_path, monkeypatch):
    calls = _counting(monkeypatch)
    for i in range(2):
        build(_two_resort_routes(tmp_path), RESORTS, tmp_path / f"{i}.bin", flat, tz_of=lambda la, lo: "UTC")
    assert len(calls) == 4 and not (tmp_path / "bucket").exists()


def test_hard_cap_fallback_result_is_what_is_cached(tmp_path, monkeypatch):
    client = LocalClient(tmp_path / "bucket")
    first = _build(tmp_path, "1.bin", client, hard_cap_bytes=1)
    calls = _counting(monkeypatch)
    second = _build(tmp_path, "2.bin", client, hard_cap_bytes=1)
    assert calls == [] and second.read_bytes() == first.read_bytes()
    assert read_directory(second.read_bytes())["resorts"][0]["spacing"] == 30


def _sun_objects(tmp_path):
    return [k for k in (tmp_path / "bucket").rglob("*.bin") if "sun" in k.parts]


from datetime import date  # noqa: E402

D0 = date(2026, 12, 1)
NO_CANOPY = lambda lon, lat: None  # noqa: E731
GOOD_CANOPY = lambda lon, lat: np.zeros(np.shape(lon))  # noqa: E731


def _stored(tmp_path):
    return [build_sun.unpack_cached(k.read_bytes()) for k in sorted(_sun_objects(tmp_path))]


def test_terrain_only_block_is_stored_with_the_date_and_reused_within_a_week(tmp_path, monkeypatch):
    client = LocalClient(tmp_path / "bucket")
    calls = _counting(monkeypatch)
    first = _build(tmp_path, "1.bin", client, canopy=NO_CANOPY, today=D0)
    assert [i["terrain_only"] for i, _ in _stored(tmp_path)] == ["2026-12-01"] * 2
    calls.clear()
    second = _build(tmp_path, "2.bin", client, canopy=NO_CANOPY, today=date(2026, 12, 7))
    assert calls == [] and second.read_bytes() == first.read_bytes()
    assert b"terrain_only" not in first.read_bytes()


def test_terrain_only_bytes_equal_the_uncached_output(tmp_path):
    client = LocalClient(tmp_path / "bucket")
    cached = _build(tmp_path, "1.bin", client, canopy=NO_CANOPY, today=D0)
    plain = build(_two_resort_routes(tmp_path), RESORTS, tmp_path / "p.bin", flat, NO_CANOPY,
                  tz_of=lambda la, lo: "UTC")
    assert cached.read_bytes() == plain.read_bytes()


def test_terrain_only_block_is_rebuilt_after_a_week_and_becomes_a_trees_block(tmp_path, monkeypatch):
    client = LocalClient(tmp_path / "bucket")
    _build(tmp_path, "1.bin", client, canopy=NO_CANOPY, today=D0)
    calls = _counting(monkeypatch)
    out = _build(tmp_path, "2.bin", client, canopy=GOOD_CANOPY, today=date(2026, 12, 8))
    assert sorted(calls) == ["Here", "There"]
    assert all(r["trees"] for r in read_directory(out.read_bytes())["resorts"])
    assert all("terrain_only" not in i and i["trees"] for i, _ in _stored(tmp_path))


def test_still_terrain_only_after_a_week_gets_a_new_date(tmp_path):
    client = LocalClient(tmp_path / "bucket")
    _build(tmp_path, "1.bin", client, canopy=NO_CANOPY, today=D0)
    _build(tmp_path, "2.bin", client, canopy=NO_CANOPY, today=date(2026, 12, 9))
    assert [i["terrain_only"] for i, _ in _stored(tmp_path)] == ["2026-12-09"] * 2


def test_no_canopy_block_never_satisfies_a_canopy_build(tmp_path, monkeypatch):
    client = LocalClient(tmp_path / "bucket")
    _build(tmp_path, "1.bin", client)  # canopy None: cached
    assert len(_sun_objects(tmp_path)) == 2
    calls = _counting(monkeypatch)
    _build(tmp_path, "2.bin", client, canopy=lambda lon, lat: np.zeros(np.shape(lon)))
    assert sorted(calls) == ["Here", "There"]


def test_cached_info_missing_keys_is_rebuilt(tmp_path, monkeypatch, capsys):
    client = LocalClient(tmp_path / "bucket")
    first = _build(tmp_path, "1.bin", client)
    obj = _sun_objects(tmp_path)[0]
    info, block = build_sun.unpack_cached(obj.read_bytes())
    del info["tz"]
    obj.write_bytes(build_sun.pack_cached(info, block))
    calls = _counting(monkeypatch)
    second = _build(tmp_path, "2.bin", client)
    assert len(calls) == 1 and "unreadable" in capsys.readouterr().err
    assert second.read_bytes() == first.read_bytes()


class _FlakyClient:
    def __init__(self, inner, fail_get=False, fail_put=False):
        self.inner, self.fail_get, self.fail_put = inner, fail_get, fail_put

    def get_object(self, **kw):
        if self.fail_get:
            raise ConnectionError("boom get")
        return self.inner.get_object(**kw)

    def put_object(self, **kw):
        if self.fail_put:
            raise ConnectionError("boom put")
        return self.inner.put_object(**kw)


def test_read_error_is_a_miss_not_a_crash(tmp_path, capsys):
    inner = LocalClient(tmp_path / "bucket")
    first = _build(tmp_path, "1.bin", inner)
    second = _build(tmp_path, "2.bin", _FlakyClient(inner, fail_get=True))
    assert second.read_bytes() == first.read_bytes()
    assert "boom get" in capsys.readouterr().err


def test_write_error_is_a_warning_not_a_crash(tmp_path, capsys):
    inner = LocalClient(tmp_path / "bucket")
    out = _build(tmp_path, "1.bin", _FlakyClient(inner, fail_put=True))
    assert len(read_directory(out.read_bytes())["resorts"]) == 2
    assert "boom put" in capsys.readouterr().err


def _shifted(routes, metres, ahead=0):
    """The same routes with every point of a ski edge moved, and `ahead` lifts listed before the edges."""
    r = json.loads(routes.read_text())
    r["geoms"] = [[[lon, lat + metres / build_sun.M_PER_DEG] for lon, lat in g] for g in r["geoms"]]
    r["edges"] = [r["edges"][0][:2] + [0] + r["edges"][0][3:]] * ahead + r["edges"]
    routes.write_text(json.dumps(r))
    return routes


def test_a_metre_or_other_edge_numbers_do_not_compute_a_resort_again(tmp_path, monkeypatch):
    client = LocalClient(tmp_path / "bucket")
    calls = _counting(monkeypatch)
    first = _build(tmp_path, "1.bin", client).read_bytes()
    calls.clear()
    moved = _build(tmp_path, "2.bin", client, routes=_shifted(_two_resort_routes(tmp_path), 1.2, ahead=3)).read_bytes()
    assert calls == []
    for a, b in zip(read_directory(first)["resorts"], read_directory(moved)["resorts"]):
        old, new = read_block(first, a), read_block(moved, b)
        assert [(i + 3, *rest) for i, *rest in old.edges] == [tuple(e) for e in new.edges]
        assert np.array_equal(old.horizon, new.horizon)
        assert set(a) == set(b) and "made_of" not in b


def test_small_moves_do_not_add_up(tmp_path, monkeypatch):
    client = LocalClient(tmp_path / "bucket")
    _build(tmp_path, "0.bin", client)
    calls = _counting(monkeypatch)
    _build(tmp_path, "1.bin", client, routes=_shifted(_two_resort_routes(tmp_path), 1.2))
    assert calls == []
    _build(tmp_path, "2.bin", client, routes=_shifted(_two_resort_routes(tmp_path), 2.4))
    assert sorted(calls) == ["Here", "There"]


def test_a_renamed_or_new_edge_computes_its_resort_again(tmp_path, monkeypatch):
    client = LocalClient(tmp_path / "bucket")
    _build(tmp_path, "0.bin", client)
    calls = _counting(monkeypatch)
    r = json.loads(_two_resort_routes(tmp_path).read_text())
    r["edges"].append(r["edges"][-1])
    (tmp_path / "more.json").write_text(json.dumps(r))
    _build(tmp_path, "1.bin", client, routes=tmp_path / "more.json")
    assert calls == ["There"]


def test_recorded_areas_far_from_the_archive_get_a_block_of_their_own():
    archive = {"Kaprun": [47.17, 12.68]}
    recorded = [{"id": "c", "name": "Hochkar", "lat": 47.72, "lon": 14.92},
                {"id": "b", "name": "Beside Kaprun", "lat": 47.22, "lon": 12.68},      # 5.6 km: Kaprun's block holds it
                {"id": "a", "name": "Beside Hochkar", "lat": 47.75, "lon": 14.92},     # 3 km from Hochkar: one block
                {"id": "d", "name": "Kaprun", "lat": 46.0, "lon": 7.0},
                {"id": "e", "name": None, "lat": 40.0, "lon": 7.0}]
    points = build_sun.sun_points(archive, recorded)
    assert points == {"Kaprun": [47.17, 12.68], "Beside Hochkar": [47.75, 14.92], "Kaprun 2": [46.0, 7.0]}
    assert build_sun.sun_points(archive, recorded[::-1]) == points  # whatever order they come in
    assert archive == {"Kaprun": [47.17, 12.68]}
