import gzip
import json
import threading
import time
from datetime import date

import numpy as np
import pytest

import tools.europe_sun as eu
from tests.sun_fixture import small_resorts
from tools.europe_sun import (build_eu_sun, edges_by_area, pack_cached, unique_names, unpack_cached)
from tools.sun_format import encode_block, read_block, read_directory, write_sun, write_sun_blocks
from tools.sun_horizon import DIRS
from tools.upload_r2 import LocalClient, r2_client


def entry_of(r):
    return {"name": r.name, "lat": float(r.lat), "lon": float(r.lon), "elev": int(r.elev), "tz": r.tz,
            "trees": bool(r.trees), "bbox": [float(v) for v in r.bbox], "spacing": int(r.spacing),
            "samples": len(r.lons)}


def test_write_sun_blocks_matches_write_sun(tmp_path):
    resorts = small_resorts()
    a = write_sun(tmp_path / "a.bin", resorts).read_bytes()
    entries = [(entry_of(r), gzip.compress(encode_block(r), 9, mtime=0)) for r in resorts]
    b = write_sun_blocks(tmp_path / "b.bin", entries).read_bytes()
    assert a == b


def test_pack_roundtrip():
    info = {"lat": 47.1, "tz": "Europe/Vienna", "samples": 3}
    assert unpack_cached(pack_cached(info, b"\x1f\x8bxyz")) == (info, b"\x1f\x8bxyz")
    assert unpack_cached(pack_cached({}, b"")) == ({}, b"")


def test_unique_names_appends_country_then_number():
    areas = [{"id": "a", "name": "Alm", "country": "AT"}, {"id": "b", "name": "Alm", "country": "AT"},
             {"id": "c", "name": "Alm", "country": "CH"}, {"id": "d", "name": None, "country": "IT"},
             {"id": "e", "name": "Solo", "country": "FR"}]
    assert unique_names(areas) == {"a": "Alm (AT)", "b": "Alm (AT) 2", "c": "Alm (CH)",
                                   "d": "Ski area (IT)", "e": "Solo"}


def _runs_file(path, runs):
    with open(path, "w", encoding="utf-8") as f:
        for rid, area, name, coords in runs:
            f.write(json.dumps({"type": "Feature", "properties": {"id": rid, "name": name, "area": area},
                                "geometry": {"type": "LineString", "coordinates": coords}}) + "\n")
    return path


def test_edges_by_area_groups_runs_in_file_order(tmp_path):
    p = _runs_file(tmp_path / "r.geojsonl", [
        ("r1", "A", "One", [[10.0, 47.0], [10.001, 47.001]]),
        ("r2", "B", None, [[11.0, 46.0], [11.001, 46.001]]),
        ("r3", "A", "Three", [[10.002, 47.002], [10.003, 47.003]]),
        ("r4", None, "Loose", [[9.0, 45.0], [9.001, 45.001]]),
    ])
    got = edges_by_area(p)
    assert set(got) == {"A", "B"}
    assert [(e.index, e.name) for e in got["A"]] == [(0, "One"), (2, "Three")]
    assert got["A"][0].coords == [(10.0, 47.0), (10.001, 47.001)]
    assert [(e.index, e.name) for e in got["B"]] == [(1, None)]


AREAS = [
    {"id": "A", "name": "Alm", "lon": 10.0, "lat": 47.0, "elev": 1500, "country": "AT"},
    {"id": "B", "name": "Berg", "lon": 11.0, "lat": 46.0, "elev": None, "country": "IT"},
    {"id": "C", "name": "Col", "lon": 6.0, "lat": 45.0, "elev": 2000, "country": "FR"},
]


def _setup(tmp_path):
    runs = _runs_file(tmp_path / "r.geojsonl", [
        ("r1", "A", "One", [[10.0, 47.0], [10.001, 47.001]]),
        ("r2", "B", "Two", [[11.0, 46.0], [11.001, 46.001]]),
        ("r3", "B", "Three", [[11.002, 46.0], [11.003, 46.001]]),
        ("r4", "C", "Four", [[6.0, 45.0], [6.001, 45.001]]),
    ])
    return runs, LocalClient(tmp_path / "bucket")


