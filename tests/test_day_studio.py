import json
import os

import pytest

from day.store import DayStore, StoreError
from tests.test_day_store import SECRET, Clock, fresh, result, code


@pytest.fixture
def clock():
    return Clock()


@pytest.fixture
def store(tmp_path, clock):
    return DayStore(str(tmp_path / "data"), SECRET, {"owner1"}, clock=clock, editors={"editor1"},
                    resorts=[("Testberg", 47.5, 12.0)])


def originals(store):
    return sorted(os.listdir(os.path.join(store.path, "originals")))


def hidden_upload(store):
    a, b = store.create_account("1.1.1.1"), store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", fresh(), result(2))
    store.report(b, "track", "day-" + up["id"], "gps_error")  # hides both parts
    return up, b


def test_roles(store):
    assert store.role_of("owner1") == "owner" and store.role_of("editor1") == "editor"
    assert store.role_of("x") is None and store.role_of(None) is None


def test_an_id_in_both_lists_is_owner(tmp_path):
    s = DayStore(str(tmp_path / "d"), SECRET, {"a"}, editors={"a"})
    assert s.role_of("a") == "owner"


def test_report_action_is_logged_and_undone(store, clock):
    up, _ = hidden_upload(store)
    store.admin_track("day-" + up["id"], "restore", by="editor1")
    e = store.log_entries()["entries"][0]
    assert (e["action"], e["kind"], e["target"], e["role"], e["who"]) == \
        ("report_restore", "track", "day-" + up["id"], "editor", "editor1"[-6:])
    assert e["at"] == int(clock.t) and e["undoable"] and not e["undone"]
    assert len(store.export()) == 2
    store.undo("owner1", e["id"])
    assert store.export() == []
    assert any(r["target"] == "day-" + up["id"] for r in store.staff_reports())
    top = store.log_entries()["entries"]
    assert top[0]["action"] == "undo" and not top[0]["undoable"] and top[1]["undone"]


def test_undo_refuses_after_a_later_change(store):
    up, _ = hidden_upload(store)
    t = "day-" + up["id"]
    store.admin_track(t, "restore", by="editor1")
    store.admin_track(t, "official", by="owner1")
    e2, e1 = store.log_entries()["entries"][:2]
    with pytest.raises(StoreError) as x:
        store.undo("owner1", e1["id"])
    assert code(x) == (409, "changed_since")
    assert len(store.export()) == 2
    store.undo("owner1", e2["id"])
    store.undo("owner1", e1["id"])
    assert store.export() == []


def test_undo_errors(store):
    up, _ = hidden_upload(store)
    store.admin_track("day-" + up["id"], "restore", by="owner1")
    with pytest.raises(StoreError) as x:
        store.undo("owner1", 9999)
    assert code(x) == (404, "not_found")
    e = store.log_entries()["entries"][0]
    store.undo("owner1", e["id"])
    with pytest.raises(StoreError) as x:
        store.undo("owner1", e["id"])
    assert code(x) == (409, "already_undone")
    undo_entry = store.log_entries()["entries"][0]
    assert undo_entry["action"] == "undo"
    with pytest.raises(StoreError) as x:
        store.undo("owner1", undo_entry["id"])
    assert code(x) == (400, "not_undoable")


def test_undo_of_a_deleted_upload_is_gone(store):
    a = store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", fresh(), result(1))
    store.report(store.create_account("1.1.1.1"), "track", "day-" + up["id"], "gps_error")
    store.admin_track("day-" + up["id"], "restore", by="owner1")
    store.delete_upload(up["id"], a)
    with pytest.raises(StoreError) as x:
        store.undo("owner1", store.log_entries()["entries"][0]["id"])
    assert code(x) == (409, "gone")


def test_archive_track_hide_is_logged_and_undone(store):
    store.report(store.create_account("1.1.1.1"), "track", "Mátra 5", "wrong_place")
    store.admin_track("Mátra 5", "hide", by="editor1")
    assert store.hidden_files() == ["Mátra 5"]
    assert store.staff_reports() == []
    store.undo("owner1", store.log_entries()["entries"][0]["id"])
    assert store.hidden_files() == []
    assert [r["target"] for r in store.staff_reports()] == ["Mátra 5"]


def test_note_is_logged_not_undoable(store):
    i = store.log_note("owner1", "rebuild", "build", "")
    e = store.log_entries()["entries"][0]
    assert e["id"] == i and e["role"] == "owner" and not e["undoable"]
    store.log_note("owner1", "priority", "build", "", before=["a"], after=["b"])
    assert not store.log_entries()["entries"][0]["undoable"]
    with pytest.raises(StoreError) as x:
        store.undo("owner1", i)
    assert code(x) == (400, "not_undoable")


def test_segment_report_resolution_is_logged_and_undone(store):
    store.report(store.create_account("1.1.1.1"), "segment", "k1", "not_a_run")
    store.admin_action("k1", "restore", by="owner1")
    assert store.staff_reports() == []
    e = store.log_entries()["entries"][0]
    assert (e["kind"], e["target"], e["action"]) == ("segment", "k1", "report_restore")
    store.undo("owner1", e["id"])
    assert [r["target"] for r in store.staff_reports()] == ["k1"]


def test_part_action_logs_on_its_track(store):
    up, b = hidden_upload(store)
    pid = store._db.execute("select id from parts where upload=? and n=0", (up["id"],)).fetchone()[0]
    store.report(b, "descent", pid, "gps_error")
    store.admin_action(pid, "official", by="owner1")
    e = store.log_entries()["entries"][0]
    assert (e["kind"], e["target"]) == ("track", "day-" + up["id"])
    store.undo("owner1", e["id"])
    assert any(r["target"] == pid for r in store.staff_reports())


