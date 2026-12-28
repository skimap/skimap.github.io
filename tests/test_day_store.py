import json
import os
import re
import sqlite3
import threading

import pytest

from day.store import ACCOUNTS_PER_IP, DayStore, StoreError, UPLOADS_PER_ACCOUNT, UPLOADS_PER_IP

SECRET = b"s" * 32
DAY = 86400
T0 = 1_800_000_000  # a fixed UTC moment, 2027-01-15


class Clock:
    def __init__(self, t=T0):
        self.t = float(t)

    def __call__(self):
        return self.t


_days = iter(range(1, 10**6))


def fresh():
    """Original bytes no earlier upload had (the same file twice is refused as a duplicate)."""
    return b"<gpx>%d</gpx>" % next(_days)


def result(n=2, start=None, shift=0.0):
    """A cleaned day. Each call is a different day (its start moves by a day) unless `start` is given,
    so storing several never trips the duplicate check by accident."""
    if start is None:
        start = T0 + next(_days) * DAY
    parts = []
    for k in range(n):
        parts.append({
            "points": [(47.0 + k + shift, 12.0, 2000.0 - i * 5, i * 10) for i in range(5)],
            "drop": 20.0,
            "length": 200.0,
        })
    return {"parts": parts, "season": "2026-27", "dropped_jumps": 0, "left_out": [],
            "start": start}


@pytest.fixture
def clock():
    return Clock()


@pytest.fixture
def store(tmp_path, clock):
    return DayStore(str(tmp_path / "data"), SECRET, {"owner1"}, clock=clock)


def code(exc):
    return (exc.value.status, exc.value.code)


def test_creates_dirs_and_paths(tmp_path, clock):
    path = tmp_path / "a" / "b"
    DayStore(str(path), SECRET, set(), clock=clock)
    assert (path / "day.db").is_file()
    assert (path / "originals").is_dir()


def test_account_limit_per_ip_and_rollover(store, clock):
    for _ in range(ACCOUNTS_PER_IP):
        store.create_account("1.1.1.1")
    with pytest.raises(StoreError) as e:
        store.create_account("1.1.1.1")
    assert code(e) == (429, "account_limit")
    store.create_account("2.2.2.2")
    clock.t += DAY
    store.create_account("1.1.1.1")


def test_account_created_is_utc_date(store, clock):
    a = store.create_account("1.1.1.1")
    db = sqlite3.connect(os.path.join(store.path, "day.db"))
    (created,) = db.execute("select created from accounts where id=?", (a,)).fetchone()
    assert created == "2027-01-15"


def test_google_account_is_stable_and_not_stored_raw(tmp_path, clock):
    s = DayStore(str(tmp_path / "d"), SECRET, set(), clock=clock)
    sub = "1234567890123456789"
    a = s.account_for_google(sub, "1.1.1.1")
    assert s.account_for_google(sub, "9.9.9.9") == a
    assert s.account_for_google("other", "1.1.1.1") != a
    s.new_session(a)
    s.add_upload(a, "1.1.1.1", b"<gpx/>", result())
    s.close()
    for name in os.listdir(tmp_path / "d"):
        p = tmp_path / "d" / name
        if p.is_file():
            assert sub.encode() not in p.read_bytes()
    s2 = DayStore(str(tmp_path / "d"), SECRET, set(), clock=clock)
    assert s2.account_for_google(sub, "1.1.1.1") == a
    other = DayStore(str(tmp_path / "d2"), b"x" * 32, set(), clock=clock)
    assert other.account_for_google(sub, "1.1.1.1") != a


def test_google_new_accounts_count_toward_ip_limit(store):
    for i in range(ACCOUNTS_PER_IP):
        store.account_for_google(f"sub{i}", "1.1.1.1")
    with pytest.raises(StoreError) as e:
        store.account_for_google("sub-new", "1.1.1.1")
    assert code(e) == (429, "account_limit")
    store.account_for_google("sub0", "1.1.1.1")  # existing sign-in is not limited


def test_no_iso_timestamps_or_clear_ip_in_db(store, tmp_path):
    a = store.create_account("203.0.113.7")
    tok = store.new_session(a)
    store.new_challenge("login")
    store.add_credential(a, b"cid", b"key", 0)
    store.add_upload(a, "203.0.113.7", b"<gpx/>", result())
    store.close()
    db = sqlite3.connect(os.path.join(store.path, "day.db"))
    for (table,) in db.execute("select name from sqlite_master where type='table'").fetchall():
        for row in db.execute(f"select * from {table}"):
            for v in row:
                if isinstance(v, str):
                    assert not re.search(r"\d{4}-\d\d-\d\dT\d\d", v), (table, v)
                    assert "203.0.113.7" not in v
                    assert tok not in v
    raw = open(os.path.join(store.path, "day.db"), "rb").read()
    assert b"203.0.113.7" not in raw


def test_session_roundtrip_hash_only_and_expiry(store, clock):
    a = store.create_account("1.1.1.1")
    tok = store.new_session(a)
    assert store.account_for_token(tok) == a
    assert store.account_for_token("nope") is None
    db = sqlite3.connect(os.path.join(store.path, "day.db"))
    assert tok not in repr(db.execute("select * from sessions").fetchall())
    clock.t += 180 * DAY - 1
    assert store.account_for_token(tok) == a
    clock.t += 1
    assert store.account_for_token(tok) is None


def test_end_session(store):
    a = store.create_account("1.1.1.1")
    tok = store.new_session(a)
    store.end_session(tok)
    assert store.account_for_token(tok) is None


def test_credentials(store):
    a = store.create_account("1.1.1.1")
    assert store.credential(b"c1") is None
    store.add_credential(a, b"c1", b"cose", 5)
    assert store.credential(b"c1") == (a, b"cose", 5)
    store.update_sign_count(b"c1", 9)
    assert store.credential(b"c1") == (a, b"cose", 9)


def test_challenge_single_use_and_ttl(store, clock):
    c = store.new_challenge("login")
    assert isinstance(c, bytes) and len(c) == 32
    assert store.take_challenge("register", c) is False  # wrong kind
    assert store.take_challenge("login", c) is True
    assert store.take_challenge("login", c) is False
    c2 = store.new_challenge("login")
    clock.t += 299
    assert store.take_challenge("login", c2) is True
    c3 = store.new_challenge("login")
    clock.t += 300
    assert store.take_challenge("login", c3) is False
    assert store.take_challenge("login", b"x" * 32) is False


def test_upload_roundtrip_and_original_file(store, clock):
    a = store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", b"<gpx>data</gpx>", result(2))
    assert up["parts"] == 2 and up["season"] == "2026-27"
    f = os.path.join(store.path, "originals", up["id"] + ".gpx.gz")
    import gzip
    assert gzip.decompress(open(f, "rb").read()) == b"<gpx>data</gpx>"
    assert os.listdir(os.path.join(store.path, "originals")) == [up["id"] + ".gpx.gz"]
    assert store.uploads_of(a) == [
        {"id": up["id"], "added": "2027-01-15", "date": None, "season": "2026-27", "parts": 2, "resort": None,
         "km": 0.0, "status": "tonight", "sketch": store.uploads_of(a)[0]["sketch"],
         "mine": True, "reported": False}]
    sketch = store.uploads_of(a)[0]["sketch"]  # lon, lat: first part's first point, last part's last point
    assert len(sketch) <= 48 and sketch[0] == [12.0, 47.0] and sketch[-1] == [12.0, 48.0]
    assert store.uploads_of("someone") == []