def _fake_builder(calls):
    template = small_resorts()[0]

    def build(name, point, edges, dem, canopy, tz, spacing_m=20.0):
        calls.append((name, list(point), [e.index for e in edges], tz))
        return eu.ResortSun(name=name, lat=point[0], lon=point[1], elev=1234, tz=tz, trees=False, spacing=20,
                            bbox=template.bbox, names=template.names, edges=template.edges,
                            lons=template.lons, lats=template.lats, aspect=template.aspect,
                            horizon=template.horizon)
    return build


def _dir(path):
    data = path.read_bytes()
    return data, read_directory(data)


def tz(lat, lon):
    return f"Zone/{lat:g}"


def test_budget_zero_lists_every_area_with_no_samples(tmp_path, monkeypatch):
    runs, client = _setup(tmp_path)
    calls = []
    monkeypatch.setattr(eu, "build_resort", _fake_builder(calls))
    out = build_eu_sun(AREAS, runs, tmp_path / "sun-eu.bin", client, "b", None, None, budget_s=0, tz_of=tz)
    _, d = _dir(out)
    assert calls == []
    assert [r["name"] for r in d["resorts"]] == ["Alm", "Berg", "Col"]
    assert all(r["length"] == 0 and r["samples"] == 0 for r in d["resorts"])
    assert [r["elev"] for r in d["resorts"]] == [1500, 0, 2000]
    assert [r["tz"] for r in d["resorts"]] == ["Zone/47", "Zone/46", "Zone/45"]
    assert [(r["lat"], r["lon"]) for r in d["resorts"]] == [(47.0, 10.0), (46.0, 11.0), (45.0, 6.0)]


def test_computed_block_is_cached_and_reused(tmp_path, monkeypatch):
    runs, client = _setup(tmp_path)
    calls = []
    monkeypatch.setattr(eu, "build_resort", _fake_builder(calls))
    first = build_eu_sun(AREAS, runs, tmp_path / "1.bin", client, "b", None, None, budget_s=1e9, tz_of=tz)
    # biggest area first (B has two runs), then areas.json order; the point is [lat, lon]
    assert [c[0] for c in calls] == ["Berg", "Alm", "Col"]
    assert calls[0][1] == [46.0, 11.0] and calls[0][2] == [1, 2]
    assert (tmp_path / "bucket" / "europe/sun/v1/A.bin").is_file()
    calls.clear()
    second = build_eu_sun(AREAS, runs, tmp_path / "2.bin", client, "b", None, None, budget_s=1e9, tz_of=tz)
    assert calls == []
    assert first.read_bytes() == second.read_bytes()
    data, d = _dir(second)
    assert all(r["length"] > 0 and r["samples"] == 5 for r in d["resorts"])
    b = read_block(data, d["resorts"][1])
    assert b.name == "Berg" and b.elev == 1234 and len(b.lons) == 5


def test_old_version_object_is_ignored(tmp_path, monkeypatch):
    runs, client = _setup(tmp_path)
    junk = pack_cached({"lat": 0, "lon": 0, "elev": 9, "tz": "X", "trees": False, "bbox": [0, 0, 1, 1],
                        "spacing": 20, "samples": 99}, b"not a gzip block")
    client.put_object(Bucket="b", Key="europe/sun/v0/A.bin", Body=junk)
    calls = []
    monkeypatch.setattr(eu, "build_resort", _fake_builder(calls))
    out = build_eu_sun(AREAS, runs, tmp_path / "s.bin", client, "b", None, None, budget_s=1e9, tz_of=tz)
    assert "Alm" in [c[0] for c in calls]
    _, d = _dir(out)
    assert d["resorts"][0]["samples"] == 5


