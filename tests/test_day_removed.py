"""day/removed.py: what the cleaning took off a day, why, and putting a part back in the studio."""
import json
import os
import sys

import pytest

from day.clean import clean_day
from day.edits import apply_edits
from day.gpx import parse_gpx, plain_gpx
from day.reclean import reclean
from day.removed import compare, much_lost, uncovered, with_span
from day.slopes import in_cell
from day.store import DayStore, StoreError

FIXDIR = os.path.join(os.path.dirname(__file__), "fixtures", "day")
sys.path.insert(0, FIXDIR)
from make_fixtures import FLAT, track  # noqa: E402


def load(name):
    with open(os.path.join(FIXDIR, name + ".json")) as f:
        fx = json.load(f)
    cell = bytes.fromhex(fx.get("slopes", ""))
    return fx["segments"], fx.get("resorts"), (lambda p: in_cell(cell, p[0], p[1])) if cell else None


def slow_day():
    """A run, a lift, then a slope of 100 m walked down at 1 m/s between two skied ones; open at both ends."""
    legs = [(1000.0, 200.0, 12.0), (40.0, 0.0, FLAT), (1000.0, -200.0, 4.0), (40.0, 0.0, FLAT),
            (900.0, 180.0, 12.0), (700.0, 100.0, 1.0), (900.0, 180.0, 12.0)]
    return [track(legs)]


def anywhere(_p):
    return True


@pytest.mark.parametrize("name", sorted(f[:-5] for f in os.listdir(FIXDIR) if f.endswith(".json")))
def test_the_runs_are_those_of_the_cleaning(name):
    segments, resorts, on_slope = load(name)
    try:
        want = clean_day(segments, resorts, on_slope)
    except Exception as e:
        with pytest.raises(type(e)):
            compare(segments, resorts, on_slope)
        return
    got, info = compare(segments, resorts, on_slope)
    assert {k: got[k] for k in want} == want
    for r in info["removed"]:
        assert r["span"][0] < r["span"][1] and len(r["points"]) >= 2 and r["m"] >= 0


def test_reasons_and_numbers():
    result, info = compare(slow_day(), None, anywhere)
    assert [r["why"] for r in info["removed"]] == ["lift", "slow"]
    lift, slow = info["removed"]
    assert -205 < lift["drop"] < -190 and 85 < slow["drop"] < 105 and 600 < slow["m"] < 720
    assert not info["private"]
    recorded, lost, kept = result["numbers"]
    assert 4400 < recorded < 4700 and lost == pytest.approx(slow["drop"], abs=3) and 540 < kept < 575
    assert much_lost(result["numbers"])
    assert not much_lost([20000, 59, 10]) and not much_lost([20000, 100, 900]) and not much_lost(None)


def test_a_short_run_and_a_road_say_so():
    legs = [(1000.0, 200.0, 12.0), (1000.0, -200.0, 4.0), (120.0, 20.0, 8.0), (1000.0, -200.0, 4.0), (1500.0, 300.0, 12.0)]
    assert [r["why"] for r in compare([track(legs)], None, anywhere)[1]["removed"]] == ["lift", "short", "lift"]


def test_nothing_near_a_private_end_is_told():
    segments, resorts, on_slope = load("lift_and_runs")
    info = compare(segments, [["Elsewhere", 46.0, 10.0]], on_slope)[1]
    assert info["private"]
    from day.clean import TRIM_M, _dist
    ends = [segments[0][0], segments[0][-1]]
    assert info["removed"] and all(_dist(p, e) >= TRIM_M - 1 for r in info["removed"] for p in r["points"] for e in ends)
    # a span over the whole day brings nothing of the ends back
    whole = compare(segments, [["Elsewhere", 46.0, 10.0]], on_slope, [[0, 100000]])[0]
    assert len(whole["parts"]) == 1
    assert all(_dist(p, e) >= TRIM_M - 1 for p in whole["parts"][0]["points"] for e in ends)


def test_a_jump_beside_a_run_is_told_and_comes_back():
    pts = slow_day()[0]
    k = 20
    pts[k] = [pts[k][0] + 0.004, *pts[k][1:]]  # 440 m aside: a GPS error
    result, info = compare([pts], None, anywhere)
    jump = next(r for r in info["removed"] if r["why"] == "jump")
    assert len(jump["points"]) == 3 and result["dropped_jumps"] == 1
    back = compare([pts], None, anywhere, [jump["span"]])
    assert back[0]["dropped_jumps"] == 0 and not any(r["why"] == "jump" for r in back[1]["removed"])


def test_with_span_joins():
    assert with_span([[0, 5], [10, 20]], [5, 7]) == [[0, 7], [10, 20]]
    assert with_span([], [1, 2]) == [[1, 2]]