def test_unlogged_calls_still_work(store):
    up, _ = hidden_upload(store)
    store.admin_track("day-" + up["id"], "restore")
    assert store.log_entries() == {"entries": [], "more": False}


def test_log_pages_newest_first(store):
    for i in range(60):
        store.log_note("owner1", "rebuild", "build", str(i))
    first = store.log_entries()
    assert len(first["entries"]) == 50 and first["more"]
    assert first["entries"][0]["target"] == "59"
    rest = store.log_entries(before=first["entries"][-1]["id"])
    assert len(rest["entries"]) == 10 and not rest["more"]


def test_a_note_never_undoable_whatever_it_holds(store):
    up, _ = hidden_upload(store)
    t = "day-" + up["id"]
    parts = [[1, 0], [1, 0]]
    i = store.log_note("owner1", "tweak", "track", t, before={"parts": parts}, after={"parts": parts})
    e = store.log_entries()["entries"][0]
    assert e["id"] == i and e["undoable"] is False
    with pytest.raises(StoreError) as x:
        store.undo("owner1", i)
    assert code(x) == (400, "not_undoable")
    j = store.log_note("owner1", "empty_bin", "track", t, before={"state": "map"}, after={"state": "bin"})
    assert not store.log_entries()["entries"][0]["undoable"]
    with pytest.raises(StoreError) as x:
        store.undo("owner1", j)
    assert code(x) == (400, "not_undoable")


def test_an_old_database_gets_the_note_column(tmp_path, clock):
    import sqlite3
    path = tmp_path / "old"
    DayStore(str(path), SECRET, {"owner1"}, clock=clock).close()
    db = sqlite3.connect(str(path / "day.db"))
    db.execute("alter table log drop column note")
    db.execute("insert into log(at, account, role, action, kind, target, before, after) "
               "values(1,'a','owner','rebuild','build','',null,null)")
    db.commit()
    db.close()
    s = DayStore(str(path), SECRET, {"owner1"}, clock=clock)
    assert [e["action"] for e in s.log_entries()["entries"]] == ["rebuild"]


def test_upload_gets_a_track_in_its_resort(store):
    a = store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", fresh(), result(2))
    row = store.track_row("day-" + up["id"])
    assert (row["resort"], row["state"], row["checked"], row["parts"], row["changed"]) == ("Testberg", "map", False, 2, None)
    assert (row["source"], row["label"], row["points"], row["hidden"], row["edits"]) == ("day", None, 10, False, None)
    assert row["bbox"] == [12.0, 47.0, 12.0, 48.0] and row["added"] == store._today()
    assert store.uploads_of(a)[0]["resort"] == "Testberg"
    with pytest.raises(StoreError) as x:
        store.track_row("day-nope")
    assert code(x) == (404, "not_found")


def test_resort_counts_and_accept(store, clock):
    a = store.create_account("1.1.1.1")
    u1, u2 = (store.add_upload(a, "1.1.1.1", fresh(), result(2)) for _ in range(2))
    store.add_upload(a, "1.1.1.1", fresh(), result(1, shift=5))
    store.track_action("editor1", "day-" + u1["id"], "accept", {})
    assert store.studio_resorts() == [{"resort": "Testberg", "new": 1, "reports": 0, "unsorted": 0},
                                      {"resort": None, "new": 1, "reports": 0, "unsorted": 0}]
    assert store.track_row("day-" + u1["id"])["changed"] == int(clock.t)
    assert store.track_row("day-" + u1["id"])["checked"] is True
    assert all(p["official"] for p in store.export() if p["id"].startswith("day-" + u1["id"]))
    assert not any(p["official"] for p in store.export() if p["id"].startswith("day-" + u2["id"]))


def test_a_hidden_file_is_not_counted_as_waiting(store):
    a = store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", fresh(), result(2))
    store._db.executemany("insert into tracks(id, source, orig, path, resort, state, added) values"
                          "(?,'archive',?,?,'Testberg',?,'2026-01-01')",
                          [("T 1", "T 1", "a/T 1.gpx", "map"), ("T 2", "T 2", "a/T 2.gpx", "unsorted")])
    store._db.commit()
    count = lambda: [(r["new"], r["unsorted"]) for r in store.studio_resorts()]
    assert count() == [(2, 1)]
    for t, left in (("day-" + up["id"], (1, 1)), ("T 1", (0, 1)), ("T 2", (0, 0))):
        store.track_actions("editor1", [t], "hide", {})
        assert count() == [left], t


def test_accept_of_a_reported_day_unhides_and_undo_restores(store):
    up, _ = hidden_upload(store)
    t = "day-" + up["id"]
    assert store.export() == []
    store.track_action("editor1", t, "accept", {})
    assert len(store.export()) == 2 and store.staff_reports() == []
    e = store.log_entries()["entries"][0]
    assert (e["action"], e["kind"], e["target"], e["undoable"]) == ("accept", "track", t, True)
    store.undo("owner1", e["id"])
    assert store.export() == [] and [r["target"] for r in store.staff_reports()] == [t]


