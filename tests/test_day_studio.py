import pytest

from day.store import DayStore, StoreError
from tests.test_day_store import SECRET, Clock, fresh, result, code


@pytest.fixture
def clock():
    return Clock()


@pytest.fixture
def store(tmp_path, clock):
    return DayStore(str(tmp_path / "data"), SECRET, {"owner1"}, clock=clock, editors={"editor1"})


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