def test_uncovered_opens_trims_and_cuts():
    pieces, times = [list(range(5)), list(range(5))], [0, 10, 20, 30, 40, 50, 60, 70, 80, 90]
    edits = {"keep": [0, 3], "cuts": [[1, 1]]}
    out = uncovered(edits, pieces, times, [70, 90])
    assert out == {"keep": None, "cuts": [[1, 1], [4, 6]]}
    assert uncovered(None, pieces, times, [70, 90]) is None


@pytest.fixture
def store(tmp_path):
    s = DayStore(str(tmp_path / "data"), b"s" * 32, {"boss"}, prune_push=False)
    s.on_slope = anywhere
    yield s
    s.close()


def upload(store):
    data = plain_gpx([[tuple(p) for p in seg] for seg in slow_day()])
    account = store.create_account("1.1.1.1")
    return store.add_upload(account, "1.1.1.1", data, compare(parse_gpx(data), store.resorts, store.on_slope)[0])["id"]


def rows(store, up):
    return store._db.execute("select id, n, points, official, hidden from parts where upload=? order by n", (up,)).fetchall()


def slow_part(store, track):
    return next(r for r in store.removed_parts(track)["removed"] if r["why"] == "slow")


def put_back(store, track):
    return store.track_action("boss", track, "put_back", {"id": track, "action": "put_back", "span": slow_part(store, track)["span"]})


def test_put_back_and_undo(store):
    up = upload(store)
    track_id = "day-" + up
    row = store.track_row(track_id)
    assert row["parts"] == 3 and row["warnings"] == ["cleaned"] and row["recorded"] > 4000 and not row["restored"]
    before = rows(store, up)
    row = put_back(store, track_id)
    assert row["parts"] == 2 and row["warnings"] == [] and row["restored"]
    assert [r["why"] for r in store.removed_parts(track_id)["removed"]] == ["lift"]
    assert reclean(store, store.resorts, on_slope=anywhere, out=lambda *_: None)["reclean"] == 0  # it stays
    store.undo("boss", row["log"])
    assert rows(store, up) == before and not store.track_row(track_id)["restored"]
    assert store.track_row(track_id)["warnings"] == ["cleaned"]


def test_put_back_keeps_flags_and_trims_and_shows_the_part(store):
    up = upload(store)
    track_id = "day-" + up
    store.track_action("boss", track_id, "accept", {})
    lengths = [len(json.loads(r[2])) for r in rows(store, up)]
    first = store.track_action("boss", track_id, "edits", {"edits": {"keep": [5, lengths[0] + lengths[1] - 1], "cuts": []}})
    second = put_back(store, track_id)
    assert all(r[3] == 1 for r in rows(store, up))
    pieces = [json.loads(r[2]) for r in rows(store, up)]
    shown = apply_edits(pieces, second["edits"])
    assert len(shown) == 2 and len(shown[0][1]) == lengths[0] - 5  # the trimmed start stays trimmed
    fall = shown[1][1][0][2] - shown[1][1][-1][2]
    assert 265 < fall < 295  # the second run and the part put back, not the third run that was trimmed off
    with pytest.raises(StoreError) as e:  # its indices are about the runs before the part came back
        store.undo("boss", first["log"])
    assert e.value.code == "changed_since"
    store.undo("boss", second["log"])
    assert store.track_row(track_id)["edits"] == first["edits"]
    store.undo("boss", first["log"])
    assert store.track_row(track_id)["edits"] is None


@pytest.mark.parametrize("span", [None, [1], [5, 5], [9, 3], [-1, 3], ["a", 3], [True, 3], [0, float("nan")], [0, 1e9]])
def test_a_bad_span_is_refused(store, span):
    track_id = "day-" + upload(store)
    with pytest.raises(StoreError) as e:
        store.track_action("boss", track_id, "put_back", {"span": span})
    assert e.value.status == 400


def test_a_span_that_changes_nothing_or_has_no_original_is_refused(store):
    up = upload(store)
    track_id = "day-" + up
    part = json.loads(rows(store, up)[0][2])
    with pytest.raises(StoreError) as e:
        store.track_action("boss", track_id, "put_back", {"span": [1, part[-1][3] - 5]})
    assert e.value.code == "cannot_put_back"
    span = slow_part(store, track_id)["span"]
    store._remove_original(up)
    for run in (lambda: store.removed_parts(track_id), lambda: store.track_action("boss", track_id, "put_back", {"span": span})):
        with pytest.raises(StoreError) as e:
            run()
        assert e.value.code == "no_original"
    assert not store.track_row(track_id)["restored"]


def test_numbers_are_filled_in_for_older_days(store):
    up = upload(store)
    want = store._db.execute("select cleaned from uploads where id=?", (up,)).fetchone()
    with store._db:
        store._db.execute("update uploads set cleaned=null")
    assert store.track_row("day-" + up)["recorded"] is None
    assert store.backfill_numbers() == 1 and store.backfill_numbers() == 0
    assert store._db.execute("select cleaned from uploads where id=?", (up,)).fetchone() == want