def test_resort_view_lists_tracks_and_open_reports(store):
    a, b = store.create_account("1.1.1.1"), store.create_account("1.1.1.1")
    u1 = store.add_upload(a, "1.1.1.1", fresh(), result(2))
    u2 = store.add_upload(a, "1.1.1.1", fresh(), result(1, shift=5))
    store.report(b, "track", "day-" + u1["id"], "gps_error")
    store.report(b, "descent", u1["id"] + "-1", "wrong_place")
    store.report(b, "track", "Not imported yet", "wrong_place")
    # The first report hid the day, so it waits as reports only, not as a new file too.
    assert store.studio_resorts() == [{"resort": "Testberg", "new": 0, "reports": 2, "unsorted": 0},
                                      {"resort": None, "new": 1, "reports": 1, "unsorted": 0}]
    view = store.studio_resort("Testberg")
    assert [t["id"] for t in view["tracks"]] == ["day-" + u1["id"]]
    assert sorted((r["kind"], r["target"], r["track"]) for r in view["reports"]) == sorted([
        ("track", "day-" + u1["id"], "day-" + u1["id"]), ("descent", u1["id"] + "-1", "day-" + u1["id"])])
    unknown = store.studio_resort(None)
    assert [t["id"] for t in unknown["tracks"]] == ["day-" + u2["id"]]
    assert [(r["target"], r["track"]) for r in unknown["reports"]] == [("Not imported yet", "Not imported yet")]
    assert store.studio_resort("Nowhere") == {"tracks": [], "reports": []}


def test_bin_keeps_the_original_and_restore_brings_it_back(store):
    a = store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", fresh(), result(2))
    t = "day-" + up["id"]
    store.track_action("editor1", t, "bin", {})
    assert store.export() == [] and originals(store) == [up["id"] + ".gpx.gz"]
    assert [r["id"] for r in store.bin_list()] == [t]
    assert store.track_row(t)["state"] == "bin"
    assert store._db.execute("select was from tracks where id=?", (t,)).fetchone()[0] == "map"
    assert store.studio_resorts() == [] and store.studio_resort("Testberg")["tracks"] == []
    store.track_action("editor1", t, "restore", {})
    assert len(store.export()) == 2 and store.bin_list() == [] and store.track_row(t)["state"] == "map"
    assert [e["action"] for e in store.log_entries()["entries"][:2]] == ["restore", "bin"]
    assert all(e["undoable"] for e in store.log_entries()["entries"][:2])


def test_bin_closes_the_days_reports_and_undo_reopens_them(store):
    a, b = store.create_account("1.1.1.1"), store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", fresh(), result(2))
    t = "day-" + up["id"]
    store.report(b, "track", t, "gps_error")
    store.report(b, "descent", up["id"] + "-0", "gps_error")
    assert len(store.staff_reports()) == 2
    store.track_action("editor1", t, "bin", {})
    assert store.staff_reports() == [] and store.studio_resorts() == []
    store.undo("owner1", store.log_entries()["entries"][0]["id"])
    assert len(store.staff_reports()) == 2 and store.track_row(t)["state"] == "map"


def test_staff_delete_of_someone_elses_upload_goes_to_the_bin(store):
    a = store.create_account("1.1.1.1")
    u1, u2, u3 = (store.add_upload(a, "1.1.1.1", fresh(), result(1)) for _ in range(3))
    store.delete_upload(u1["id"], "editor1")
    store.delete_upload(u2["id"], "owner1")
    for u in (u1, u2):
        assert store.track_row("day-" + u["id"])["state"] == "bin"
    assert len(originals(store)) == 3 and len(store.uploads_of(a)) == 3
    store.delete_upload(u3["id"], a)
    assert originals(store) == sorted(u["id"] + ".gpx.gz" for u in (u1, u2))
    with pytest.raises(StoreError) as x:
        store.track_row("day-" + u3["id"])
    assert code(x) == (404, "not_found")
    stranger = store.create_account("1.1.1.1")
    with pytest.raises(StoreError) as x:
        store.delete_upload(u1["id"], stranger)
    assert code(x) == (403, "forbidden")


def test_a_staff_members_own_delete_and_account_delete_go_to_the_bin(store):
    up = store.add_upload("owner1", "1.1.1.1", fresh(), result(1))
    store.delete_upload(up["id"], "owner1")
    assert store.track_row("day-" + up["id"])["state"] == "bin"
    other = store.add_upload("editor1", "1.1.1.1", fresh(), result(1))
    store.delete_account("editor1")
    assert store.track_row("day-" + other["id"])["state"] == "bin"
    assert originals(store) == sorted(u["id"] + ".gpx.gz" for u in (up, other))


def test_a_visitors_account_delete_is_for_real(store):
    a = store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", fresh(), result(1))
    store.delete_account(a)
    assert originals(store) == []
    with pytest.raises(StoreError):
        store.track_row("day-" + up["id"])


def test_empty_bin_removes_for_good_and_is_not_undoable(store):
    a = store.create_account("1.1.1.1")
    keep = store.add_upload(a, "1.1.1.1", fresh(), result(1))
    gone = store.add_upload(a, "1.1.1.1", fresh(), result(2))
    store.report(store.create_account("1.1.1.1"), "descent", gone["id"] + "-0", "gps_error")
    t = "day-" + gone["id"]
    store.track_action("editor1", t, "bin", {})
    assert store.empty_bin("owner1") == 1
    assert originals(store) == [keep["id"] + ".gpx.gz"]
    with pytest.raises(StoreError) as x:
        store.track_row(t)
    assert code(x) == (404, "not_found")
    assert store._db.execute("select count(*) from reports").fetchone()[0] == 0
    assert store._db.execute("select count(*) from parts where upload=?", (gone["id"],)).fetchone()[0] == 0
    assert store.bin_list() == [] and len(store.uploads_of(a)) == 1
    e, bin_entry = store.log_entries()["entries"][:2]
    assert (e["action"], e["kind"], e["target"], e["undoable"]) == ("empty_bin", "bin", "", False)
    assert store._db.execute("select before from log where id=?", (e["id"],)).fetchone()[0] == json.dumps([t])
    with pytest.raises(StoreError) as x:
        store.undo("owner1", bin_entry["id"])
    assert code(x) == (409, "gone")
    assert store.empty_bin("owner1") == 0