def test_upload_limit_per_account_exact_and_rollover(store, clock):
    a = store.create_account("1.1.1.1")
    for i in range(UPLOADS_PER_ACCOUNT):
        store.add_upload(a, f"10.0.{i // 200}.{i % 200}", fresh(), result(1))
    with pytest.raises(StoreError) as e:
        store.add_upload(a, "10.9.9.9", fresh(), result(1))
    assert code(e) == (429, "upload_limit")
    assert len(os.listdir(os.path.join(store.path, "originals"))) == UPLOADS_PER_ACCOUNT
    clock.t += DAY
    store.add_upload(a, "10.0.0.99", fresh(), result(1))


def test_daily_limits_allow_a_season_batch(store):
    assert (UPLOADS_PER_ACCOUNT, UPLOADS_PER_IP) == (100, 150)
    a = store.create_account("1.1.1.1")
    for _ in range(100):
        store.add_upload(a, "2.2.2.2", fresh(), result(1))
    with pytest.raises(StoreError) as e:
        store.add_upload(a, "2.2.2.2", fresh(), result(1))
    assert code(e) == (429, "upload_limit")


def test_upload_limit_per_ip_exact(store):
    accounts = [store.create_account(f"9.9.9.{i}") for i in range(3)]
    n = 0
    for k in range(UPLOADS_PER_IP):
        store.add_upload(accounts[k % 2], "5.5.5.5", fresh(), result(1))
        n += 1
    assert n == UPLOADS_PER_IP
    with pytest.raises(StoreError) as e:
        store.add_upload(accounts[2], "5.5.5.5", fresh(), result(1))
    assert code(e) == (429, "upload_limit")
    store.add_upload(accounts[2], "6.6.6.6", fresh(), result(1))


def test_deleting_does_not_refund_daily_limit(store):
    a = store.create_account("1.1.1.1")
    for _ in range(UPLOADS_PER_ACCOUNT):
        up = store.add_upload(a, "1.1.1.1", fresh(), result(1))
        store.delete_upload(up["id"], a)
    with pytest.raises(StoreError) as e:
        store.add_upload(a, "1.1.1.1", fresh(), result(1))
    assert code(e) == (429, "upload_limit")


def test_full(tmp_path, clock):
    s = DayStore(str(tmp_path / "d"), SECRET, set(), clock=clock, max_uploads=2)
    a = s.create_account("1.1.1.1")
    s.add_upload(a, "1.1.1.1", fresh(), result(1))
    up = s.add_upload(a, "1.1.1.1", fresh(), result(1))
    with pytest.raises(StoreError) as e:
        s.add_upload(a, "1.1.1.1", fresh(), result(1))
    assert code(e) == (503, "full")
    s.delete_upload(up["id"], a)
    s.add_upload(a, "1.1.1.1", fresh(), result(1))


def test_delete_upload_permissions(store):
    a = store.create_account("1.1.1.1")
    b = store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", fresh(), result())
    with pytest.raises(StoreError) as e:
        store.delete_upload(up["id"], b)
    assert code(e) == (403, "forbidden")
    store.delete_upload(up["id"], "owner1")  # an owner's delete goes to the bin
    assert [u["id"] for u in store.uploads_of(a)] == [up["id"]]  # a visitor still sees it, and can delete it
    assert os.listdir(os.path.join(store.path, "originals")) == [up["id"] + ".gpx.gz"]
    assert store.export() == []
    assert store.track_row("day-" + up["id"])["state"] == "bin"
    own = store.add_upload(a, "1.1.1.1", fresh(), result())  # the uploader's own delete is for real
    store.delete_upload(own["id"], a)
    assert [u["id"] for u in store.uploads_of(a)] == [up["id"]]
    assert os.listdir(os.path.join(store.path, "originals")) == [up["id"] + ".gpx.gz"]
    with pytest.raises(StoreError) as e:
        store.track_row("day-" + own["id"])
    assert code(e) == (404, "not_found")


def test_delete_account_removes_everything(store):
    a = store.create_account("1.1.1.1")
    b = store.create_account("1.1.1.1")
    tok = store.new_session(a)
    store.add_credential(a, b"cid", b"k", 0)
    up = store.add_upload(a, "1.1.1.1", fresh(), result(2))
    keep = store.add_upload(b, "1.1.1.1", b"y", result(1))
    store.report(b, "descent", up["id"] + "-0", "gps_error")
    store.report(a, "segment", "k1", "other")
    store.delete_account(a)
    assert os.listdir(os.path.join(store.path, "originals")) == [keep["id"] + ".gpx.gz"]
    assert store.account_for_token(tok) is None
    assert store.credential(b"cid") is None
    assert store.uploads_of(a) == []
    assert store.hidden_files() == [f"day-{up['id']}-0", f"day-{up['id']}-1"]  # the live build may still hold them
    assert [p["id"] for p in store.export()] == [f"day-{keep['id']}-0"]
    view = store.admin_view()
    assert all(r["target"] != "k1" for r in view["reported"])
    assert all(r["id"] != up["id"] for r in view["recent"])


def test_report_hide_restore_export(store):
    a = store.create_account("1.1.1.1")
    b = store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", fresh(), result(2))
    p0, p1 = up["id"] + "-0", up["id"] + "-1"
    assert [p["id"] for p in store.export()] == ["day-" + p0, "day-" + p1]
    assert store.hidden_files() == []
    store.report(b, "descent", p0, "not_skiing")
    assert store.hidden_files() == ["day-" + p0]
    assert [p["id"] for p in store.export()] == ["day-" + p1]
    view = store.admin_view()
    assert any(r["target"] == p0 and r["kind"] == "descent" for r in view["reported"])
    assert any(r["id"] == up["id"] for r in view["recent"])
    store.admin_action(p0, "restore")
    assert store.hidden_files() == []
    assert [p["id"] for p in store.export()] == ["day-" + p0, "day-" + p1]
    assert all(r["target"] != p0 for r in store.admin_view()["reported"])


def test_export_shape(store):
    a = store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", fresh(), result(1))
    (p,) = store.export()
    assert set(p) == {"id", "season", "official", "points"}
    assert p["official"] is False and p["season"] == "2026-27"
    assert [tuple(x) for x in p["points"]] == result(1)["parts"][0]["points"]
    assert p["id"] == f"day-{up['id']}-0"


def test_official_unreportable_and_unhides(store):
    a = store.create_account("1.1.1.1")
    b = store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", fresh(), result(2))
    p0, p1 = up["id"] + "-0", up["id"] + "-1"
    store.report(b, "descent", p0, "duplicate")
    assert "day-" + p0 in store.hidden_files()
    store.admin_action(p0, "official")
    assert store.hidden_files() == []
    exp = {p["id"]: p for p in store.export()}
    assert exp["day-" + p0]["official"] is True
    c = store.create_account("1.1.1.1")
    with pytest.raises(StoreError) as e:
        store.report(c, "descent", p0, "gps_error")
    assert code(e) == (409, "not_reportable")
    # whole-upload action marks every part
    store.admin_action(up["id"], "official")
    assert all(p["official"] for p in store.export())
    with pytest.raises(StoreError) as e:
        store.report(c, "descent", p1, "gps_error")
    assert code(e) == (409, "not_reportable")


def test_report_errors(store):
    a = store.create_account("1.1.1.1")
    b = store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", fresh(), result(1))
    p0 = up["id"] + "-0"
    for kind, target, reason in [("descent", p0, "other"), ("segment", "k", "gps_error"),
                                 ("descent", p0, ""), ("bogus", "k", "other")]:
        with pytest.raises(StoreError) as e:
            store.report(b, kind, target, reason)
        assert e.value.status == 400
    with pytest.raises(StoreError) as e:
        store.report(b, "descent", p0, "bad")
    assert code(e) == (400, "bad_reason")
    with pytest.raises(StoreError) as e:
        store.report(b, "descent", "nope-0", "gps_error")
    assert code(e) == (409, "not_reportable")
    with pytest.raises(StoreError) as e:
        store.report(b, "segment", "x" * 65, "other")
    assert e.value.status == 400
    with pytest.raises(StoreError) as e:
        store.report(b, "segment", "", "other")
    assert e.value.status == 400
    store.report(b, "descent", p0, "gps_error")
    with pytest.raises(StoreError) as e:
        store.report(b, "descent", p0, "gps_error")
    assert code(e) == (409, "already_reported")
    store.report(b, "segment", "x" * 64, "wrong_steepness")
    with pytest.raises(StoreError) as e:
        store.report(b, "segment", "x" * 64, "not_a_run")
    assert code(e) == (409, "already_reported")


