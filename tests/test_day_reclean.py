"""day.reclean: re-clean stored days with the current rules, carrying the editor's work over by time."""
import gzip
import json
import os

import pytest

from day.clean import clean_day
from day.edits import apply_edits
from day.gpx import parse_gpx
from day.reclean import OPEN_ENDS_SINCE, _carry_edits, main as reclean_main, reclean, revert
from day.slopes import in_cell
from day.store import DayStore

FIXDIR = os.path.join(os.path.dirname(__file__), "fixtures", "day")
SECRET = b"s" * 32


def fixture():
    with open(os.path.join(FIXDIR, "resort_base.json")) as f:
        fx = json.load(f)
    with open(os.path.join(FIXDIR, "resort_base.gpx"), "rb") as f:
        return fx["resorts"], f.read()


@pytest.fixture
def resorts():
    return fixture()[0]


@pytest.fixture
def store(tmp_path):
    return DayStore(str(tmp_path / "data"), SECRET, {"owner1"}, prune_push=False)


def add(store, original=None, resorts=None):
    """An upload stored the way the server did before the rule changed: cleaned without resorts."""
    original = original or fixture()[1]
    account = store.create_account("1.1.1.1")
    out = store.add_upload(account, "1.1.1.1", original, clean_day(parse_gpx(original), resorts))
    return account, out["id"]


def parts_of(store, upload):
    return [(r[0], json.loads(r[1]), r[2], r[3]) for r in store._db.execute(
        "select id, points, official, hidden from parts where upload=? order by n", (upload,))]


def dump(store):
    return "\n".join(store._db.iterdump())


def out_lines():
    lines = []
    return lines, lines.append


def test_reclean_restores_runs_on_an_untouched_upload(store, resorts):
    _, up = add(store)
    before = parts_of(store, up)
    lines, out = out_lines()
    got = reclean(store, resorts, out=out)
    after = parts_of(store, up)
    assert got["reclean"] == 1 and got["run"] == 1
    assert len(after) == len(before) == 2
    assert sum(len(p[1]) for p in after) > sum(len(p[1]) for p in before)
    kept = clean_day(parse_gpx(fixture()[1]), resorts)
    assert [p[1] for p in after] == [[list(q) for q in part["points"]] for part in kept["parts"]]
    (n,) = store._db.execute("select points from tracks where id=?", ("day-" + up,)).fetchone()
    assert n == sum(len(p[1]) for p in after)
    log = store._db.execute("select action, target, after from log order by id desc limit 1").fetchone()
    assert log[0] == "reclean" and log[1] == "1" and json.loads(log[2])["reclean"] == 1
    assert "1 re-cleaned" in lines[-1]


def test_reclean_carries_hidden_and_official_flags_by_time_overlap(store, resorts):
    _, up = add(store)
    with store._db:
        store._db.execute("update parts set official=1 where id=?", (up + "-0",))
        store._db.execute("update parts set hidden=1 where id=?", (up + "-1",))
    got = reclean(store, resorts, out=lambda s: None)
    after = parts_of(store, up)
    assert [(p[2], p[3]) for p in after] == [(1, 0), (0, 1)]
    assert got["flags"] == 2


def test_a_new_part_that_overlaps_no_old_part_is_hidden_when_any_old_part_was(store, resorts):
    _, up = add(store)
    with store._db:
        store._db.execute("update parts set official=1, hidden=1 where id=?", (up + "-0",))
        store._db.execute("delete from parts where id=?", (up + "-1",))
    reclean(store, resorts, out=lambda s: None)
    after = parts_of(store, up)
    # fail closed: the new run overlaps nothing, but the day had a hidden run, so it is hidden; official is never invented
    assert [(p[2], p[3]) for p in after] == [(1, 1), (0, 1)]


def test_a_new_part_that_overlaps_no_old_part_keeps_the_defaults_when_nothing_was_hidden(store, resorts):
    _, up = add(store)
    with store._db:
        store._db.execute("delete from parts where id=?", (up + "-1",))
    reclean(store, resorts, out=lambda s: None)
    assert [(p[2], p[3]) for p in parts_of(store, up)] == [(0, 0), (0, 0)]