def test_meta_rules(store):
    a = store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", fresh(), result(2))
    t = "day-" + up["id"]
    assert store.track_action("editor1", t, "meta", {"resort": " Kaprun - Kitz/Maiskogel ", "new": True})["resort"] == "Kaprun - Kitz/Maiskogel"
    assert store.track_action("editor1", t, "meta", {"resort": "Sölden", "new": True})["resort"] == "Sölden"
    assert store.track_action("editor1", t, "meta", {"resort": None})["resort"] is None
    assert [e["action"] for e in store.log_entries()["entries"][:1]] == ["meta"]
    store.undo("owner1", store.log_entries()["entries"][0]["id"])
    assert store.track_row(t)["resort"] == "Sölden"
    for bad in ({"skier": "X"}, {"date": "2026-01-01"}, {"resort": "\n"}, {"resort": "a\x00b"}, {"resort": "x" * 121},
                {"resort": 5}, {}, {"resort": "ok", "edits": "x"}):
        with pytest.raises(StoreError) as x:
            store.track_action("editor1", t, "meta", bad)
        assert code(x) == (400, "bad_meta"), bad
    with pytest.raises(StoreError) as x:
        store.track_action("editor1", t, "restore", {})
    assert code(x) == (409, "not_in_bin")
    with pytest.raises(StoreError) as x:
        store.track_action("editor1", t, "x", {})
    assert code(x) == (400, "bad_action")
    store.track_action("editor1", t, "bin", {})
    for action in ("meta", "accept", "bin"):
        with pytest.raises(StoreError) as x:
            store.track_action("editor1", t, action, {"resort": "Y"})
        assert code(x) == (409, "in_bin")
    with pytest.raises(StoreError) as x:
        store.track_action("editor1", "day-nope", "accept", {})
    assert code(x) == (404, "not_found")


def test_archive_track_skier_date_and_unsorted_accept(store, clock):
    store._db.execute("insert into tracks(id, source, orig, path, state, added) values"
                      "('arch-1','archive','Mátra 5','a/Mátra 5.gpx','unsorted','2026-01-01')")
    store._db.commit()
    row = store.track_action("editor1", "arch-1", "meta", {"skier": "Apa", "date": "2026-02-01", "resort": "Mátra", "new": True})
    assert (row["skier"], row["date"], row["resort"], row["label"], row["source"]) == ("Apa", "2026-02-01", "Mátra", "a/Mátra 5.gpx", "archive")
    for bad in ("2026-2-1", "1989-12-31", "2099-01-01", "2026-02-30", 5):
        with pytest.raises(StoreError) as x:
            store.track_action("editor1", "arch-1", "meta", {"date": bad})
        assert code(x) == (400, "bad_meta"), bad
    assert store.studio_resorts() == [{"resort": "Mátra", "new": 0, "reports": 0, "unsorted": 1}]
    row = store.track_action("editor1", "arch-1", "accept", {})
    assert (row["state"], row["checked"]) == ("map", True)
    store.undo("owner1", store.log_entries()["entries"][0]["id"])
    assert (store.track_row("arch-1")["state"], store.track_row("arch-1")["checked"]) == ("unsorted", False)


def test_backfill_on_start(tmp_path, clock):
    path = str(tmp_path / "data")
    s = DayStore(path, SECRET, {"owner1"}, clock=clock, resorts=[("Testberg", 47.5, 12.0)])
    up = s.add_upload(s.create_account("1.1.1.1"), "1.1.1.1", fresh(), result(2))
    s._db.execute("delete from tracks")
    s._db.commit()
    s.close()
    s = DayStore(path, SECRET, {"owner1"}, clock=clock, resorts=[("Testberg", 47.5, 12.0)])
    row = s.track_row("day-" + up["id"])
    assert (row["resort"], row["state"], row["parts"], row["points"]) == ("Testberg", "map", 2, 10)


def test_binned_days_are_on_the_hidden_list_until_restored(store):
    a = store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", fresh(), result(2))
    t = "day-" + up["id"]
    store.track_action("editor1", t, "bin", {})
    assert store.hidden_files() == [f"day-{up['id']}-0", f"day-{up['id']}-1"]
    store.track_action("editor1", t, "restore", {})
    assert store.hidden_files() == []


def test_binned_archive_tracks_are_on_the_hidden_list(store):
    store._db.execute("insert into tracks(id, source, orig, path, state, added) values"
                      "('Mátra 5','archive','a-xyz','a/Mátra 5.gpx','map','2026-01-01')")
    store._db.commit()
    store.track_action("editor1", "Mátra 5", "bin", {})
    assert store.hidden_files() == ["Mátra 5"]
    store.track_action("editor1", "Mátra 5", "restore", {})
    assert store.hidden_files() == []


def test_archive_reports_and_hiding_use_the_track_id_not_orig(store):
    store._db.execute("insert into tracks(id, source, orig, path, state, added) values"
                      "('Mátra 5','archive','a-xyz','a/Mátra 5.gpx','map','2026-01-01')")
    store._db.commit()
    b = store.create_account("1.1.1.1")
    store.report(b, "track", "Mátra 5", "wrong_place")
    assert store.studio_resorts() == [{"resort": None, "new": 1, "reports": 1, "unsorted": 0}]
    assert [(r["target"], r["track"]) for r in store.studio_resort(None)["reports"]] == [("Mátra 5", "Mátra 5")]
    store.admin_track("Mátra 5", "hide", by="editor1")
    assert store.hidden_files() == ["Mátra 5"] and store.track_row("Mátra 5")["hidden"] is True
    store.undo("owner1", store.log_entries()["entries"][0]["id"])
    assert store.hidden_files() == [] and store.track_row("Mátra 5")["hidden"] is False
    store.track_action("editor1", "Mátra 5", "bin", {})
    assert store.staff_reports() == []
    store.undo("owner1", store.log_entries()["entries"][0]["id"])
    assert [r["target"] for r in store.staff_reports()] == ["Mátra 5"]
    store.track_action("editor1", "Mátra 5", "bin", {})
    assert store.empty_bin("owner1") == 1
    assert store._db.execute("select count(*) from reports").fetchone()[0] == 0