def test_report_limit_exact_and_rollover(store, clock):
    a = store.create_account("1.1.1.1")
    for i in range(20):
        store.report(a, "segment", f"k{i}", "other")
    with pytest.raises(StoreError) as e:
        store.report(a, "segment", "k20", "other")
    assert code(e) == (429, "report_limit")
    clock.t += DAY
    store.report(a, "segment", "k20", "other")


def test_segment_report_in_admin_and_cleared_by_restore(store):
    a = store.create_account("1.1.1.1")
    store.report(a, "segment", "seg-1", "not_a_run")
    rep = store.admin_view()["reported"]
    assert [(r["kind"], r["target"]) for r in rep] == [("segment", "seg-1")]
    store.admin_action("seg-1", "restore")
    assert store.admin_view()["reported"] == []


def test_admin_action_errors(store):
    with pytest.raises(StoreError) as e:
        store.admin_action("nope", "restore")
    assert e.value.status == 404
    a = store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", fresh(), result(1))
    with pytest.raises(StoreError) as e:
        store.admin_action(up["id"], "explode")
    assert e.value.status == 400


def test_is_owner(store):
    assert store.is_owner("owner1") and not store.is_owner("x")


def test_no_timestamps_in_outputs(store):
    a = store.create_account("1.1.1.1")
    b = store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", fresh(), result(1))
    store.report(b, "descent", up["id"] + "-0", "gps_error")
    blob = repr((store.export(), store.hidden_files(), store.uploads_of(a), store.admin_view()))
    assert "2027-01-15T" not in blob and "T10:" not in blob


def test_restore_keeps_report_rows_so_repeat_is_refused(store):
    a = store.create_account("1.1.1.1")
    b = store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", fresh(), result(1))
    p0 = up["id"] + "-0"
    store.report(b, "descent", p0, "gps_error")
    store.admin_action(p0, "restore")
    with pytest.raises(StoreError) as e:
        store.report(b, "descent", p0, "gps_error")
    assert code(e) == (409, "already_reported")
    assert store.hidden_files() == []
    assert [p["id"] for p in store.export()] == ["day-" + p0]
    assert store.admin_view()["reported"] == []
    # another account can still report it, and it shows up again
    c = store.create_account("1.1.1.1")
    store.report(c, "descent", p0, "duplicate")
    assert store.hidden_files() == ["day-" + p0]
    assert store.admin_view()["reported"][0]["reasons"] == {"duplicate": 1}


def test_resolved_segment_report_cannot_be_repeated(store):
    a = store.create_account("1.1.1.1")
    store.report(a, "segment", "seg-1", "other")
    store.admin_action("seg-1", "restore")
    assert store.admin_view()["reported"] == []
    with pytest.raises(StoreError) as e:
        store.report(a, "segment", "seg-1", "other")
    assert code(e) == (409, "already_reported")


def test_delete_upload_drops_reports_of_its_parts(store):
    a = store.create_account("1.1.1.1")
    b = store.create_account("1.1.1.1")
    c = store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", fresh(), result(2))
    other = store.add_upload(a, "1.1.1.1", fresh(), result(1))
    store.report(b, "descent", up["id"] + "-0", "gps_error")
    store.report(c, "descent", up["id"] + "-1", "duplicate")
    store.report(b, "descent", other["id"] + "-0", "gps_error")
    store.delete_upload(up["id"], a)
    assert [r["target"] for r in store.admin_view()["reported"]] == [other["id"] + "-0"]


def test_delete_account_drops_reports_by_others_on_its_parts(store):
    a = store.create_account("1.1.1.1")
    b = store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", fresh(), result(2))
    store.report(b, "descent", up["id"] + "-0", "gps_error")
    store.delete_account(a)
    assert store.admin_view()["reported"] == []


def _fill(store, n_parts, pts_per_part):
    """Insert parts straight into sqlite (a bulk fill, not through add_upload)."""
    text = json.dumps([[47.0 + i * 1e-5, 12.0, 2000.0 - i * 0.1, i] for i in range(pts_per_part)],
                      separators=(",", ":"))
    with store._db:
        for k in range(n_parts):
            store._db.execute("insert into uploads(id, account, added, season) values(?,?,?,?)",
                              (f"u{k}", "a", "2027-01-15", "2026-27"))
            store._db.execute("insert into parts(id, upload, n, points) values(?,?,?,?)",
                              (f"u{k}-0", f"u{k}", 0, text))
    return len(text)


def test_export_stream_is_the_stored_text_and_valid_json(store):
    a = store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", fresh(), result(2))
    store.report(store.create_account("1.1.1.1"), "descent", up["id"] + "-1", "gps_error")
    body = b"".join(store.export_stream())
    out = json.loads(body)
    assert out == {"priority": [], "parts": store.export(), "archive": [], "decisions": [], "imported": False,
                   "missing": [], "off_map": 0, "removed": ["day-" + up["id"] + "-1"], "names": []}
    assert [p["id"] for p in out["parts"]] == ["day-" + up["id"] + "-0"]
    assert b"".join(store.export_stream()) == body


def test_export_stream_empty(store):
    assert json.loads(b"".join(store.export_stream())) == {
        "priority": [], "parts": [], "archive": [], "decisions": [], "imported": False, "missing": [], "off_map": 0,
        "removed": [], "names": []}


def test_a_staff_members_own_binned_upload_leaves_their_days(tmp_path):
    s = DayStore(str(tmp_path / "d"), SECRET, {"owner1"}, clock=Clock(), editors={"editor1"})
    kept = s.add_upload("editor1", "1.1.1.1", fresh(), result())
    gone = s.add_upload("editor1", "1.1.1.1", b"other", result())
    s.track_action("editor1", "day-" + gone["id"], "bin", {})
    assert [u["id"] for u in s.uploads_of("editor1")] == [kept["id"]]
    s.track_action("editor1", "day-" + gone["id"], "restore", {})
    assert [u["id"] for u in s.uploads_of("editor1")] == [kept["id"], gone["id"]]


def test_export_memory_stays_flat_as_uploads_grow(store):
    import tracemalloc
    size = _fill(store, 600, 1000)
    total = 0
    tracemalloc.start()
    for chunk in store.export_stream():
        total += len(chunk)  # discard, like a socket
    peak = tracemalloc.get_traced_memory()[1]
    tracemalloc.stop()
    assert total > 600 * size
    assert peak < 5_000_000, peak  # a few batches, whatever the total


def test_deleting_the_reporter_keeps_the_report_and_the_part_restorable(store):
    a = store.create_account("1.1.1.1")
    b = store.create_account("1.1.1.1")
    c = store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", fresh(), result(2))
    p0 = up["id"] + "-0"
    store.report(b, "descent", p0, "not_skiing")
    store.report(c, "descent", p0, "gps_error")
    store.report(b, "segment", "k1", "other")
    store.delete_account(b)
    store.delete_account(c)
    assert "day-" + p0 in store.hidden_files()
    (item,) = [r for r in store.admin_view()["reported"] if r["target"] == p0]
    assert item["hidden"] is True and sum(item["reasons"].values()) >= 1
    assert all(r["target"] != "k1" for r in store.admin_view()["reported"])
    assert not store._db.execute("select 1 from reports where account in (?,?)", (b, c)).fetchall()
    store.admin_action(p0, "restore")
    assert store.hidden_files() == []
    assert all(r["target"] != p0 for r in store.admin_view()["reported"])