def test_a_day_the_editor_hid_as_a_whole_stays_hidden(store, resorts):
    _, up = add(store)
    with store._db:
        store._db.execute("update parts set hidden=1 where upload=?", (up,))
        store._db.execute("delete from parts where id=?", (up + "-1",))  # the new run near the base overlaps no old part
    reclean(store, resorts, out=lambda s: None)
    after = parts_of(store, up)
    assert len(after) == 2 and all(p[3] == 1 for p in after)


def abs_times(store, up):
    """The absolute time of every stored point of an upload, parts concatenated: a part's start is found in
    the original by its first point."""
    by_place = {(p[0], p[1]): p[3] for seg in parse_gpx(fixture()[1]) for p in seg}
    return [by_place[(pts[0][0], pts[0][1])] + p[3] for _, pts, _o, _h in parts_of(store, up) for p in pts]


def test_reclean_carries_trims_and_cuts_by_time_and_lists_what_it_drops(store, resorts):
    _, up = add(store)
    old = abs_times(store, up)
    keep, cut = [4, len(old) - 5], [10, 12]
    with store._db:
        store._db.execute("update tracks set edits=? where id=?",
                          (json.dumps({"keep": keep, "cuts": [cut]}, separators=(",", ":")), "day-" + up))
    got = reclean(store, resorts, out=lambda s: None)
    edits = json.loads(store._db.execute("select edits from tracks where id=?", ("day-" + up,)).fetchone()[0])
    new = abs_times(store, up)
    assert len(new) > len(old)
    assert [new[i] for i in edits["keep"]] == [old[i] for i in keep]
    assert [new[i] for i in edits["cuts"][0]] == [old[i] for i in cut]
    assert got["edits"] == 2 and got["listed"] == 0
    assert apply_edits([[0] * len(p[1]) for p in parts_of(store, up)], edits)

    # an edit in a stored part that cannot be found in the original keeps the upload hidden and is listed
    other = DayStore(str(store.path) + "-2", SECRET, {"owner1"}, prune_push=False)
    _, up2 = add(other)
    with other._db:
        pts = json.loads(other._db.execute("select points from parts where id=?", (up2 + "-1",)).fetchone()[0])
        pts[0][0] += 0.5  # a first point the original does not have
        other._db.execute("update parts set points=? where id=?", (json.dumps(pts), up2 + "-1"))
        n0 = len(parts_of(other, up2)[0][1])
        other._db.execute("update tracks set edits=? where id=?",
                          (json.dumps({"keep": None, "cuts": [[n0 + 3, n0 + 5]]}), "day-" + up2))
    lines, out = out_lines()
    got = reclean(other, resorts, out=out)
    assert got["edits"] == 0 and got["listed"] >= 1
    assert any("cannot be placed" in line for line in lines)
    assert json.loads(other._db.execute("select edits from tracks where id=?", ("day-" + up2,)).fetchone()[0])["cuts"] == [[n0 + 3, n0 + 5]]
    assert all(p[3] == 1 for p in parts_of(other, up2))  # fail closed: the unplaceable edit keeps the upload hidden


def test_reclean_moves_a_run_report_to_the_overlapping_new_part(store, resorts):
    account, up = add(store)
    other = store.create_account("2.2.2.2")
    store.report(other, "descent", up + "-1", "gps_error")
    store.report(account, "track", "day-" + up, "wrong_place")
    got = reclean(store, resorts, out=lambda s: None)
    rows = store._db.execute("select account, kind, target, reason from reports order by kind, target").fetchall()
    assert (other, "descent", up + "-1", "gps_error") in rows
    assert (account, "track", "day-" + up, "wrong_place") in rows
    assert got["listed"] == 0

    # a report whose run overlaps no new part stays on the day and is listed
    third = store.create_account("3.3.3.3")
    with store._db:
        pts = json.loads(store._db.execute("select points from parts where id=?", (up + "-1",)).fetchone()[0])
        pts[0][0] += 0.5
        store._db.execute("update parts set points=? where id=?", (json.dumps(pts), up + "-1"))
    store.report(third, "descent", up + "-1", "not_skiing")
    lines, out = out_lines()
    reclean(store, resorts, out=out)
    rows = store._db.execute("select account, kind, target from reports").fetchall()
    assert (third, "track", "day-" + up) in rows
    assert not any(r[1] == "descent" and r[0] == third for r in rows)
    assert any("stays on the whole day" in line for line in lines)