def test_empty_bin_only_removes_files_inside_originals(store, tmp_path):
    outside = tmp_path / "data" / "secret.gpx.gz"
    outside.write_bytes(b"x")
    store._db.execute("insert into tracks(id, source, orig, path, state, added) values"
                      "('Evil','archive','../secret','a/Evil.gpx','bin','2026-01-01')")
    store._db.commit()
    assert store.empty_bin("owner1") == 1
    assert outside.exists()


def test_empty_bin_logs_in_the_same_transaction(store, monkeypatch):
    up = store.add_upload(store.create_account("1.1.1.1"), "1.1.1.1", fresh(), result(1))
    store.track_action("editor1", "day-" + up["id"], "bin", {})

    def boom(*a, **kw):
        raise RuntimeError("log failed")
    monkeypatch.setattr(store, "_insert_log", boom)
    with pytest.raises(RuntimeError):
        store.empty_bin("owner1")
    assert store.track_row("day-" + up["id"])["state"] == "bin"  # nothing was deleted
    assert originals(store) == [up["id"] + ".gpx.gz"]


def test_one_corrupt_upload_does_not_block_the_backfill(tmp_path, clock, capsys):
    path = str(tmp_path / "data")
    s = DayStore(path, SECRET, {"owner1"}, clock=clock)
    a = s.create_account("1.1.1.1")
    bad = s.add_upload(a, "1.1.1.1", fresh(), result(1))
    good = s.add_upload(a, "1.1.1.1", fresh(), result(1))
    s._db.execute("delete from tracks")
    s._db.execute("update parts set points='not json' where upload=?", (bad["id"],))
    s._db.commit()
    s.close()
    s = DayStore(path, SECRET, {"owner1"}, clock=clock)
    assert s.track_row("day-" + good["id"])["state"] == "map"
    with pytest.raises(StoreError):
        s.track_row("day-" + bad["id"])
    assert capsys.readouterr().err.count(bad["id"]) == 1


def _edits(store, t, edits, who="editor1"):
    return store.track_action(who, t, "edits", {"edits": edits})


def test_trim_and_cut_a_visitor_day_stays_one_file_per_part(store):
    a = store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", fresh(), result(2))      # two parts of 5 points: indices 0-4, 5-9
    t = "day-" + up["id"]
    got = store.track_points(t)
    assert len(got["pieces"]) == 2 and got["editable"] and len(got["pieces"][0][0]) == 4
    row = _edits(store, t, {"keep": [1, 9], "cuts": [[7, 7]]})
    assert row["edits"] == {"keep": [1, 9], "cuts": [[7, 7]]}
    parts = store.export()
    assert [p["id"] for p in parts] == [f"{t}-0", f"{t}-1"]       # no -<k> ids: one file per part
    assert len(parts[0]["points"]) == 4 and "pieces" not in parts[0]
    assert [len(p) for p in parts[1]["pieces"]] == [2, 2]          # the cut makes two trksegs in part 1
    assert parts[1]["points"] == parts[1]["pieces"][0]
    store.undo("owner1", store.log_entries()["entries"][0]["id"])
    parts = store.export()
    assert [p["id"] for p in parts] == [f"{t}-0", f"{t}-1"] and all("pieces" not in p for p in parts)
    assert [len(p["points"]) for p in parts] == [5, 5]
    assert store.track_row(t)["edits"] is None


def test_the_original_is_untouched_and_edits_can_be_cleared(store):
    a = store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", fresh(), result(1))
    t = "day-" + up["id"]
    before = store.track_points(t)
    _edits(store, t, {"keep": [1, 3]})
    assert store.track_points(t) == before
    assert [len(p["points"]) for p in store.export()] == [3]
    assert _edits(store, t, None)["edits"] is None
    assert [len(p["points"]) for p in store.export()] == [5]


@pytest.mark.parametrize("raw,code", [({"keep": [0, 99]}, "bad_edits"),
                                      ({"keep": [0, 1], "cuts": [[0, 0]]}, "nothing_left"),
                                      ({"keep": [4, 5]}, "nothing_left"),
                                      ({"keep": [3, 1]}, "bad_edits"),
                                      ("x", "bad_edits")])
def test_edits_refused_and_nothing_stored(store, raw, code):
    a = store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", fresh(), result(2))
    t = "day-" + up["id"]
    n = len(store.log_entries()["entries"])
    with pytest.raises(StoreError) as e:
        _edits(store, t, raw)
    assert (e.value.status, e.value.code) == (400, code)
    assert store.track_row(t)["edits"] is None and len(store.log_entries()["entries"]) == n
    assert [len(p["points"]) for p in store.export()] == [5, 5]


def test_export_never_has_a_one_point_piece(store):
    a = store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", fresh(), result(1))
    t = "day-" + up["id"]
    _edits(store, t, {"keep": None, "cuts": [[1, 1]]})   # 0 | 2 3 4: the lone first point is dropped
    (p,) = store.export()
    assert len(p["points"]) == 3 and "pieces" not in p
    with pytest.raises(StoreError) as e:
        _edits(store, t, {"keep": None, "cuts": [[1, 1], [3, 3]]})  # 0 | 2 | 4 -> nothing left
    assert e.value.code == "nothing_left"
    assert [len(p["points"]) for p in store.export()] == [3]