def test_budget_stops_between_areas(tmp_path, monkeypatch):
    runs, client = _setup(tmp_path)
    calls = []
    monkeypatch.setattr(eu, "build_resort", _fake_builder(calls))
    ticks = iter([0.0, 0.0, 100.0, 100.0, 100.0, 100.0, 100.0])
    out = build_eu_sun(AREAS, runs, tmp_path / "s.bin", client, "b", None, None, budget_s=10,
                       tz_of=tz, clock=lambda: next(ticks))
    assert [c[0] for c in calls] == ["Berg"]
    _, d = _dir(out)
    assert [r["length"] > 0 for r in d["resorts"]] == [False, True, False]
    assert not (tmp_path / "bucket" / "europe/sun/v1/A.bin").exists()


def test_no_block_is_cached_as_empty_marker(tmp_path, monkeypatch):
    runs, client = _setup(tmp_path)
    calls = []
    monkeypatch.setattr(eu, "build_resort", lambda *a, **k: calls.append(a[0]))
    build_eu_sun(AREAS, runs, tmp_path / "s.bin", client, "b", None, None, budget_s=1e9, tz_of=tz)
    assert len(calls) == 3
    calls.clear()
    out = build_eu_sun(AREAS, runs, tmp_path / "t.bin", client, "b", None, None, budget_s=1e9, tz_of=tz)
    assert calls == []
    _, d = _dir(out)
    assert all(r["length"] == 0 for r in d["resorts"])


def test_budget_zero_still_includes_cached_blocks(tmp_path, monkeypatch):
    runs, client = _setup(tmp_path)
    monkeypatch.setattr(eu, "build_resort", _fake_builder([]))
    first = build_eu_sun(AREAS, runs, tmp_path / "1.bin", client, "b", None, None, budget_s=1e9, tz_of=tz)
    calls = []
    monkeypatch.setattr(eu, "build_resort", _fake_builder(calls))
    second = build_eu_sun(AREAS, runs, tmp_path / "2.bin", client, "b", None, None, budget_s=0, tz_of=tz)
    assert calls == [] and first.read_bytes() == second.read_bytes()


def test_names_are_unique_in_the_directory(tmp_path, monkeypatch):
    runs, client = _setup(tmp_path)
    areas = [dict(a, name="Same", country="AT") for a in AREAS]
    out = build_eu_sun(areas, runs, tmp_path / "s.bin", client, "b", None, None, budget_s=0, tz_of=tz)
    _, d = _dir(out)
    assert [r["name"] for r in d["resorts"]] == ["Same (AT)", "Same (AT) 2", "Same (AT) 3"]


def test_big_area_gets_wider_spacing(tmp_path, monkeypatch):
    # 400 km of runs at 20 m would be ~20,000 samples (over the 500 kB block cap): spacing widens to 25 m
    long_run = [[10.0 + i * 0.01, 47.0] for i in range(530)]  # ~400 km along 47 N
    runs = _runs_file(tmp_path / "r.geojsonl", [("r1", "A", "Long", long_run),
                                               ("r2", "B", "Short", [[11.0, 46.0], [11.001, 46.001]])])
    seen = {}
    monkeypatch.setattr(eu, "build_resort", lambda name, point, edges, dem, canopy, tz, spacing_m=20.0:
                        seen.__setitem__(name, spacing_m))
    build_eu_sun(AREAS[:2], runs, tmp_path / "s.bin", LocalClient(tmp_path / "bk"), "b", None, None,
                 budget_s=1e9, tz_of=tz)
    assert seen["Berg"] == 20.0
    assert 24.0 < seen["Alm"] < 26.0


def test_unique_names_never_reuse_a_given_name():
    areas = [{"id": "1", "name": "Alm 2", "country": None}, {"id": "2", "name": "Alm", "country": None},
             {"id": "3", "name": "Alm", "country": None}]
    got = unique_names(areas)
    assert len(set(got.values())) == 3
    assert got["1"] == "Alm 2" and got["2"] == "Alm"


TODAY = date(2026, 12, 19)


def _none_for(calls, failing):
    ok = _fake_builder(calls)

    def build(name, *a, **k):
        r = ok(name, *a, **k)
        return None if name in failing else r
    return build