def test_reclean_keeps_checked_state_bin_date_and_resort(store, resorts):
    account, up = add(store)
    with store._db:
        store._db.execute("update tracks set checked=1, state='bin', was='map', date='2026-02-01', resort='Somewhere' "
                          "where id=?", ("day-" + up,))
    before = store._db.execute("select * from uploads").fetchall()
    reclean(store, resorts, out=lambda s: None)
    row = store._db.execute("select checked, state, was, date, resort, source, orig from tracks where id=?",
                            ("day-" + up,)).fetchone()
    assert row == (1, "bin", "map", "2026-02-01", "Somewhere", "day", up)
    assert store._db.execute("select * from uploads").fetchall() == before


def tables(store):
    return {t: store._db.execute(f"select * from {t} order by rowid").fetchall()
            for (t,) in store._db.execute("select name from sqlite_master where type='table' and name != 'log'")}


def test_reclean_revert_restores_the_old_parts_and_edits_exactly(store, resorts):
    account, up = add(store)
    other = store.create_account("2.2.2.2")
    store.report(other, "descent", up + "-1", "gps_error")
    with store._db:
        store._db.execute("update parts set official=1 where id=?", (up + "-0",))
        store._db.execute("update tracks set edits=? where id=?",
                          ('{"keep":[2,40],"cuts":[[10,12]]}', "day-" + up))
    before = tables(store)
    got = reclean(store, resorts, out=lambda s: None)
    assert tables(store)["parts"] != before["parts"]
    assert revert(store, got["run"], out=lambda s: None) == 1
    after = tables(store)
    for name in ("parts", "reports", "fingerprints", "uploads"):
        assert after[name] == before[name], name
    t_before, t_after = before["tracks"][0], after["tracks"][0]
    cols = [c[1] for c in store._db.execute("pragma table_info(tracks)")]
    differs = {c for c, a, b in zip(cols, t_before, t_after) if a != b}
    assert differs <= {"changed"}
    assert store._db.execute("select count(*) from reclean_backup").fetchone()[0] == 0
    assert revert(store, got["run"], out=lambda s: None) == 0


def test_reclean_and_revert_remember_the_parts_they_drop_for_good(store, resorts):
    _, up = add(store)

    def extra(n):  # a part the next rewrite of this day has no counterpart for
        with store._db:
            store._db.execute("insert into parts(id, upload, n, points) select ?, upload, ?, points from parts "
                              "where id=?", (f"{up}-{n}", n, f"{up}-0"))

    def gone():
        return {r[0] for r in store._db.execute("select id from gone_parts")}
    extra(90)
    run = reclean(store, resorts, out=lambda s: None)["run"]
    assert gone() == {f"{up}-90"}
    extra(91)
    revert(store, run, out=lambda s: None)
    assert gone() == {f"{up}-90", f"{up}-91"}
    assert store.export_all()["removed"] == [f"day-{up}-91"]  # 90 is back on the map


def test_reclean_dry_run_changes_nothing(store, resorts):
    _, up = add(store)
    before = dump(store)
    lines, out = out_lines()
    got = reclean(store, resorts, dry_run=True, out=out)
    assert got["reclean"] == 1 and got["run"] is None
    assert dump(store) == before
    assert "(dry run)" in lines[-1] and "1 re-cleaned" in lines[-1]
    assert not os.path.exists(os.path.join(store.path, "reclean.tmp"))