def test_edits_body_and_state_checks(store):
    a = store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", fresh(), result(1))
    t = "day-" + up["id"]
    with pytest.raises(StoreError) as e:
        store.track_action("editor1", t, "edits", {})
    assert (e.value.status, e.value.code) == (400, "bad_edits")
    with pytest.raises(StoreError) as e:
        store.track_action("editor1", "Mátra 5", "edits", {"edits": None})
    assert e.value.status == 404
    store.track_action("editor1", t, "bin", {})
    with pytest.raises(StoreError) as e:
        _edits(store, t, {"keep": [1, 3]})
    assert (e.value.status, e.value.code) == (409, "in_bin")


def test_an_archive_track_without_readable_points_is_not_editable(store):
    store._db.execute("insert into tracks(id, source, orig, state, points, added) "
                      "values('Mátra 5','archive','a-x','map',0,'2026-01-01')")
    assert store.track_points("Mátra 5") == {"pieces": [], "editable": False}
    with pytest.raises(StoreError) as e:
        _edits(store, "Mátra 5", {"keep": [0, 3]})
    assert (e.value.status, e.value.code) == (409, "not_editable")


def test_hidden_part_stays_out_after_a_cut(store):
    up, _ = hidden_upload(store)            # a report hides both parts
    t = "day-" + up["id"]
    store._db.execute("update parts set hidden=0 where id=?", (up["id"] + "-1",))
    store._db.commit()
    _edits(store, t, {"keep": [2, 9], "cuts": [[3, 3]]})   # part 0: 2 | 4 -> gone; part 1 whole
    parts = store.export()
    assert [p["id"] for p in parts] == [f"{t}-1"] and len(parts[0]["points"]) == 5


def test_a_cut_inside_a_hidden_part_leaves_the_other_part_whole(store):
    a = store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", fresh(), result(2))
    t = "day-" + up["id"]
    store._db.execute("update parts set hidden=1 where id=?", (up["id"] + "-0",))
    store._db.commit()
    _edits(store, t, {"keep": None, "cuts": [[2, 2]]})
    parts = store.export()
    assert [p["id"] for p in parts] == [f"{t}-1"] and len(parts[0]["points"]) == 5


def test_a_binned_edited_day_is_not_exported(store):
    a = store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", fresh(), result(1))
    t = "day-" + up["id"]
    _edits(store, t, {"keep": [1, 3]})
    store.track_action("editor1", t, "bin", {})
    assert store.export() == []


def test_export_pagination_with_two_edited_days_lists_each_once(store):
    a = store.create_account("1.1.1.1")
    ups = [store.add_upload(a, "1.1.1.1", fresh(), result(1)) for _ in range(2)]
    store.EXPORT_BATCH = 1
    for up in ups:
        _edits(store, "day-" + up["id"], {"keep": [1, 4]})
    ids = [p["id"] for p in store.export()]
    assert sorted(ids) == sorted(f"day-{up['id']}-0" for up in ups) and len(set(ids)) == 2


def _days(store, n, parts=1):
    a = store.create_account("1.1.1.1")
    return ["day-" + store.add_upload(a, "1.1.1.1", fresh(), result(parts))["id"] for _ in range(n)]


def _official(store, t):
    return [r[0] for r in store._db.execute("select official from parts where upload=?", (t[4:],))]


def test_batch_accept_applies_all_and_logs_one_row(store):
    ids = _days(store, 3)
    out = store.track_actions("editor1", ids, "accept", {})
    assert out["results"] == [{"id": t, "ok": True, "error": None} for t in ids]
    assert all(_official(store, t) == [1] for t in ids)
    entries = store.log_entries()["entries"]
    assert len(entries) == 1 and entries[0]["id"] == out["log"]
    assert (entries[0]["action"], entries[0]["kind"], entries[0]["undoable"]) == ("batch:accept", "tracks", True)
    row = store._db.execute("select before, after from log where id=?", (out["log"],)).fetchone()
    assert set(json.loads(row[0])) == set(ids) == set(json.loads(row[1]))


def test_the_log_says_how_many_files_a_batch_had_and_which_when_it_was_one(store):
    ids = _days(store, 3)
    store.track_actions("editor1", ids, "accept", {})
    store.undo("owner1", store.track_actions("editor1", ids[:1], "hide", {})["log"])
    store.track_action("editor1", ids[1], "bin", {})
    got = [(e["action"], e["files"], e["target"], e["person"] is not None) for e in store.log_entries()["entries"]]
    assert got == [("bin", None, ids[1], True), ("undo", 1, ids[0], True), ("batch:hide", 1, ids[0], True),
                   ("batch:accept", 3, "", False)]


def test_batch_skips_binned_and_unknown_ids_and_reports_them(store):
    a, b = _days(store, 2)
    store.track_action("editor1", b, "bin", {})
    out = store.track_actions("editor1", [a, b, "day-nope", a], "hide", {})
    assert out["results"] == [{"id": a, "ok": True, "error": None},
                              {"id": b, "ok": False, "error": "in_bin"},
                              {"id": "day-nope", "ok": False, "error": "not_found"}]
    assert store.track_row(a)["hidden"] is True and store.track_row(b)["state"] == "bin"
    before = len(store.log_entries()["entries"])
    assert store.track_actions("editor1", ["day-nope"], "bin", {}) == {
        "results": [{"id": "day-nope", "ok": False, "error": "not_found"}], "log": None}
    assert len(store.log_entries()["entries"]) == before
    with pytest.raises(StoreError) as e:
        store.track_actions("editor1", [a], "restore", {})
    assert code(e) == (400, "bad_action")


def test_batch_over_500_ids_is_refused(store):
    ids = _days(store, 1)
    with pytest.raises(StoreError) as e:
        store.track_actions("editor1", ids * 501, "accept", {})
    assert code(e) == (400, "too_many")
    assert store.log_entries()["entries"] == []
    assert len(store.track_actions("editor1", ids * 500, "accept", {})["results"]) == 1