def test_segment_targets_are_safe_ids(store):
    b = store.create_account("1.1.1.1")
    for bad in ["a b", "a/b", "é", "a.b", "x" * 65, "", "a\n"]:
        with pytest.raises(StoreError) as e:
            store.report(b, "segment", bad, "other")
        assert code(e) == (400, "bad_target"), bad
    store.report(b, "segment", "Ab_9-" + "x" * 59, "other")


# ---------------- duplicate check ----------------

def day_with(n_points, start, offset=0):
    """A day walking east, one point every 10 s (so one time-place key each), `offset` points in."""
    pts = [(47.0005, 12.00075 + (offset + i) * 0.0015, 2000.0 - i, i * 10) for i in range(n_points)]
    return {"parts": [{"points": pts, "drop": 20.0, "length": 200.0}], "season": "2026-27",
            "dropped_jumps": 0, "left_out": [], "start": start, "starts": [start]}


def test_the_same_file_twice_is_a_duplicate(store):
    a, b = store.create_account("1.1.1.1"), store.create_account("2.2.2.2")
    store.add_upload(a, "1.1.1.1", b"same", result(1, start=T0))
    with pytest.raises(StoreError) as e:
        store.add_upload(a, "1.1.1.1", b"same", result(1, start=T0 + 7 * DAY))
    assert code(e) == (409, "duplicate")
    with pytest.raises(StoreError) as e:
        store.add_upload(b, "2.2.2.2", b"same", result(1, start=T0 + 9 * DAY))
    assert code(e) == (409, "duplicate")
    assert len(os.listdir(store._originals)) == 1  # nothing stored for the refusals


def fixture_day(name="lift_and_runs"):
    from day.clean import clean_day
    from day.gpx import parse_gpx
    gpx = open(os.path.join(os.path.dirname(__file__), "fixtures", "day", name + ".gpx"), "rb").read()
    return gpx, clean_day(parse_gpx(gpx))


def moved(day, north_m=0.0, east_m=0.0, later_s=0, noise_m=0.0, decimals=None):
    """The same day recorded again: shifted, started later, with GPS noise, or rounded."""
    import random
    rng = random.Random(7)
    parts = []
    for part in day["parts"]:
        pts = []
        for lat, lon, ele, t in part["points"]:
            lat += (north_m + rng.uniform(-noise_m, noise_m)) / 111_000.0
            lon += (east_m + rng.uniform(-noise_m, noise_m)) / 75_000.0
            if decimals is not None:
                lat, lon = round(lat, decimals), round(lon, decimals)
            pts.append((lat, lon, ele, t))
        parts.append({**part, "points": pts})
    starts = [s + later_s for s in day["starts"]]
    return {**day, "parts": parts, "start": starts[0], "starts": starts}


def test_a_reexport_of_the_same_recording_is_a_duplicate(store):
    a = store.create_account("1.1.1.1")
    gpx, day = fixture_day()
    store.add_upload(a, "1.1.1.1", gpx, day)
    with pytest.raises(StoreError) as e:
        store.add_upload(a, "1.1.1.1", gpx + b"<!-- other app -->", moved(day))
    assert code(e) == (409, "duplicate")


def test_the_same_recording_rounded_to_5_decimals_is_a_duplicate(store):
    a = store.create_account("1.1.1.1")
    gpx, day = fixture_day()
    store.add_upload(a, "1.1.1.1", gpx, day)
    with pytest.raises(StoreError) as e:
        store.add_upload(a, "1.1.1.1", gpx + b" ", moved(day, decimals=5))
    assert code(e) == (409, "duplicate")


@pytest.mark.parametrize("name", ["one_run", "gap_split", "gps_jump", "lift_and_runs", "loop_glitch_end",
                                  "loop_glitch_start", "loop_to_base"])
@pytest.mark.parametrize("later_s", [0, 240])
def test_a_companion_on_the_same_runs_is_not_a_duplicate(store, name, later_s):
    a, b = store.create_account("1.1.1.1"), store.create_account("2.2.2.2")
    gpx, day = fixture_day(name)
    store.add_upload(a, "1.1.1.1", gpx, day)
    friend = moved(day, east_m=25.0, later_s=later_s, noise_m=8.0)
    up = store.add_upload(b, "2.2.2.2", gpx + b"<!-- friend -->", friend)
    assert up["parts"] == len(day["parts"])


def test_two_different_days_are_not_duplicates(store):
    a = store.create_account("1.1.1.1")
    gpx, day = fixture_day()
    store.add_upload(a, "1.1.1.1", gpx, day)
    store.add_upload(a, "1.1.1.1", gpx + b" ", moved(day, later_s=7 * DAY))


def test_a_mostly_matching_upload_is_a_duplicate_but_half_is_not(store):
    a = store.create_account("1.1.1.1")
    store.add_upload(a, "1.1.1.1", b"one", day_with(10, T0))
    again = day_with(10, T0)
    again["parts"][0]["points"][9] = (46.9, 11.9, 1.0, 90)  # 9 of 10 keys shared: 90 %
    with pytest.raises(StoreError) as e:
        store.add_upload(a, "1.1.1.1", b"two", again)
    assert code(e) == (409, "duplicate")
    half = day_with(10, T0)
    half["parts"][0]["points"][5:] = [(46.9, 11.9, 1.0, i * 10) for i in range(5, 10)]
    assert store.add_upload(a, "1.1.1.1", b"three", half)["parts"] == 1


def test_a_different_day_at_the_same_place_is_not(store):
    a = store.create_account("1.1.1.1")
    store.add_upload(a, "1.1.1.1", b"one", day_with(10, T0))
    up = store.add_upload(a, "1.1.1.1", b"two", day_with(10, T0 + 3 * 300))
    assert up["parts"] == 1


def test_deleting_an_upload_frees_its_day(store):
    a = store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", b"one", day_with(10, T0))
    store.delete_upload(up["id"], a)
    store.add_upload(a, "1.1.1.1", b"one", day_with(10, T0))
    assert store._db.execute("select count(*) from fingerprints where upload=?", (up["id"],)).fetchone()[0] == 0


def test_backfill_fingerprints_old_uploads_and_skips_bad_ones(store, caplog):
    from day.clean import clean_day
    from day.gpx import parse_gpx
    gpx = open(os.path.join(os.path.dirname(__file__), "fixtures", "day", "one_run.gpx"), "rb").read()
    a = store.create_account("1.1.1.1")
    good = store.add_upload(a, "1.1.1.1", gpx, clean_day(parse_gpx(gpx)))
    bad = store.add_upload(a, "1.1.1.1", b"<gpx/>", result(1))
    store._db.execute("delete from fingerprints")
    store._db.commit()
    with open(store._original_path(bad["id"]), "wb") as f:
        f.write(b"not gzip at all")
    unparsable = store.add_upload(a, "1.1.1.1", b"<gpx>nothing</gpx>", result(1))
    store._db.execute("delete from fingerprints")
    store._db.commit()
    with caplog.at_level("WARNING", logger="day.store"):
        assert store.backfill_fingerprints(lambda b: clean_day(parse_gpx(b))) == 1
    assert "skipped 2" in caplog.text  # the corrupt one and the one that does not parse
    assert unparsable["id"] in caplog.text
    with pytest.raises(StoreError) as e:
        store.add_upload(a, "1.1.1.1", gpx, clean_day(parse_gpx(gpx)))
    assert code(e) == (409, "duplicate")
    assert good["id"]