def test_reclean_twice_is_a_no_op(store, resorts):
    _, up = add(store)
    reclean(store, resorts, out=lambda s: None)
    before = dump(store)
    got = reclean(store, resorts, out=lambda s: None)
    assert got["reclean"] == 0 and got["unchanged"] == 1 and got["run"] is None
    assert dump(store) == before


def test_reclean_skips_an_upload_without_its_original(store, resorts):
    _, up = add(store)
    os.remove(store._original_path(up))
    before = dump(store)
    got = reclean(store, resorts, out=lambda s: None)
    assert got["reclean"] == 0 and got["skipped"] == 1
    assert dump(store) == before


def test_command_line_dry_run_and_revert(tmp_path, monkeypatch, capsys):
    data = str(tmp_path / "data")
    monkeypatch.setenv("DAY_SECRET", SECRET.decode())
    s = DayStore(data, SECRET, set(), prune_push=False)
    add(s)
    s.close()
    reclean_main(["--data", data, "--dry-run"])
    assert "(dry run)" in capsys.readouterr().out
    reclean_main(["--data", data, "--revert", "7"])
    assert "no run 7" in capsys.readouterr().out


def test_reclean_and_revert_clear_the_cached_warnings(store, resorts):
    account, up = add(store)
    stale = "update tracks set warn='[\"jump\"]' where id=?"
    warn = lambda: store._db.execute("select warn from tracks where id=?", ("day-" + up,)).fetchone()[0]
    store._db.execute(stale, ("day-" + up,))
    store._db.commit()
    got = reclean(store, resorts, out=lambda s: None)
    assert warn() is None
    store._db.execute(stale, ("day-" + up,))
    store._db.commit()
    assert revert(store, got["run"], out=lambda s: None) == 1
    assert warn() is None


def pts(start_t, n, step=1):
    """n points, t relative to the part start"""
    return [[47.0 + i * 1e-4, 12.0, 2000.0 - i, i * step] for i in range(n)]


def test_a_trim_whose_time_left_the_parts_snaps_inward_to_the_nearest_kept_point():
    # old track: one part from absolute 1000, 101 points (t 1000..1100); trim to old points 10..90 (t 1010..1090)
    old = [pts(1000, 101)]
    # new parts cover 1020..1050 and 1060..1100: neither the trim start nor its end is inside a part
    new = [pts(1020, 31), pts(1060, 41)]
    lines = []
    value, count, unsafe = _carry_edits({"keep": [10, 90], "cuts": []}, old, [1000.0], new, [1020.0, 1060.0], lines.append)
    assert unsafe is False and count == 1
    assert value == {"keep": [0, 61], "cuts": []}  # first new point at/after 1010 .. last new point at/before 1090


def test_a_cut_is_widened_to_the_new_points_inside_its_time_span():
    old = [pts(1000, 101)]
    new = [pts(1000, 101)]
    # cut old points 20..30 (t 1020..1030) while the new track is the same: the same points
    value, count, unsafe = _carry_edits({"keep": None, "cuts": [[20, 30]]}, old, [1000.0], new, [1000.0], lambda s: None)
    assert value == {"keep": None, "cuts": [[20, 30]]} and not unsafe
    # new points are sparser (every 4th second): the cut covers the new points whose time lies inside 1020..1030
    sparse = [[[47.0, 12.0, 2000.0, t] for t in range(1, 101, 4)]]
    value, _, unsafe = _carry_edits({"keep": None, "cuts": [[20, 30]]}, old, [1000.0], sparse, [1000.0], lambda s: None)
    assert not unsafe and value["cuts"] == [[5, 7]]  # t 21, 25, 29 -> indices 5..7