def test_failed_block_is_marked_with_its_date(tmp_path, monkeypatch):
    runs, client = _setup(tmp_path)
    monkeypatch.setattr(eu, "build_resort", _none_for([], {"Alm"}))
    build_eu_sun(AREAS, runs, tmp_path / "s.bin", client, "b", None, None, budget_s=1e9, tz_of=tz, today=TODAY)
    data = (tmp_path / "bucket" / "europe/sun/v1/A.bin").read_bytes()
    assert unpack_cached(data) == ({"failed": "2026-12-19"}, b"")


def test_failed_block_is_not_retried_within_seven_days(tmp_path, monkeypatch):
    runs, client = _setup(tmp_path)
    monkeypatch.setattr(eu, "build_resort", _none_for([], {"Alm"}))
    build_eu_sun(AREAS, runs, tmp_path / "1.bin", client, "b", None, None, budget_s=1e9, tz_of=tz, today=TODAY)
    calls = []
    monkeypatch.setattr(eu, "build_resort", _fake_builder(calls))
    out = build_eu_sun(AREAS, runs, tmp_path / "2.bin", client, "b", None, None, budget_s=1e9, tz_of=tz,
                       today=date(2026, 12, 25))
    assert calls == []
    _, d = _dir(out)
    assert d["resorts"][0]["name"] == "Alm" and d["resorts"][0]["length"] == 0
    out = build_eu_sun(AREAS, runs, tmp_path / "3.bin", client, "b", None, None, budget_s=1e9, tz_of=tz,
                       today=date(2026, 12, 26))
    assert [c[0] for c in calls] == ["Alm"]
    _, d = _dir(out)
    assert d["resorts"][0]["length"] > 0
    info, block = unpack_cached((tmp_path / "bucket" / "europe/sun/v1/A.bin").read_bytes())
    assert block and "failed" not in info


def test_old_undated_marker_is_retried(tmp_path, monkeypatch):
    runs, client = _setup(tmp_path)
    client.put_object(Bucket="b", Key="europe/sun/v1/A.bin", Body=pack_cached({}, b""))
    calls = []
    monkeypatch.setattr(eu, "build_resort", _fake_builder(calls))
    build_eu_sun(AREAS, runs, tmp_path / "s.bin", client, "b", None, None, budget_s=1e9, tz_of=tz, today=TODAY)
    assert [c[0] for c in calls].count("Alm") == 1


def test_a_raising_builder_marks_that_area_and_continues(tmp_path, monkeypatch, capsys):
    runs, client = _setup(tmp_path)
    calls = []
    ok = _fake_builder(calls)

    def build(name, *a, **k):
        if name == "Alm":
            raise RuntimeError("boom")
        return ok(name, *a, **k)
    monkeypatch.setattr(eu, "build_resort", build)
    out = build_eu_sun(AREAS, runs, tmp_path / "s.bin", client, "b", None, None, budget_s=1e9, tz_of=tz, today=TODAY)
    assert unpack_cached((tmp_path / "bucket" / "europe/sun/v1/A.bin").read_bytes()) == ({"failed": "2026-12-19"}, b"")
    assert [c[0] for c in calls] == ["Berg", "Col"]
    _, d = _dir(out)
    assert [r["length"] > 0 for r in d["resorts"]] == [False, True, True]
    assert "warning: sun block for Alm failed" in capsys.readouterr().err


def test_retry_counts_against_the_budget(tmp_path, monkeypatch):
    runs, client = _setup(tmp_path)
    for k in "ABC":
        client.put_object(Bucket="b", Key=f"europe/sun/v1/{k}.bin", Body=pack_cached({"failed": "2026-12-01"}, b""))
    calls = []
    monkeypatch.setattr(eu, "build_resort", _fake_builder(calls))
    ticks = iter([0.0, 0.0, 100.0, 100.0, 100.0, 100.0, 100.0])
    build_eu_sun(AREAS, runs, tmp_path / "s.bin", client, "b", None, None, budget_s=10, tz_of=tz,
                 clock=lambda: next(ticks), today=TODAY)
    assert [c[0] for c in calls] == ["Berg"]