def test_backfill_gives_old_uploads_the_time_place_keys_and_drops_old_kinds(store):
    a = store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", b"one", day_with(10, T0))
    # a database the earlier version backfilled: file, slot and cell rows, no tp rows
    store._db.execute("delete from fingerprints where kind='tp'")
    store._db.executemany("insert into fingerprints(upload, kind, value) values(?,?,?)",
                          [(up["id"], "slot", "s"), (up["id"], "cell", "c1"), (up["id"], "cell", "c2")])
    store._db.commit()
    assert store.backfill_fingerprints(lambda b: day_with(10, T0)) == 1
    kinds = dict(store._db.execute("select kind, count(*) from fingerprints where upload=? group by kind",
                                   (up["id"],)).fetchall())
    assert kinds == {"file": 1, "tp": 10}
    assert store.backfill_fingerprints(lambda b: day_with(10, T0)) == 0  # nothing left to do
    a2 = store.create_account("2.2.2.2")
    with pytest.raises(StoreError) as e:
        store.add_upload(a2, "2.2.2.2", b"other bytes", day_with(10, T0))
    assert code(e) == (409, "duplicate")


def test_backfill_does_not_hold_the_store_lock_while_cleaning(store):
    a = store.create_account("1.1.1.1")
    store.add_upload(a, "1.1.1.1", b"one", day_with(10, T0))
    store._db.execute("delete from fingerprints")
    store._db.commit()
    seen = []

    def clean(_):
        done = threading.Event()
        threading.Thread(target=lambda: (store.create_account("9.9.9.9"), done.set())).start()
        seen.append(done.wait(5))  # another request gets the lock while we clean
        return day_with(10, T0)

    assert store.backfill_fingerprints(clean) == 1
    assert seen == [True]


def test_backfill_skips_an_upload_deleted_meanwhile(store):
    a = store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", b"one", day_with(10, T0))
    store._db.execute("delete from fingerprints")
    store._db.commit()

    def clean(_):
        store.delete_upload(up["id"], a)
        return day_with(10, T0)

    assert store.backfill_fingerprints(clean) == 0
    assert store._db.execute("select count(*) from fingerprints").fetchone()[0] == 0