def test_a_trim_that_cannot_be_mapped_is_unsafe_not_dropped():
    old = [pts(1000, 101)]
    new = [pts(2000, 31)]  # nothing of the new track lies inside the trim window
    lines = []
    value, count, unsafe = _carry_edits({"keep": [10, 90], "cuts": []}, old, [1000.0], new, [2000.0], lines.append)
    assert unsafe is True and value is None
    assert lines
    # a part that was not found in the original has no time for its points: also unsafe
    value, _, unsafe = _carry_edits({"keep": [10, 90], "cuts": []}, old, [None], [pts(1000, 101)], [1000.0], lambda s: None)
    assert unsafe is True


def test_an_upload_whose_trim_cannot_be_carried_over_is_kept_hidden_and_listed(store, resorts):
    _, up = add(store)
    with store._db:  # the stored second run is not in the original: the trim cannot be mapped
        stored = json.loads(store._db.execute("select points from parts where id=?", (up + "-1",)).fetchone()[0])
        stored[0][0] += 0.5
        store._db.execute("update parts set points=? where id=?", (json.dumps(stored), up + "-1"))
        n0 = len(parts_of(store, up)[0][1])
        old_edits = json.dumps({"keep": [n0 + 2, n0 + 8], "cuts": []})
        store._db.execute("update tracks set edits=? where id=?", (old_edits, "day-" + up))
    before = (parts_of(store, up), tables(store))
    lines, out = out_lines()
    got = reclean(store, resorts, out=out)
    assert got["reclean"] == 1
    assert all(p[3] == 1 for p in parts_of(store, up))
    assert any("kept hidden" in line for line in lines)
    assert any("redo them in the studio" in line for line in lines)
    edits_now = lambda: store._db.execute("select edits from tracks where id=?", ("day-" + up,)).fetchone()[0]
    assert edits_now() == old_edits  # the trim is not overwritten with null
    revert(store, got["run"], out=lambda s: None)
    assert edits_now() == old_edits and parts_of(store, up) == before[0]


def test_two_reports_of_one_account_that_land_on_one_new_run_are_listed(store, resorts):
    account, up = add(store)
    new = clean_day(parse_gpx(fixture()[1]), resorts)["parts"][0]["points"]
    k = len(new) // 2
    first = [list(p) for p in new[:k]]
    second = [[p[0], p[1], p[2], p[3] - new[k][3]] for p in new[k:]]
    with store._db:
        store._db.execute("delete from parts where upload=?", (up,))
        for n, half in enumerate((first, second)):
            store._db.execute("insert into parts(id, upload, n, points, official, hidden) values(?,?,?,?,0,0)",
                              (f"{up}-{n}", up, n, json.dumps(half), ))
    store.report(account, "descent", up + "-0", "gps_error")
    store.report(account, "descent", up + "-1", "not_skiing")
    lines, out = out_lines()
    reclean(store, resorts, out=out)
    rows = store._db.execute("select target from reports where account=? and kind='descent'", (account,)).fetchall()
    assert len(rows) == 1
    assert any("one run" in line for line in lines)


def two_parts_that_now_join(store):
    """An upload stored as two runs, as before short rises stayed in a run: rise_in_run cut at its dip."""
    with open(os.path.join(FIXDIR, "rise_in_run.gpx"), "rb") as f:
        account, up = add(store, f.read())
    (joined,) = [p[1] for p in parts_of(store, up)]
    k = len(joined) // 2
    second = [[p[0], p[1], p[2], p[3] - joined[k][3]] for p in joined[k:]]
    with store._db:
        store._db.execute("delete from parts where upload=?", (up,))
        for n, half in enumerate((joined[:k], second)):
            store._db.execute("insert into parts(id, upload, n, points, official, hidden) values(?,?,?,?,0,0)",
                              (f"{up}-{n}", up, n, json.dumps(half)))
    return up, joined, k