def _order(tmp_path, monkeypatch, priority, budget_s=1e9, failing=(), progress=None):
    runs, client = _setup(tmp_path)
    calls = []
    monkeypatch.setattr(eu, "build_resort", _none_for(calls, set(failing)))
    build_eu_sun(AREAS, runs, tmp_path / "s.bin", client, "b", None, None, budget_s=budget_s, tz_of=tz,
                 today=TODAY, priority=priority, progress=progress)
    return [c[0] for c in calls]


def test_default_order_is_largest_area_first(tmp_path, monkeypatch):
    assert _order(tmp_path, monkeypatch, ()) == ["Berg", "Alm", "Col"]


def test_priority_areas_are_built_first_in_list_order(tmp_path, monkeypatch):
    assert _order(tmp_path, monkeypatch, ["C", "A"]) == ["Col", "Alm", "Berg"]


def test_unknown_or_runless_priority_ids_change_nothing(tmp_path, monkeypatch):
    assert _order(tmp_path, monkeypatch, ["ZZZ"]) == ["Berg", "Alm", "Col"]
    (tmp_path / "again").mkdir()
    assert _order(tmp_path / "again", monkeypatch, ["ZZZ", "ZZZ", "B", "B"]) == ["Berg", "Alm", "Col"]


def test_progress_records_done_and_failed(tmp_path, monkeypatch):
    progress = {}
    _order(tmp_path, monkeypatch, [], failing={"Col"}, progress=progress)
    assert progress["sun"] == {"A": "done", "B": "done", "C": "failed"}


def test_progress_leaves_out_areas_not_yet_built(tmp_path, monkeypatch):
    progress = {}
    assert _order(tmp_path, monkeypatch, ["C"], budget_s=0, progress=progress) == []
    assert progress["sun"] == {}


def test_progress_counts_cached_blocks_and_fresh_failures(tmp_path, monkeypatch):
    runs, client = _setup(tmp_path)
    client.put_object(Bucket="b", Key="europe/sun/v1/A.bin", Body=pack_cached({"failed": "2026-12-18"}, b""))
    monkeypatch.setattr(eu, "build_resort", _fake_builder([]))
    progress = {}
    build_eu_sun(AREAS, runs, tmp_path / "s.bin", client, "b", None, None, budget_s=1e9, tz_of=tz, today=TODAY,
                 progress=progress)
    assert progress["sun"] == {"A": "failed", "B": "done", "C": "done"}


def _raising(calls, raising):
    ok = _fake_builder(calls)

    def build(name, *a, **k):
        attempts.append(name)
        if name in raising:
            raise RuntimeError("terrain model down")
        return ok(name, *a, **k)
    attempts: list = []
    return build, attempts


def _marker(tmp_path, aid):
    return (tmp_path / "bucket" / f"europe/sun/v1/{aid}.bin")


def test_three_consecutive_raises_stop_the_stage_without_marking_the_third(tmp_path, monkeypatch, capsys):
    runs, client = _setup(tmp_path)
    build, attempts = _raising([], {"Alm", "Berg", "Col"})
    monkeypatch.setattr(eu, "build_resort", build)
    build_eu_sun(AREAS, runs, tmp_path / "s.bin", client, "b", None, None, budget_s=1e9, tz_of=tz, today=TODAY)
    assert len(attempts) == 3
    marked = [aid for aid in "ABC" if _marker(tmp_path, aid).exists()]
    assert len(marked) == 2
    unmarked = [aid for aid in "ABC" if aid not in marked]
    assert len(unmarked) == 1
    assert "terrain model" in capsys.readouterr().out