def test_undo_of_a_batch_reverts_every_track(store):
    day, other = _days(store, 2)
    store.report(store.create_account("1.1.1.1"), "track", day, "gps_error")
    for action in ("accept", "bin", "official", "hide"):
        out = store.track_actions("editor1", [day, other], action, {})
        snap = {t: store.track_row(t) for t in (day, other)}
        store.undo("owner1", out["log"])
        assert store._db.execute("select undone from log where id=?", (out["log"],)).fetchone() == (1,)
        if action == "bin":
            assert all(store.track_row(t)["state"] == "map" for t in snap)
    assert [r["target"] for r in store.staff_reports()] == [day]
    assert store.log_entries()["entries"][0]["action"] == "undo"
    assert _official(store, day) == [0] and _official(store, other) == [0]
    with pytest.raises(StoreError) as e:
        store.undo("owner1", out["log"])
    assert code(e) == (409, "already_undone")


def _marks(store, t):
    row = store.track_row(t)
    return row["checked"], row["official"]


def _archive(store, state="unsorted"):
    with store._db:
        store._db.execute("insert into tracks(id, source, orig, path, state, added) values('a1','archive','x','a1.gpx',?,'2026-01-01')",
                          (state,))
    return "a1"


def test_approving_does_not_make_a_file_official(store):
    one, two = _days(store, 2)
    store.track_action("editor1", one, "accept", {})
    store.track_actions("editor1", [two, _archive(store)], "accept", {})
    assert [_marks(store, t) for t in (one, two, "a1")] == [(True, False)] * 3


def test_official_approves_and_unofficial_takes_back_the_mark_only(store, clock):
    day, arch = _days(store, 1)[0], _archive(store)
    store.track_actions("editor1", [day, arch], "official", {})
    assert _marks(store, day) == _marks(store, arch) == (True, True)
    assert store.track_row(arch)["state"] == "map"
    changed = store.track_row(day)["changed"]
    clock.t += 60
    out = store.track_actions("editor1", [day, arch], "unofficial", {})
    assert _marks(store, day) == _marks(store, arch) == (True, False)
    assert store.track_row(day)["changed"] == changed  # the map does not wait for it
    store.undo("editor1", out["log"])
    assert _marks(store, day) == _marks(store, arch) == (True, True)


def test_unofficial_leaves_a_hidden_day_hidden_and_reports_waiting(store):
    day = _days(store, 1)[0]
    store.track_actions("editor1", [day], "official", {})
    store.track_actions("editor1", [day], "unofficial", {})
    store.report(store.create_account("1.1.1.1"), "track", day, "gps_error")
    assert store.track_row(day)["hidden"] is False  # still approved: the report waits for a person
    assert [r["target"] for r in store.staff_reports()] == [day]
    store.track_actions("editor1", [day], "hide", {})
    store.track_actions("editor1", [day], "unofficial", {})
    assert store.track_row(day)["hidden"] is True


def test_marking_a_report_checked_does_not_make_the_day_official(store):
    up, b = hidden_upload(store)
    t = "day-" + up["id"]
    store.admin_track(t, "accept", by="editor1")
    assert _marks(store, t) == (True, False) and not store.track_row(t)["hidden"]
    assert store.staff_reports() == []
    store.undo("editor1", store.log_entries()["entries"][0]["id"])
    assert _marks(store, t) == (False, False)
    pid = up["id"] + "-0"
    store.admin_action(pid, "accept", by="editor1")
    assert _marks(store, t) == (True, False)
    store.admin_action(pid, "official", by="editor1")
    assert _marks(store, t) == (True, True)
    store.undo("editor1", store.log_entries()["entries"][0]["id"])
    assert _marks(store, t) == (True, False)
    store.admin_track(t, "official", by="editor1")
    assert _marks(store, t) == (True, True)


def test_an_undone_approval_never_leaves_the_mark(store):
    day, arch = _days(store, 1)[0], _archive(store)
    out = store.track_actions("editor1", [day, arch], "accept", {})
    store.track_actions("editor1", [day, arch], "official", {})
    with pytest.raises(StoreError) as e:
        store.undo("owner1", out["log"])
    assert code(e) == (409, "changed_since")
    # a row from when Approve did not note the mark
    with store._db:
        for col in ("before", "after"):
            old = json.loads(store._db.execute(f"select {col} from log where id=?", (out["log"],)).fetchone()[0])
            for fields in old.values():
                fields.pop("official")
            store._db.execute(f"update log set {col}=? where id=?", (json.dumps(old), out["log"]))
    store.undo("owner1", out["log"])
    assert _marks(store, day) == _marks(store, arch) == (False, False)


def test_no_file_of_an_older_database_is_official(tmp_path, clock):
    def opened():
        return DayStore(str(tmp_path / "old"), SECRET, {"owner1"}, clock=clock, editors={"editor1"})
    s = opened()
    day, arch = _days(s, 1)[0], _archive(s)
    s.track_actions("editor1", [day, arch], "accept", {})
    with s._db:
        s._db.execute("alter table tracks drop column official")
    s._db.close()
    s = opened()
    assert _marks(s, day) == _marks(s, arch) == (True, False)


def test_undo_of_a_batch_refuses_when_one_track_changed(store):
    a, b = _days(store, 2)
    out = store.track_actions("editor1", [a, b], "accept", {})
    store.track_actions("editor1", [b], "hide", {})
    with pytest.raises(StoreError) as e:
        store.undo("owner1", out["log"])
    assert code(e) == (409, "changed_since")
    assert _official(store, a) == [1]  # nothing was reverted
    assert store._db.execute("select undone from log where id=?", (out["log"],)).fetchone() == (0,)