def test_reclean_carries_a_cut_of_a_second_old_part_onto_the_joined_part(store):
    up, joined, k = two_parts_that_now_join(store)
    with store._db:
        store._db.execute("update tracks set edits=? where id=?",
                          (json.dumps({"keep": None, "cuts": [[k + 3, k + 6]]}), "day-" + up))
    got = reclean(store, [], out=lambda s: None)
    assert [p[1] for p in parts_of(store, up)] == [joined]
    edits = json.loads(store._db.execute("select edits from tracks where id=?", ("day-" + up,)).fetchone()[0])
    assert edits == {"keep": None, "cuts": [[k + 3, k + 6]]}  # the same points, now counted in one part
    assert got["edits"] == 1 and got["listed"] == 0


@pytest.mark.parametrize("hidden", [0, 1])
def test_a_joined_part_is_hidden_when_one_of_its_old_parts_was(store, hidden):
    up, _, _ = two_parts_that_now_join(store)
    with store._db:
        store._db.execute("update parts set hidden=1 where id=?", (f"{up}-{hidden}",))
    reclean(store, [], out=lambda s: None)
    assert [p[3] for p in parts_of(store, up)] == [1]


@pytest.mark.parametrize("flag,lost", [("hidden", False), ("official", True)])
def test_a_shorter_old_part_merged_into_a_joined_one(store, flag, lost):
    up, joined, k = two_parts_that_now_join(store)
    k = len(joined) // 4  # make the first old part clearly the shorter one
    second = [[p[0], p[1], p[2], p[3] - joined[k][3]] for p in joined[k:]]
    with store._db:
        store._db.execute("update parts set points=?, %s=1 where id=?" % flag, (json.dumps(joined[:k]), up + "-0"))
        store._db.execute("update parts set points=? where id=?", (json.dumps(second), up + "-1"))
    lines, out = out_lines()
    got = reclean(store, [], out=out)
    ((_, _, official, hidden),) = parts_of(store, up)
    assert (official, hidden) == ((0, 0) if lost else (0, 1))
    assert got["listed"] == (1 if lost else 0)
    assert any("official flag is gone" in line for line in lines) == lost
    assert got["flags"] == (0 if lost else 1)


def carry(cuts, starts=(1000.0, 1100.0, 1200.0), keep=None):
    """Three old runs of 51 points (t 1000..1050, 1100..1150, 1200..1250; flat indices 0, 51, 102 on) carried
    onto one new run with a point each second of 990..1270, so a new index is t - 990."""
    old = [pts(1000, 51), pts(1100, 51), pts(1200, 51)]
    lines = []
    value, _, unsafe = _carry_edits({"keep": keep, "cuts": cuts}, old, list(starts), [pts(990, 281)], [990.0],
                                    lines.append)
    return value, unsafe, lines


@pytest.mark.parametrize("cut,want", [
    ([40, 50], [50, 109]),     # to a run's end: on to the last new point before the next old run
    ([51, 60], [61, 119]),     # from a run's start: back to the first new point after the old run before
    ([51, 101], [61, 209]),    # a whole run in the middle of a joined one: both
    ([142, 152], [250, 280]),  # to the end of the last run: to the end of the new points
    ([0, 9], [0, 19]),         # from the start of the first run: from the first new point
    ([40, 60], None),          # over two runs, on neither edge of either: by time only
    ([40, 49], [50, 109]),     # one point left after it is never published, so it ran to the end
    ([52, 60], [61, 119]),     # nor is one point before it
])
def test_a_cut_at_the_edge_of_an_old_run_covers_the_new_points_beyond_it(cut, want):
    value, unsafe, lines = carry([cut])
    assert not unsafe and value["cuts"] == [want or [50, 119]]
    assert any("cut 1" in line and "extended" in line for line in lines) == (want is not None)


def test_a_cut_in_the_middle_of_an_old_run_is_not_extended():
    value, unsafe, lines = carry([[61, 70]], starts=(None, 1100.0, None))
    assert not unsafe and value == {"keep": None, "cuts": [[120, 129]]} and not lines


@pytest.mark.parametrize("cut,starts", [([90, 101], (1000.0, 1100.0, None)), ([51, 60], (None, 1100.0, 1200.0))])
def test_a_cut_beside_an_unplaced_old_run_keeps_the_upload_hidden(cut, starts):
    value, unsafe, lines = carry([cut], starts=starts)
    assert unsafe is True and value is None and any("kept hidden" in line for line in lines)