def test_a_success_resets_the_consecutive_raise_count(tmp_path, monkeypatch):
    runs, client = _setup(tmp_path)
    # build order is B (two runs), then A, then C: raise, succeed, raise
    build, attempts = _raising([], {"Berg", "Col"})
    monkeypatch.setattr(eu, "build_resort", build)
    build_eu_sun(AREAS, runs, tmp_path / "s.bin", client, "b", None, None, budget_s=1e9, tz_of=tz, today=TODAY)
    assert len(attempts) == 3
    for aid, failed in (("A", False), ("B", True), ("C", True)):
        info, block = unpack_cached(_marker(tmp_path, aid).read_bytes())
        assert (block == b"") == failed


def _objects(tmp_path):
    return {k.stem: unpack_cached(k.read_bytes()) for k in (tmp_path / "bucket" / "europe/sun/v1").glob("*.bin")}


def _eu(tmp_path, name, runs, client, canopy, today, **kw):
    return build_eu_sun(AREAS, runs, tmp_path / name, client, "b", None, canopy, budget_s=kw.pop("budget_s", 1e9),
                        tz_of=tz, today=today, **kw)


def test_terrain_only_block_is_dated_hidden_from_the_directory_and_reused_for_a_week(tmp_path, monkeypatch):
    runs, client = _setup(tmp_path)
    calls = []
    monkeypatch.setattr(eu, "build_resort", _fake_builder(calls))  # builds trees=False
    gone = lambda lon, lat: None  # noqa: E731
    out = _eu(tmp_path, "1.bin", runs, client, gone, date(2026, 12, 1))
    assert all(i["terrain_only"] == "2026-12-01" for i, _ in _objects(tmp_path).values())
    assert b"terrain_only" not in out.read_bytes()
    _, d = _dir(out)
    assert all(r["length"] > 0 for r in d["resorts"])
    calls.clear()
    again = _eu(tmp_path, "2.bin", runs, client, gone, date(2026, 12, 7))
    assert calls == [] and again.read_bytes() == out.read_bytes()
    plain = build_eu_sun(AREAS, runs, tmp_path / "p.bin", LocalClient(tmp_path / "other"), "b", None, gone,
                         budget_s=1e9, tz_of=tz, today=date(2026, 12, 1))
    assert plain.read_bytes() == out.read_bytes()


def test_terrain_only_block_is_retried_after_a_week(tmp_path, monkeypatch):
    runs, client = _setup(tmp_path)
    calls = []
    monkeypatch.setattr(eu, "build_resort", _fake_builder(calls))
    gone = lambda lon, lat: None  # noqa: E731
    _eu(tmp_path, "1.bin", runs, client, gone, date(2026, 12, 1))
    calls.clear()
    _eu(tmp_path, "2.bin", runs, client, gone, date(2026, 12, 8))
    assert len(calls) == 3
    assert all(i["terrain_only"] == "2026-12-08" for i, _ in _objects(tmp_path).values())


def test_stale_terrain_only_block_is_kept_when_the_budget_is_out(tmp_path, monkeypatch):
    runs, client = _setup(tmp_path)
    calls = []
    monkeypatch.setattr(eu, "build_resort", _fake_builder(calls))
    gone = lambda lon, lat: None  # noqa: E731
    _eu(tmp_path, "1.bin", runs, client, gone, date(2026, 12, 1))
    calls.clear()
    out = _eu(tmp_path, "2.bin", runs, client, gone, date(2026, 12, 20), budget_s=0)
    assert calls == []
    assert all(r["length"] > 0 for r in _dir(out)[1]["resorts"])
    assert b"terrain_only" not in out.read_bytes()


def _always_raising(calls):
    def build(name, point, edges, dem, canopy, tz, spacing_m=20.0):
        calls.append(name)
        raise OSError("terrain model unreachable")
    return build