def _day_with(store, points):
    a = store.create_account("1.1.1.1")
    r = result(1)
    r["parts"][0]["points"] = points
    return "day-" + store.add_upload(a, "1.1.1.1", fresh(), r)["id"]


def test_track_rows_carry_warnings_jump_fast_outside(store):
    walk = [(47.0 + i * 0.0005, 12.0, 2000.0, i * 10) for i in range(10)]  # about 5.5 m/s
    jump = walk[:5] + [(47.1 + i * 0.0005, 12.0, 2000.0, 50 + i * 10) for i in range(5)]
    fast = [(47.0 + i * 0.003, 12.0, 2000.0, i * 10) for i in range(10)]  # about 33 m/s
    # Testberg is at 47.5, 12.0: seven points at the resort, three 11 km north of it (slowly reached)
    away = [(47.5 + i * 0.0005, 12.0, 2000.0, i * 10) for i in range(7)]
    away += [(47.6 + i * 0.0005, 12.0, 2000.0, 1000 + i * 10) for i in range(3)]
    ids = {k: _day_with(store, v) for k, v in dict(walk=walk, jump=jump, fast=fast, away=away).items()}
    rows = {t["id"]: t for t in store.studio_resort(None)["tracks"] + store.studio_resort("Testberg")["tracks"]}
    got = {k: rows[v]["warnings"] for k, v in ids.items()}
    assert got["walk"] == [] and got["jump"] == ["jump"] and got["fast"] == ["fast"]
    assert store.track_row(ids["away"])["resort"] == "Testberg"
    assert got["away"] == ["outside"]
    cached = store._db.execute("select warn from tracks where id=?", (ids["jump"],)).fetchone()[0]
    assert json.loads(cached) == ["jump"]
    store._db.execute("update tracks set warn='[\"fast\"]' where id=?", (ids["walk"],))  # served from the cache
    assert {t["id"]: t["warnings"] for t in store.studio_resort(None)["tracks"]}[ids["walk"]] == ["fast"]


def test_warnings_follow_the_edited_points_and_edit_undo_clears_the_cache(store):
    walk = [(47.0 + i * 0.0005, 12.0, 2000.0, i * 10) for i in range(5)]
    jumpy = walk + [(47.1 + i * 0.0005, 12.0, 2000.0, 50 + i * 10) for i in range(5)]
    t = _day_with(store, jumpy)

    def warnings():
        return {r["id"]: r["warnings"] for r in store.studio_resort(None)["tracks"]}[t]
    assert warnings() == ["jump"]
    store.track_action("editor1", t, "edits", {"edits": {"keep": [0, 4]}})
    assert store._db.execute("select warn from tracks where id=?", (t,)).fetchone() == (None,)
    assert warnings() == []
    store.undo("owner1", store.log_entries()["entries"][0]["id"])
    assert store._db.execute("select warn from tracks where id=?", (t,)).fetchone() == (None,)
    assert warnings() == ["jump"]


def test_track_rows_carry_km_after_edits_cached_with_the_warnings(store):
    walk = [(47.0 + i * 0.0005, 12.0, 2000.0, i * 10) for i in range(10)]  # 9 steps of 55.6 m
    t = _day_with(store, walk)

    def km():
        return {r["id"]: r["km"] for r in store.studio_resort(None)["tracks"]}[t]
    assert km() == pytest.approx(0.5, abs=0.01)
    assert store._db.execute("select km from tracks where id=?", (t,)).fetchone()[0] == pytest.approx(0.5, abs=0.01)
    store._db.execute("update tracks set km=9 where id=?", (t,))  # served from the cache
    assert km() == 9
    store._db.execute("update tracks set km=null where id=?", (t,))  # an old cache with no length is filled in
    assert km() == pytest.approx(0.5, abs=0.01)
    store.track_action("editor1", t, "edits", {"edits": {"keep": [0, 4]}})
    assert store._db.execute("select warn from tracks where id=?", (t,)).fetchone() == (None,)
    assert km() == pytest.approx(0.22, abs=0.01)  # the points the map gets
    store.undo("owner1", store.log_entries()["entries"][0]["id"])
    assert km() == pytest.approx(0.5, abs=0.01)


def test_a_single_track_action_and_a_decision_return_their_log_row(store):
    t = _day_with(store, [(47.0 + i * 0.0005, 12.0, 2000.0, i * 10) for i in range(3)])
    row = store.track_action("editor1", t, "accept", {})
    assert row["id"] == t and row["log"] == store.log_entries()["entries"][0]["id"]
    d = store.decide("editor1", {"shape": {"type": "Polygon", "coordinates": [[[12, 47], [12.001, 47], [12.001, 47.001], [12, 47]]]}, "accept": True})
    assert d["log"] == store.log_entries()["entries"][0]["id"]


def test_changing_the_resort_clears_the_cached_warnings_and_km(store):
    away = [(47.5 + i * 0.0005, 12.0, 2000.0, i * 10) for i in range(7)]
    away += [(47.6 + i * 0.0005, 12.0, 2000.0, 1000 + i * 10) for i in range(3)]
    t = _day_with(store, away)

    def row():
        return {r["id"]: r for r in store.studio_resort("Testberg")["tracks"]}[t]
    assert row()["warnings"] == ["outside"]
    assert store._db.execute("select warn, km from tracks where id=?", (t,)).fetchone()[0] is not None
    store.track_action("editor1", t, "meta", {"resort": "Elsewhere", "new": True})
    assert store._db.execute("select warn, km from tracks where id=?", (t,)).fetchone() == (None, None)
    rows = {r["id"]: r for r in store.studio_resort("Elsewhere")["tracks"]}
    assert rows[t]["warnings"] == []  # the stale "outside" of the old resort is gone