def test_two_same_day_uploads_at_once_store_only_one(store):
    accounts = [store.create_account("1.1.1.1"), store.create_account("2.2.2.2")]
    barrier = threading.Barrier(2)
    outcomes = []

    def go(account, ip):
        barrier.wait()
        try:
            store.add_upload(account, ip, b"same", day_with(10, T0))
            outcomes.append("stored")
        except StoreError as e:
            outcomes.append((e.status, e.code))

    threads = [threading.Thread(target=go, args=(accounts[i], f"{i + 1}.{i + 1}.{i + 1}.{i + 1}")) for i in range(2)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert sorted(map(str, outcomes)) == sorted(["stored", str((409, "duplicate"))])


def test_backfill_treats_a_vanished_original_as_gone_not_skipped(store, caplog):
    a = store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", b"one", day_with(10, T0))
    store._db.execute("delete from fingerprints")
    store._db.commit()
    os.remove(store._original_path(up["id"]))
    with caplog.at_level("INFO", logger="day.store"):
        assert store.backfill_fingerprints(lambda b: day_with(10, T0)) == 0
    assert "gone" in caplog.text and "skipped" not in caplog.text


def test_push_subscriptions_are_capped_per_owner(tmp_path, clock):
    store = DayStore(str(tmp_path / "data"), SECRET, {"owner1", "owner2"}, clock=clock)
    for i in range(5):
        clock.t += 1
        store.add_push("owner1", f"https://fcm.googleapis.com/{i}")
    store.add_push("owner2", "https://fcm.googleapis.com/other")
    clock.t += 1
    store.add_push("owner1", "https://fcm.googleapis.com/5")
    eps = store.push_endpoints()
    assert "https://fcm.googleapis.com/0" not in eps
    assert len([e for e in eps if e != "https://fcm.googleapis.com/other"]) == 5
    assert "https://fcm.googleapis.com/other" in eps
    # adding the same endpoint again is not a new one
    store.add_push("owner1", "https://fcm.googleapis.com/5")
    assert len(store.push_endpoints()) == 6
    # remove only removes the caller's own
    store.remove_push("owner2", "https://fcm.googleapis.com/1")
    assert "https://fcm.googleapis.com/1" in store.push_endpoints()
    store.remove_push("owner1", "https://fcm.googleapis.com/1")
    assert "https://fcm.googleapis.com/1" not in store.push_endpoints()
    store.drop_push("https://fcm.googleapis.com/other")
    assert "https://fcm.googleapis.com/other" not in store.push_endpoints()
    store.delete_account("owner1")
    assert store.push_endpoints() == []


def test_a_former_owner_gets_no_pushes_and_is_pruned_at_start(tmp_path, clock):
    path = str(tmp_path / "data")
    first = DayStore(path, SECRET, {"owner1", "owner2"}, clock=clock)
    first.add_push("owner1", "https://fcm.googleapis.com/a")
    first.add_push("owner2", "https://fcm.googleapis.com/b")
    first.close()
    second = DayStore(path, SECRET, {"owner1"}, clock=clock)
    assert second.push_endpoints() == ["https://fcm.googleapis.com/a"]
    assert second._db.execute("select count(*) from push_subs").fetchone()[0] == 1
    second._owners.add("owner2")  # filtered on read too, not only pruned at start
    second.add_push("owner2", "https://fcm.googleapis.com/c")
    second._owners.discard("owner2")
    assert second.push_endpoints() == ["https://fcm.googleapis.com/a"]


def test_push_subs_of_a_database_that_still_has_the_added_column(tmp_path, clock):
    path = tmp_path / "data"
    path.mkdir()
    db = sqlite3.connect(str(path / "day.db"))
    db.execute("create table push_subs(account text not null, endpoint text primary key, added real not null)")
    db.execute("insert into push_subs values('owner1','https://fcm.googleapis.com/old',5.0)")
    db.commit()
    db.close()
    store = DayStore(str(path), SECRET, {"owner1"}, clock=clock)
    store.add_push("owner1", "https://fcm.googleapis.com/new")
    store.add_push("owner1", "https://fcm.googleapis.com/old")  # re-adding moves it last
    assert store.push_endpoints() == ["https://fcm.googleapis.com/new", "https://fcm.googleapis.com/old"]


def test_upload_track_for_its_owner_and_site_owners_only(store):
    a = store.create_account("1.1.1.1")
    b = store.create_account("1.1.1.1")
    res = result()
    up = store.add_upload(a, "1.1.1.1", fresh(), res)
    track = store.upload_track(up["id"], a)
    assert [p["points"] for p in track["parts"]] == [[list(pt) for pt in part["points"]] for part in res["parts"]]
    assert track["season"] == res["season"]
    assert store.upload_track(up["id"], "owner1") == track
    with pytest.raises(StoreError) as e:
        store.upload_track(up["id"], b)
    assert code(e) == (403, "forbidden")
    with pytest.raises(StoreError) as e:
        store.upload_track("nope", a)
    assert e.value.status == 404


def test_upload_track_of_a_part_id(store):
    a = store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", fresh(), result())
    part_id = f'{up["id"]}-0'
    assert store.upload_track(part_id, "owner1")["id"] == up["id"]


# ---------------- per-track reports ----------------

def _track_view(store, target):
    return next(r for r in store.admin_view()["reported"] if r["kind"] == "track" and r["target"] == target)


def test_reporting_a_visitor_track_hides_every_part_until_restored(store):
    a, b = store.create_account("1.1.1.1"), store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", fresh(), result(2))
    store.report(b, "track", "day-" + up["id"], "gps_error")
    assert store.hidden_files() == ["day-" + up["id"] + "-0", "day-" + up["id"] + "-1"]
    assert store.export() == []
    item = _track_view(store, "day-" + up["id"])
    assert item["hidden"] is True and item["archive"] is False and item["reasons"] == {"gps_error": 1}
    store.admin_track("day-" + up["id"], "restore")
    assert store.hidden_files() == [] and len(store.export()) == 2
    assert all(r["target"] != "day-" + up["id"] for r in store.admin_view()["reported"])


def test_an_official_visitor_track_is_queued_not_hidden(store):
    a, b = store.create_account("1.1.1.1"), store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", fresh(), result(2))
    store.admin_action(up["id"], "official")
    store.report(b, "track", "day-" + up["id"], "duplicate")
    assert store.hidden_files() == []
    assert _track_view(store, "day-" + up["id"])["official"] is True
    store.admin_track("day-" + up["id"], "hide")
    assert len(store.hidden_files()) == 2


def test_an_archive_track_is_queued_and_hidden_only_by_the_owner(store):
    b = store.create_account("1.1.1.1")
    store.report(b, "track", "Mátra 5", "wrong_place")
    assert store.hidden_files() == []
    item = _track_view(store, "Mátra 5")
    assert item["archive"] is True and item["hidden"] is False and item["official"] is False
    store.admin_track("Mátra 5", "hide")
    assert store.hidden_files() == ["Mátra 5"]
    assert all(r["target"] != "Mátra 5" for r in store.admin_view()["reported"])
    store.admin_track("Mátra 5", "restore")
    assert store.hidden_files() == []


def test_dismiss_resolves_without_changing_the_map(store):
    a, b = store.create_account("1.1.1.1"), store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", fresh(), result(1))
    store.report(b, "track", "day-" + up["id"], "not_skiing")
    store.admin_track("day-" + up["id"], "dismiss")
    assert store.admin_view()["reported"] == []
    assert store.hidden_files() == ["day-" + up["id"] + "-0"]  # dismiss keeps what the report did


def test_track_report_errors(store):
    a, b = store.create_account("1.1.1.1"), store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", fresh(), result(1))
    for target, want in [("day-nope", (404, "not_found")), ("", (400, "bad_target")), ("a/b", (400, "bad_target")),
                         ("x.gpx", (400, "bad_target")), ("a\nb", (400, "bad_target")), ("x" * 121, (400, "bad_target")),
                         (["x"], (400, "bad_target"))]:
        with pytest.raises(StoreError) as e:
            store.report(b, "track", target, "gps_error")
        assert code(e) == want, target
    with pytest.raises(StoreError) as e:
        store.report(b, "track", "day-" + up["id"], "wrong_steepness")
    assert code(e) == (400, "bad_reason")
    store.report(b, "track", "day-" + up["id"], "gps_error")
    with pytest.raises(StoreError) as e:
        store.report(b, "track", "day-" + up["id"], "duplicate")
    assert code(e) == (409, "already_reported")
    with pytest.raises(StoreError) as e:
        store.admin_track("day-" + up["id"], "explode")
    assert code(e) == (400, "bad_action")
    with pytest.raises(StoreError) as e:
        store.admin_track("never reported", "hide")
    assert code(e) == (404, "not_found")


def test_deleting_an_upload_drops_its_track_reports(store):
    a, b = store.create_account("1.1.1.1"), store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", fresh(), result(1))
    store.report(b, "track", "day-" + up["id"], "gps_error")
    store.delete_upload(up["id"], a)
    assert store.admin_view()["reported"] == []


def test_a_track_report_outlives_the_reporters_account(store):
    a, b = store.create_account("1.1.1.1"), store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", fresh(), result(1))
    store.report(b, "track", "day-" + up["id"], "gps_error")
    store.delete_account(b)
    assert _track_view(store, "day-" + up["id"])["hidden"] is True


def test_priority_roundtrip_keeps_order(store):
    assert store.priority() == []
    store.set_priority(["b", "a"])
    assert store.priority() == ["b", "a"]
    store.set_priority(["c", "a"])
    assert store.priority() == ["c", "a"]
    store.set_priority([])
    assert store.priority() == []


@pytest.mark.parametrize("bad", ["x", [1], ["a b"], ["a", "a"], ["x%d" % i for i in range(101)], [""]])
def test_priority_rejects_bad_lists(store, bad):
    store.set_priority(["keep", "me"])
    with pytest.raises(StoreError) as e:
        store.set_priority(bad)
    assert (e.value.status, e.value.code) == (400, "bad_priority")
    assert store.priority() == ["keep", "me"]


def test_export_carries_the_priority(store):
    store.set_priority(["z", "y"])
    body = json.loads(b"".join(store.export_stream()))
    assert body["priority"] == ["z", "y"] and body["parts"] == []
    assert store.export() == []


def test_a_visitors_binned_upload_stays_in_their_days_and_can_be_deleted(store):
    a = store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", fresh(), result())
    store.track_action("owner1", "day-" + up["id"], "bin", {})
    assert [u["id"] for u in store.uploads_of(a)] == [up["id"]]
    store.delete_upload(up["id"], a)


def test_staff_uploads_skip_account_and_ip_limits(tmp_path, clock):
    store = DayStore(str(tmp_path / "data"), SECRET, {"owner1"}, clock=clock, editors={"editor1"})
    for who in ("editor1", "owner1"):
        for _ in range(UPLOADS_PER_IP + 1):
            store.add_upload(who, "3.3.3.3", fresh(), result(1))
        store.check_upload_allowed(who, "3.3.3.3")
    visitor = store.create_account("4.4.4.4")
    for _ in range(UPLOADS_PER_ACCOUNT):
        store.add_upload(visitor, "4.4.4.4", fresh(), result(1))
    with pytest.raises(StoreError) as e:
        store.add_upload(visitor, "4.4.4.4", fresh(), result(1))
    assert code(e) == (429, "upload_limit")


def _hide_parts_like_the_studio(store, upload_id):
    with store._db:
        store._db.execute("update parts set hidden=1 where upload=?", (upload_id,))


def test_uploads_rows_carry_km_status_and_sketch(store, clock):
    a = store.create_account("1.1.1.1")
    old = store.add_upload(a, "1.1.1.1", fresh(), result(2))
    clock.t += 3 * DAY
    moving = result(2)
    for part in moving["parts"]:
        part["points"] = [(47.0 + i * 0.001, 12.0 + i * 0.001, 2000.0 - i * 5, i * 10) for i in range(5)]
    new = store.add_upload(a, "1.1.1.1", fresh(), moving)
    rows = {u["id"]: u for u in store.uploads_of(a)}
    assert rows[old["id"]]["status"] == "map" and rows[new["id"]]["status"] == "tonight"
    row = rows[new["id"]]
    from day.tracks import track_km
    pieces = [[list(p) for p in part["points"]] for part in moving["parts"]]
    assert row["km"] == round(sum(track_km([pc]) for pc in pieces), 1) > 0
    assert 2 <= len(row["sketch"]) <= 48 and all(len(pt) == 2 for pt in row["sketch"])
    assert row["sketch"][0] == [12.0, 47.0] and row["sketch"][1] == [12.001, 47.001]  # [lon, lat]


def test_a_day_added_last_evening_waits_until_a_map_holds_it(store, clock):
    a = store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", fresh(), result(2))
    clock.t += DAY  # past midnight: the nightly build has not published yet
    assert store.uploads_of(a)[0]["status"] == "tonight"
    store.set_on_map([up["id"]])
    assert store.uploads_of(a)[0]["status"] == "map"


def test_a_database_from_before_on_map_opens(tmp_path, clock):
    path = str(tmp_path / "old")
    s = DayStore(path, SECRET, {"owner1"}, clock=clock)
    a = s.create_account("1.1.1.1")
    up = s.add_upload(a, "1.1.1.1", fresh(), result(2))
    with s._db:
        s._db.execute("alter table day_waiting drop column on_map")
    s.close()
    again = DayStore(path, SECRET, {"owner1"}, clock=clock)
    assert again.waiting_uploads() == [up["id"]] and again.uploads_of(a)[0]["status"] == "tonight"
    again.set_on_map([up["id"]])
    assert again.uploads_of(a)[0]["status"] == "map"
    again.close()


def test_sketch_is_thinned_to_at_most_48_points(store):
    a = store.create_account("1.1.1.1")
    big = result(2)
    for part in big["parts"]:
        part["points"] = [(47.0 + i * 1e-4, 12.0, 2000.0, i) for i in range(400)]
    store.add_upload(a, "1.1.1.1", fresh(), big)
    assert len(store.uploads_of(a)[0]["sketch"]) <= 48


def test_user_hide_is_own_only_and_reversible(store):
    a = store.create_account("1.1.1.1")
    b = store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", fresh(), result(2))
    ids = ["day-" + up["id"] + "-0", "day-" + up["id"] + "-1"]
    assert [p["id"] for p in store.export()] == ids
    with pytest.raises(StoreError) as e:
        store.set_user_hidden(up["id"], b, True)
    assert code(e) == (403, "forbidden")
    with pytest.raises(StoreError) as e:
        store.set_user_hidden("nope", a, True)
    assert code(e) == (404, "not_found")
    store.set_user_hidden(up["id"], a, True)
    assert store.uploads_of(a)[0]["status"] == "hidden"
    assert store.export() == []
    store.set_user_hidden(up["id"], a, False)
    assert store.uploads_of(a)[0]["status"] == "tonight"
    assert [p["id"] for p in store.export()] == ids


def test_editor_hidden_parts_stay_hidden_after_user_unhide(store):
    a = store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", fresh(), result(2))
    _hide_parts_like_the_studio(store, up["id"])
    store.set_user_hidden(up["id"], a, True)
    store.set_user_hidden(up["id"], a, False)
    assert store.uploads_of(a)[0]["status"] == "hidden"
    assert store.export() == []


def test_user_hidden_migration_on_old_db(tmp_path, clock):
    path = tmp_path / "data"
    s = DayStore(str(path), SECRET, {"owner1"}, clock=clock)
    a = s.create_account("1.1.1.1")
    up = s.add_upload(a, "1.1.1.1", fresh(), result(2))
    s._db.execute("alter table uploads drop column user_hidden")
    s._db.commit()
    s._db.close()
    again = DayStore(str(path), SECRET, {"owner1"}, clock=clock)
    assert [u["id"] for u in again.uploads_of(a)] == [up["id"]]
    again.set_user_hidden(up["id"], a, True)
    assert again.uploads_of(a)[0]["status"] == "hidden"


def test_an_edited_day_is_not_exported_while_the_user_hides_it(tmp_path, clock):
    s = DayStore(str(tmp_path / "d"), SECRET, {"owner1"}, clock=clock)
    up = s.add_upload("owner1", "1.1.1.1", fresh(), result(2))
    s.track_action("owner1", "day-" + up["id"], "edits", {"edits": {"keep": [1, 9]}})

    def exported():
        return json.loads(b"".join(s.export_stream()))["parts"]
    assert exported()
    s.set_user_hidden(up["id"], "owner1", True)
    assert exported() == []
    s.set_user_hidden(up["id"], "owner1", False)
    assert exported()


def test_status_follows_the_tracks_state_on_the_map(tmp_path, clock):
    s = DayStore(str(tmp_path / "d"), SECRET, {"owner1"}, clock=clock)
    up = s.add_upload("owner1", "1.1.1.1", fresh(), result(2))
    assert s.uploads_of("owner1")[0]["status"] == "tonight"
    with s._db:
        s._db.execute("update tracks set state='unsorted' where id=?", ("day-" + up["id"],))
    assert s.uploads_of("owner1")[0]["status"] == "hidden"
    with s._db:
        s._db.execute("update tracks set state='bin' where id=?", ("day-" + up["id"],))
    assert s.uploads_of("owner1") == []  # staff do not list binned days
    visitor = s.create_account("1.1.1.1")
    mine = s.add_upload(visitor, "1.1.1.1", fresh(), result(2))
    with s._db:
        s._db.execute("update tracks set state='bin' where id=?", ("day-" + mine["id"],))
    assert s.uploads_of(visitor)[0]["status"] == "hidden"  # a visitor still lists it, and it is off the map


def test_the_export_names_day_parts_that_left_the_map(tmp_path, clock):
    s = DayStore(str(tmp_path / "d"), SECRET, {"owner1"}, clock=clock)

    def add(who, content):
        return s.add_upload(who, "1.1.1.1", content, result(2))["id"]
    visitor = s.create_account("1.1.1.1")
    kept, binned, hidden, mine = add("owner1", b"a"), add("owner1", b"b"), add("owner1", b"c"), add(visitor, b"d")
    edited = add("owner1", b"e")
    assert s.export_all()["removed"] == []
    s.track_action("owner1", "day-" + binned, "bin", {})
    _hide_parts_like_the_studio(s, hidden)
    s.set_user_hidden(mine, visitor, True)
    pieces = s.track_points("day-" + edited)["pieces"]
    first, total = len(pieces[0]), sum(map(len, pieces))
    s.track_action("owner1", "day-" + edited, "edits", {"edits": {"keep": [first, total - 1]}})  # part 0 goes
    gone = {f"day-{u}-{n}" for u in (binned, hidden, mine) for n in (0, 1)} | {f"day-{edited}-0"}
    body = s.export_all()
    assert set(body["removed"]) == gone and len(body["removed"]) == len(gone)
    assert {p["id"] for p in body["parts"]} == {f"day-{kept}-0", f"day-{kept}-1", f"day-{edited}-1"}


def _gone(store):
    return sorted(r[0] for r in store._db.execute("select id from gone_parts"))


def test_parts_deleted_for_good_stay_in_removed_for_60_days(tmp_path, clock):
    s = DayStore(str(tmp_path / "d"), SECRET, {"owner1"}, clock=clock, editors={"editor1"})
    a, b = s.create_account("1.1.1.1"), s.create_account("1.1.1.1")

    def add(who):
        return s.add_upload(who, "1.1.1.1", fresh(), result(2))["id"]
    own, account, staff, kept = add(a), add(b), add("editor1"), add(a)
    s.delete_upload(own, a)
    s.delete_account(b)
    s.delete_upload(staff, "editor1")  # to the bin
    s.empty_bin("owner1")              # and out of it
    gone = sorted(f"day-{u}-{n}" for u in (own, account, staff) for n in (0, 1))
    assert s.export_all()["removed"] == gone
    assert ["day-" + i for i in _gone(s)] == gone
    # nothing but the part's id and when
    assert [r[1] for r in s._db.execute("pragma table_info(gone_parts)")] == ["id", "at"]
    assert {r[0] for r in s._db.execute("select at from gone_parts")} == {int(clock.t)}
    clock.t += 60 * DAY
    s.sweep()
    assert s.export_all()["removed"] == gone
    clock.t += 1
    s.sweep()
    assert s.export_all()["removed"] == [] and _gone(s) == []
    assert [p["id"] for p in s.export()] == [f"day-{kept}-0", f"day-{kept}-1"]


def test_a_part_that_exists_again_on_the_map_is_not_removed(tmp_path, clock):
    s = DayStore(str(tmp_path / "d"), SECRET, {"owner1"}, clock=clock)
    up = s.add_upload("owner1", "1.1.1.1", fresh(), result(2))["id"]
    with s._db:
        s._remember_gone([f"{up}-0", f"{up}-7"])
    assert s.export_all()["removed"] == [f"day-{up}-7"]


def test_deleted_and_self_hidden_days_are_listed_hidden(store):
    """After "Back to the previous map" the live build may still hold them: the app filters by this list."""
    a, b = store.create_account("1.1.1.1"), store.create_account("1.1.1.1")
    ids = {name: store.add_upload(who, "1.1.1.1", name.encode(), result(2))["id"]
           for name, who in [("kept", a), ("deleted", a), ("hidden", a), ("leaving", b)]}

    def parts(*names):
        return sorted(f"day-{ids[n]}-{i}" for n in names for i in (0, 1))
    assert store.hidden_files() == []
    store.delete_upload(ids["deleted"], a)
    assert sorted(store.hidden_files()) == parts("deleted")
    store.set_user_hidden(ids["hidden"], a, True)
    assert sorted(store.hidden_files()) == parts("deleted", "hidden")
    store.set_user_hidden(ids["hidden"], a, False)
    assert sorted(store.hidden_files()) == parts("deleted")
    store.delete_account(b)
    assert sorted(store.hidden_files()) == parts("deleted", "leaving")  # part ids, nothing about the account


# ---------------- devices for "your day is on the map" ----------------

def _ep(name):
    return f"https://fcm.googleapis.com/{name}"


def _day_endpoints(store):
    return [r[0] for r in store._db.execute("select endpoint from day_push order by rowid")]


def test_day_devices_are_capped_per_account_and_removed_by_their_own_account_only(store):
    a, b = store.create_account("1.1.1.1"), store.create_account("1.1.1.1")
    for i in range(6):
        store.add_day_push(a, _ep(i))
    store.add_day_push(a, _ep(1))  # the same again is not a new one, and moves it last
    assert _day_endpoints(store) == [_ep(i) for i in (2, 3, 4, 5, 1)]
    store.remove_day_push(b, _ep(2))
    assert _ep(2) in _day_endpoints(store)
    store.remove_day_push(a, _ep(2))
    assert _ep(2) not in _day_endpoints(store)


def test_each_use_of_an_address_has_its_own_switch(store):
    store.add_push("owner1", _ep("x"))
    store.add_day_push("owner1", _ep("x"))
    assert store.push_uses("owner1", _ep("x")) == ["owner", "day"]
    assert store.push_uses("someone", _ep("x")) == []
    store.queue_push("map_old")
    store.remove_push("owner1", _ep("x"))
    assert store.push_uses("owner1", _ep("x")) == ["day"]
    assert store.take_push(_ep("x")) == ["map_old"]  # the address is still in use: its note stays
    store.add_push("owner1", _ep("x"))
    store.queue_push("map_old")
    store.remove_day_push("owner1", _ep("x"))
    assert store.push_uses("owner1", _ep("x")) == ["owner"]
    assert store.take_push(_ep("x")) == ["map_old"]


def test_orphan_notes_go_only_when_neither_table_has_the_address(store):
    a = store.create_account("1.1.1.1")
    store.add_day_push(a, _ep("x"))
    up = store.add_upload(a, "1.1.1.1", fresh(), result())
    assert store.day_landed([up["id"]]) == [_ep("x")]
    with store._db:
        store._drop_orphan_notes()
    assert store._db.execute("select kind from push_notes").fetchall() == [("day:" + up["id"],)]
    store.remove_day_push(a, _ep("x"))
    assert store._db.execute("select count(*) from push_notes").fetchone()[0] == 0


def test_a_gone_address_leaves_both_tables(store):
    store.add_push("owner1", _ep("x"))
    store.add_day_push("owner1", _ep("x"))
    store.drop_push(_ep("x"))
    assert store.push_endpoints() == [] and _day_endpoints(store) == []


def test_day_devices_go_with_the_account_and_move_on_a_merge(store):
    a, b = store.create_account("1.1.1.1"), store.create_account("1.1.1.1")
    for i in range(3):
        store.add_day_push(a, _ep(f"a{i}"))
        store.add_day_push(b, _ep(f"b{i}"))
    up = store.add_upload(b, "1.1.1.1", fresh(), result())
    store.merge_accounts(a, b)
    assert len(_day_endpoints(store)) == 5  # at most 5 per person, the oldest goes
    assert all(store.push_uses(a, e) == ["day"] for e in _day_endpoints(store))
    assert store.waiting_uploads() == [up["id"]]
    store.delete_account(a)
    assert _day_endpoints(store) == []


def test_pruning_former_owners_keeps_day_devices(tmp_path, clock):
    path = str(tmp_path / "data")
    first = DayStore(path, SECRET, {"owner1"}, clock=clock)
    first.add_push("owner1", _ep("x"))
    first.add_day_push("owner1", _ep("x"))
    first.queue_push("map_old")
    first.close()
    second = DayStore(path, SECRET, set(), clock=clock)
    assert _day_endpoints(second) == [_ep("x")]
    assert second.take_push(_ep("x")) == ["map_old"]
    second.close()


# ---------------- the date of the ski day ----------------

def test_the_date_is_kept_for_its_own_account_and_sets_the_season(store):
    a = store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", fresh(), result(1), date="2025-02-14")
    assert up["season"] == "2024-25"
    (mine,) = store.uploads_of(a)
    assert (mine["date"], mine["added"], mine["season"]) == ("2025-02-14", "2027-01-15", "2024-25")


def test_the_date_goes_nowhere_else(store):
    a = store.create_account("1.1.1.1")
    up = store.add_upload(a, "1.1.1.1", fresh(), result(1), date="2025-02-14")
    elsewhere = repr((store.export(), store.hidden_files(), store.admin_view(), store.upload_track(up["id"], a)))
    assert "2025-02-14" not in elsewhere
    assert store.track_row("day-" + up["id"])["date"] == "2025-02-14"  # the Studio, for owners and editors
    assert b"2025-02-14" not in b"".join(store.export_stream())


@pytest.mark.parametrize("value, ok", [
    ("2000-01-01", True), ("1999-12-31", False), ("2027-01-15", True), ("2027-01-16", True), ("2027-01-17", False),
    ("2026-02-30", False), ("2026-2-3", False), ("", False), ("2026-02-03T10:00", False), ("２０26-02-03", False)])
def test_which_dates_are_taken(store, value, ok):  # the clock says 2027-01-15; a phone in the east is a day ahead
    if ok:
        assert store.ski_date(value) == value
        return
    with pytest.raises(StoreError) as e:
        store.ski_date(value)
    assert code(e) == (400, "bad_date")


def test_dates_of_older_uploads_come_from_their_originals(tmp_path, clock, caplog):
    from day.clean import clean_day
    from day.gpx import parse_gpx
    gpx = open(os.path.join(os.path.dirname(__file__), "fixtures", "day", "one_run.gpx"), "rb").read()
    path = str(tmp_path / "data")
    s = DayStore(path, SECRET, set(), clock=clock)
    a = s.create_account("1.1.1.1")
    s.add_upload(a, "1.1.1.1", gpx, clean_day(parse_gpx(gpx)))
    s.add_upload(a, "1.1.1.1", b"<gpx>nothing</gpx>", result(1))
    s.add_upload(a, "1.1.1.1", fresh(), result(1), date="2025-03-01")
    s._db.execute("update uploads set date=null where date!='2025-03-01'")
    s._db.commit()
    with caplog.at_level("WARNING", logger="day.store"):
        assert s.backfill_dates() == 1
    assert "skipped" in caplog.text
    assert [u["date"] for u in s.uploads_of(a)] == ["2026-02-01", None, "2025-03-01"]
    # a database made before the date was kept
    s._db.execute("alter table uploads drop column date")
    s._db.commit()
    s._db.close()
    again = DayStore(path, SECRET, set(), clock=clock)
    assert [u["date"] for u in again.uploads_of(a)] == [None, None, None]
    assert again.backfill_dates() == 1