def test_a_failed_retry_keeps_the_terrain_only_block(tmp_path, monkeypatch):
    # the week is up but the retry fails: the old block still serves, and is not overwritten by a failed marker
    runs, client = _setup(tmp_path)
    gone = lambda lon, lat: None  # noqa: E731
    monkeypatch.setattr(eu, "build_resort", _fake_builder([]))
    _eu(tmp_path, "1.bin", runs, client, gone, date(2026, 12, 1))
    calls = []
    monkeypatch.setattr(eu, "build_resort", _always_raising(calls))
    out = _eu(tmp_path, "2.bin", runs, client, gone, date(2026, 12, 20))
    assert calls  # retried
    assert all(r["length"] > 0 for r in _dir(out)[1]["resorts"])  # every area kept its block, also after the stop
    assert b"terrain_only" not in out.read_bytes()
    for aid in ("A", "B", "C"):
        info, block = unpack_cached(client.get_object(Bucket="b", Key=f"{eu.CACHE_PREFIX}{aid}.bin")["Body"].read())
        assert block and info["terrain_only"] == "2026-12-01" and "failed" not in info


class Wrapped:
    """A LocalClient whose reads do `before(area id)` first."""
    def __init__(self, inner, before):
        self.inner, self.before = inner, before

    def get_object(self, Bucket, Key):
        self.before(Key.rsplit("/", 1)[1].removesuffix(".bin"))
        return self.inner.get_object(Bucket=Bucket, Key=Key)

    def put_object(self, **kw):
        self.inner.put_object(**kw)


def test_the_cached_blocks_are_read_side_by_side(tmp_path, monkeypatch):
    runs, client = _setup(tmp_path)
    monkeypatch.setattr(eu, "build_resort", _fake_builder([]))
    together = threading.Barrier(3, timeout=5)  # read one after another, the first waits here in vain
    build_eu_sun(AREAS, runs, tmp_path / "o.bin", Wrapped(client, lambda aid: together.wait()), "b", None, None,
                 budget_s=1e9, tz_of=tz)


def test_the_budget_starts_once_the_cached_blocks_are_read(tmp_path, monkeypatch):
    runs, client = _setup(tmp_path)
    calls, now = [], [0.0]
    monkeypatch.setattr(eu, "build_resort", _fake_builder(calls))

    def slow(aid):
        now[0] += 100.0

    build_eu_sun(AREAS, runs, tmp_path / "o.bin", Wrapped(client, slow), "b", None, None, budget_s=60, tz_of=tz,
                 clock=lambda: now[0])
    assert len(calls) == 3


def test_reading_side_by_side_changes_no_byte(tmp_path, monkeypatch):
    """A young terrain-only block, a stale one, a fresh failure, an old one, an unreadable block, a good one and
    missing ones, read in any order."""
    areas_ = [{"id": f"a{i}", "name": f"N{i}", "lon": 10.0 + i, "lat": 47.0, "elev": 1000, "country": "AT"}
              for i in range(9)]
    runs = _runs_file(tmp_path / "r.geojsonl", [(f"r{i}", f"a{i}", "One", [[10.0 + i, 47.0], [10.001 + i, 47.001]])
                                                for i in range(9)])
    info = {"lat": 47.0, "lon": 10.0, "elev": 1, "tz": "Z", "trees": False, "bbox": [0, 0, 1, 1], "spacing": 20,
            "samples": 1}
    block = gzip.compress(b"cached", mtime=0)
    objects = {"a0": pack_cached(info, block), "a1": pack_cached({**info, "terrain_only": "2026-12-05"}, block),
               "a2": pack_cached({**info, "terrain_only": "2026-11-01"}, block),
               "a3": pack_cached({"failed": "2026-12-05"}, b""), "a4": pack_cached({"failed": "2026-11-01"}, b""),
               "a5": b"junk"}
    template = _fake_builder([])
    monkeypatch.setattr(eu, "build_resort", lambda name, *a, **k: None if name == "N6" else template(name, *a, **k))

    def built(workers):
        monkeypatch.setattr(eu, "READ_WORKERS", workers, raising=False)
        client = LocalClient(tmp_path / f"bucket{workers}")
        for aid, body in objects.items():
            client.put_object(Bucket="b", Key=f"europe/sun/v1/{aid}.bin", Body=body)
        late = Wrapped(client, lambda aid: time.sleep(0.01 * (9 - int(aid[1:]))))  # last asked, first back
        out = build_eu_sun(areas_, runs, tmp_path / f"{workers}.bin", late, "b", None, lambda lon, lat: None,
                           budget_s=1e9, tz_of=tz, today=date(2026, 12, 6))
        return out.read_bytes(), _objects_of(client.root)

    assert built(16) == built(1)