@pytest.mark.parametrize("old, starts, cuts, hidden", [
    ([pts(1000, 6), pts(1005, 3)], [1000.0, 1005.0], [[5, 5], [6, 6]], {1005}),  # the runs share a second
    ([pts(1000, 51), pts(1030, 51)], [1000.0, 1030.0], [[41, 50]], set(range(1041, 1051))),  # they overlap
])
def test_a_cut_never_shrinks_beside_an_old_run_that_touches_or_overlaps_it(old, starts, cuts, hidden):
    value, _, unsafe = _carry_edits({"keep": None, "cuts": cuts}, old, starts, [pts(990, 101)], [990.0], lambda s: None)
    assert not unsafe
    assert hidden <= {990 + i for a, b in value["cuts"] for i in range(a, b + 1)}


def test_edits_on_new_runs_that_overlap_in_time_keep_the_upload_hidden():
    lines = []
    new = [pts(1000, 51), pts(1030, 51)]
    value, _, unsafe = _carry_edits({"keep": None, "cuts": [[10, 20]]}, [pts(1000, 51)], [1000.0], new,
                                    [1000.0, 1030.0], lines.append)
    assert value is None and unsafe and len(lines) == 1


def test_a_trim_at_the_edge_of_an_old_run_takes_nothing_beyond_it():
    value, unsafe, lines = carry([], keep=[51, 101])
    assert not unsafe and value == {"keep": [110, 160], "cuts": []} and not lines


def test_reclean_does_not_publish_the_run_out_beyond_a_cut_that_ran_to_the_end(store):
    with open(os.path.join(FIXDIR, "run_out.gpx"), "rb") as f:
        _, up = add(store, f.read())
    ((_, new, _, _),) = parts_of(store, up)
    low = min(p[2] for p in new)
    k = next(i for i, p in enumerate(new) if p[2] <= low + .5)  # the old run ended at the bottom
    assert len(new) > k + 2
    with store._db:
        store._db.execute("update parts set points=? where id=?", (json.dumps(new[:k + 1]), up + "-0"))
        store._db.execute("update tracks set edits=? where id=?",
                          (json.dumps({"keep": None, "cuts": [[k - 20, k]]}), "day-" + up))
    lines, out = out_lines()
    reclean(store, [], dry_run=True, out=out)
    assert any("extended" in line for line in lines)
    reclean(store, [], out=lambda s: None)
    edits = json.loads(store._db.execute("select edits from tracks where id=?", ("day-" + up,)).fetchone()[0])
    assert edits["cuts"] == [[k - 20, len(new) - 1]]


def test_a_day_added_under_the_old_notice_keeps_the_cut_at_an_end_that_is_at_a_lift(store):
    with open(os.path.join(os.path.dirname(__file__), "fixtures", "day", "open_ends.json")) as f:
        fx = json.load(f)
    with open(os.path.join(os.path.dirname(__file__), "fixtures", "day", "open_ends.gpx"), "rb") as f:
        original = f.read()
    cell = bytes.fromhex(fx["slopes"])
    how = {"resorts": fx["resorts"], "on_slope": lambda p: in_cell(cell, p[0], p[1]), "out": lambda s: None}
    _, up = add(store, original, fx["resorts"])

    def added(day):
        with store._db:
            store._db.execute("update uploads set added=? where id=?", (day, up))
    added("2026-12-27")
    assert reclean(store, **how)["reclean"] == 0
    assert reclean(store, **how, dry_run=True, open_old_ends=True)["reclean"] == 1
    added(OPEN_ENDS_SINCE)
    assert reclean(store, **how)["reclean"] == 1
    whole = clean_day(parse_gpx(original), fx["resorts"], how["on_slope"])
    assert [p[1] for p in parts_of(store, up)] == [[list(q) for q in part["points"]] for part in whole["parts"]]