def _objects_of(root):
    return {p.name: p.read_bytes() for p in root.rglob("*.bin")}


def test_a_bad_read_fails_the_stage_at_its_area(tmp_path, monkeypatch):
    """What was computed before that area is stored; nothing after it is."""
    runs, client = _setup(tmp_path)
    calls = []
    monkeypatch.setattr(eu, "build_resort", _fake_builder(calls))

    def bad(aid):
        if aid == "A":  # the second area of the order: B, A, C
            raise ConnectionError("broken")

    with pytest.raises(ConnectionError, match="broken"):
        build_eu_sun(AREAS, runs, tmp_path / "o.bin", Wrapped(client, bad), "b", None, None, budget_s=1e9, tz_of=tz)
    assert [c[0] for c in calls] == ["Berg"]
    assert set(_objects(tmp_path)) == {"B"}


def test_the_r2_client_has_a_connection_for_every_reader(monkeypatch):
    """With fewer, urllib3 warns into the public log, naming the endpoint."""
    pytest.importorskip("boto3")
    for name in ("R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"):
        monkeypatch.setenv(name, "x")
    assert r2_client().meta.config.max_pool_connections >= eu.READ_WORKERS


def _longer(tmp_path, times):
    """The runs of _setup, with area A's repeated beside themselves."""
    lines = (tmp_path / "r.geojsonl").read_text().splitlines()
    of_a = [x for x in lines if json.loads(x)["properties"]["area"] == "A"]
    out = tmp_path / "longer.geojsonl"
    out.write_text("\n".join(lines + of_a * times) + "\n")
    return out


def _cached_info(client, aid):
    return unpack_cached(client.get_object(Bucket="b", Key=f"{eu.CACHE_PREFIX}{aid}.bin")["Body"].read())


def test_an_area_with_many_more_runs_is_computed_again(tmp_path, monkeypatch):
    runs, client = _setup(tmp_path)
    calls = []
    monkeypatch.setattr(eu, "build_resort", _fake_builder(calls))
    day = date(2026, 12, 1)
    out = _eu(tmp_path, "1.bin", runs, client, None, day)
    assert b"metres" not in out.read_bytes()
    calls.clear()
    _eu(tmp_path, "2.bin", runs, client, None, day)
    assert calls == []
    before = out.read_bytes()
    kept = _eu(tmp_path, "3.bin", _longer(tmp_path, 1), client, None, day, budget_s=0)
    assert calls == [] and [r["length"] for r in _dir(kept)[1]["resorts"]] == [r["length"] for r in _dir(out)[1]["resorts"]]
    _eu(tmp_path, "4.bin", _longer(tmp_path, 1), client, None, day)
    assert len(calls) == 1
    calls.clear()
    _eu(tmp_path, "5.bin", _longer(tmp_path, 1), client, None, day)
    assert calls == [] and before


def test_a_block_from_before_the_runs_were_counted_is_judged_by_its_samples(tmp_path, monkeypatch):
    """Until 23 December the recorded slopes were left out of an area's runs: Kreischberg had 6 % of its own."""
    runs, client = _setup(tmp_path)
    calls = []
    monkeypatch.setattr(eu, "build_resort", _fake_builder(calls))
    day = date(2026, 12, 1)
    _eu(tmp_path, "1.bin", runs, client, None, day)
    metres = eu.run_metres(edges_by_area(runs)["A"])
    for share, again in ((1.0, 0), (0.3, 1)):
        info, block = _cached_info(client, "A")
        info.pop("metres", None)
        client.put_object(Bucket="b", Key=f"{eu.CACHE_PREFIX}A.bin",
                          Body=pack_cached({**info, "samples": int(metres * share / info["spacing"]) + 1}, block))
        calls.clear()
        _eu(tmp_path, "2.bin", runs, client, None, day)
        assert len(calls) == again, share
