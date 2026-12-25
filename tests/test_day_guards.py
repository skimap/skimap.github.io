"""What keeps the day server up and the map whole: limits on reports and requests, leftovers, sessions and passkeys."""
import http.client
import json
import os
from http.server import BaseHTTPRequestHandler, HTTPServer
from threading import Thread

import pytest

import day.server
import day.store
from day import webpush
from day.store import (BACKUP_TTL_S, HIDES_PER_ACCOUNT, HIDES_PER_DAY, HIDES_PER_IP, LEFT_BIN_TTL_S, STAFF_SESSION_TTL_S,
                       DayStore, StoreError)
from tests.test_day_server import ec_k, env, rsa_k, signed_in  # noqa: F401 (fixtures)
from tests.test_day_store import DAY, SECRET, clock, code, fresh, result, store  # noqa: F401 (fixtures)


def add(store, account, n=2, ip="1.1.1.1"):
    return store.add_upload(account, ip, fresh(), result(n), counted=True)["id"]


def track(uid):
    return "day-" + uid


# -- reports --

def test_one_person_cannot_empty_the_map(store, clock):
    author = store.create_account("9.9.9.9")
    days = [add(store, author) for _ in range(HIDES_PER_DAY + 5)]
    off = lambda: sum(d["status"] == "hidden" for d in store.uploads_of(author))
    one = store.create_account("1.1.1.1")
    said = [store.report(one, "track", track(d), "gps_error", "1.1.1.1") for d in days[:HIDES_PER_ACCOUNT + 2]]
    assert said == [True] * HIDES_PER_ACCOUNT + [False] * 2 and off() == HIDES_PER_ACCOUNT
    other = store.create_account("1.1.1.1")             # a second account from the same address changes nothing
    assert not store.report(other, "track", track(days[-1]), "gps_error", "1.1.1.1") and HIDES_PER_IP <= HIDES_PER_ACCOUNT
    for i, d in enumerate(days):                        # many addresses: the whole site has a limit
        a = store.create_account(f"10.0.0.{i}")
        store.report(a, "track", track(d), "gps_error", f"10.0.0.{i}")
    assert off() == HIDES_PER_DAY
    assert len(store.admin_view()["reported"]) == len(days)  # every report still reaches the owner
    clock.t += DAY
    late = store.create_account("3.3.3.3")
    left = next(d["id"] for d in store.uploads_of(author) if d["status"] != "hidden")
    assert store.report(late, "track", track(left), "gps_error", "3.3.3.3")


def test_a_reported_day_says_so_to_its_owner(store):
    a, b = store.create_account("1.1.1.1"), store.create_account("2.2.2.2")
    uid = add(store, a)
    store.report(b, "track", track(uid), "gps_error", "2.2.2.2")
    assert [(d["status"], d["reported"]) for d in store.uploads_of(a)] == [("hidden", True)]
    store.admin_track(track(uid), "restore")
    store.set_user_hidden(uid, a, True)
    assert [(d["status"], d["reported"]) for d in store.uploads_of(a)] == [("hidden", False)]


# -- the person's own list --

def test_the_list_reads_the_points_once_and_again_after_a_change(store, monkeypatch):
    a = store.create_account("1.1.1.1")
    uid = add(store, a)
    first = store.uploads_of(a)
    monkeypatch.setattr(store, "_summarise", lambda uid: pytest.fail("read again"))
    assert store.uploads_of(a) == first
    monkeypatch.undo()
    with store._db:
        store._db.execute("update parts set points=? where id=?", (json.dumps([[47, 12, 1, 0], [47.1, 12, 0, 9]]), uid + "-0"))
    assert store.uploads_of(a)[0]["km"] == 11.1 != first[0]["km"]
    with store._db:
        store._db.execute("delete from parts where id=?", (uid + "-0",))
    assert store.uploads_of(a)[0]["km"] == 0.0


def test_too_many_requests_of_one_account_are_refused_but_not_a_staff_members(env, ec_k, monkeypatch):
    api, store, server = env
    server.api_limiter = day.server.RateLimiter(3, 600)
    t1, t2 = signed_in(api, ec_k, b"g1"), signed_in(api, ec_k, b"g2")
    store._editors.add(store.account_for_token(t2))
    seen = [api.call("GET", "/day/uploads", token=t1)[0] for _ in range(5)]
    assert seen == [200] * 3 + [429] * 2
    assert {api.call("GET", "/day/uploads", token=t2)[0] for _ in range(5)} == {200}


# -- leftovers --

def test_deleting_a_day_deletes_its_backup_and_old_backups_go(store, clock):
    from day.reclean import BACKUP_SQL
    a = store.create_account("1.1.1.1")
    gone, kept, newer = add(store, a), add(store, a), add(store, a)
    store._db.executescript(BACKUP_SQL)
    left = lambda: [r[0] for r in store._db.execute("select upload from reclean_backup order by run")]
    with store._db:
        store._db.executemany("insert into reclean_backup(run, upload, parts_json) values(?,?,'[]')",
                              [(1, gone), (2, kept), (3, newer), (4, "deleted-before")])
    store.delete_upload(gone, a)
    assert left() == [kept, newer, "deleted-before"]
    store.log_note("reclean", "reclean", "reclean", "2", role="owner")
    clock.t += BACKUP_TTL_S + 1
    store.log_note("reclean", "reclean", "reclean", "3", role="owner")
    store.sweep()
    assert left() == [newer]


def test_days_of_a_staff_member_who_left_go_for_good_after_a_month(store, clock):
    store._editors.add("ed")
    with store._db:
        store._db.execute("insert into accounts(id, created) values('ed', '2027-01-01')")
    uid = add(store, "ed")
    other = add(store, store.create_account("2.2.2.2"))
    store._owners.add("own")
    store.delete_upload(other, "own")                   # binned by staff, its account still there: only the owner empties
    store.delete_account("ed")
    ids = lambda: {r[0] for r in store._db.execute("select id from uploads")}
    clock.t += LEFT_BIN_TTL_S - 1
    store.sweep()
    assert ids() == {uid, other}
    clock.t += 2
    store.sweep()
    assert ids() == {other} and not os.path.exists(store._original_path(uid))


def test_a_full_disk_leaves_nothing_behind(store, monkeypatch):
    a = store.create_account("1.1.1.1")

    def full(*args):
        raise OSError(28, "No space left on device")
    monkeypatch.setattr(day.store.os, "replace", full)
    with pytest.raises(OSError):
        add(store, a)
    assert os.listdir(store._originals) == [] and store.uploads_of(a) == []


def test_no_upload_is_taken_when_the_disk_is_nearly_full(store, monkeypatch):
    a = store.create_account("1.1.1.1")
    monkeypatch.setattr(store, "free_bytes", lambda: day.store.MIN_FREE_BYTES - 1)
    with pytest.raises(StoreError) as e:
        add(store, a)
    assert code(e) == (503, "full") and store.admin_view()["disk_low"] is True


def test_the_sweep_removes_what_a_crash_left_and_nothing_else(store, clock):
    a = store.create_account("1.1.1.1")
    uid = add(store, a)

    def leave(name, age):
        path = os.path.join(store._originals, name)
        open(path, "wb").close()
        os.utime(path, (clock.t - age, clock.t - age))
    os.utime(store._original_path(uid), (clock.t - 9999,) * 2)
    leave("half.gpx.gz.tmp", 9999)
    leave("lost.gpx.gz", 9999)
    leave("fresh.gpx.gz", 10)
    store.sweep()
    assert sorted(os.listdir(store._originals)) == sorted([uid + ".gpx.gz", "fresh.gpx.gz"])
    for i in range(6):                                  # a database from another day: do not empty the folder
        leave(f"many{i}.gpx.gz", 9999)
    store.sweep()
    assert len(os.listdir(store._originals)) == 8


# -- the public list, health --

def test_the_hidden_list_gives_no_names(env, ec_k):
    api, store, server = env
    with store._db:
        store._db.execute("insert into hidden_tracks(name) values('Mátra 5')")
    st, got, _ = api.call("GET", "/day/hidden?v=2")
    assert st == 200 and got == {"keys": ["dbb216c04131de10"], "segments": {}}  # also in hidden.test.ts
    assert api.call("GET", "/day/hidden")[1]["files"] == ["Mátra 5"]
    server.clock = lambda: 1801440001  # 2027-02-01: by now every app asks for the short form
    assert api.call("GET", "/day/hidden")[1]["files"] == []


def test_health_fails_with_the_database(env, monkeypatch):
    api, store, _ = env
    assert api.call("GET", "/day/health")[0] == 200
    store._db.close()
    assert api.call("GET", "/day/health")[:2] == (503, {"error": "database"})


def test_health_answers_a_monitor_that_asks_with_head(env):
    api, store, _ = env

    def head(path):
        c = http.client.HTTPConnection(api.base.split("//")[1], timeout=5)
        c.request("HEAD", path)
        r = c.getresponse()
        return r.status, r.read()

    assert head("/day/health") == (200, b"")
    assert head("/day/hidden")[0] == 405
    store._db.close()
    assert head("/day/health") == (503, b"")


# -- sessions and passkeys --

def test_sign_out_everywhere_else(env, ec_k):
    api, store, _ = env
    here = signed_in(api, ec_k, b"s1")
    there = store.new_session(store.account_for_token(here))
    assert api.call("POST", "/day/logout/others", token=here)[0] == 204
    assert api.call("GET", "/day/me", token=here)[0] == 200 and api.call("GET", "/day/me", token=there)[0] == 401


def test_a_lost_phones_passkey_can_be_removed_but_not_the_last(env, ec_k):
    api, store, _ = env
    here = signed_in(api, ec_k, b"k1")
    account = store.account_for_token(here)
    (only,) = api.call("GET", "/day/passkeys", token=here)[1]["passkeys"]
    assert len(only["added"]) == 10 and "k1" not in json.dumps(only)
    assert api.call("DELETE", "/day/passkeys/" + only["id"], token=here)[:2] == (409, {"error": "last_sign_in"})
    store.add_credential(account, b"k2", b"x", 0)
    there = store.new_session(account)
    lost = api.call("GET", "/day/passkeys", token=here)[1]["passkeys"][1]["id"]
    stranger = signed_in(api, ec_k, b"k3")
    assert api.call("DELETE", "/day/passkeys/" + lost, token=stranger)[0] == 404
    assert api.call("DELETE", "/day/passkeys/" + lost, token=here)[0] == 204
    assert store.credential(b"k2") is None and store.account_for_token(there) is None
    assert store.account_for_token(here) == account


def test_staff_sign_in_more_often(store, clock):
    a = store.create_account("1.1.1.1")
    store._editors.add("ed")
    person, staff = store.new_session(a), store.new_session("ed")
    clock.t += STAFF_SESSION_TTL_S
    assert store.account_for_token(person) == a and store.account_for_token(staff) is None


def test_staff_need_a_passkey_that_checks_the_person(env, ec_k, monkeypatch):
    api, store, _ = env
    token = signed_in(api, ec_k, b"u1")
    monkeypatch.setattr("tests.test_day_server.auth_data", lambda flags, count: __import__("tests.test_day_auth", fromlist=["x"]).auth_data(0x01, count))
    assert api.call("POST", "/day/passkey/login/finish", api.login_body(ec_k, b"u1", 2))[0] == 200
    store._owners.add(store.account_for_token(token))
    assert api.call("POST", "/day/passkey/login/finish", api.login_body(ec_k, b"u1", 3))[:2] == (401, {"error": "user_not_verified"})


# -- the studio --

def test_an_editor_undoes_their_own_change_only(env, ec_k):
    api, store, _ = env
    mine, other = signed_in(api, ec_k, b"e1"), signed_in(api, ec_k, b"e2")
    for t in (mine, other):
        store._editors.add(store.account_for_token(t))
    uid = add(store, store.create_account("5.5.5.5"))
    entry = api.call("POST", "/day/studio/track", {"id": track(uid), "action": "bin"}, mine)[1]["log"]
    assert api.call("POST", "/day/studio/undo", {"id": entry}, other)[:2] == (403, {"error": "forbidden"})
    assert api.call("POST", "/day/studio/undo", {"id": entry}, mine)[0] == 204
    assert store.track_row(track(uid))["state"] == "map"


def test_a_new_resort_name_has_to_be_meant(tmp_path, clock):
    store = DayStore(str(tmp_path / "d"), SECRET, {"own"}, clock=clock, resorts=[("Kaprun", 47.2, 12.7)])
    uid = track(add(store, store.create_account("1.1.1.1")))
    with pytest.raises(StoreError) as e:
        store.track_action("own", uid, "meta", {"resort": "Kapurn"})
    assert code(e) == (409, "unknown_resort")
    assert store.track_action("own", uid, "meta", {"resort": "Kaprun"})["resort"] == "Kaprun"
    assert store.track_action("own", uid, "meta", {"resort": "Epleny", "new": True})["resort"] == "Epleny"
    assert store.track_action("own", uid, "meta", {"resort": "Epleny"})["resort"] == "Epleny"  # known by now


def test_the_owners_list_shows_the_state_of_an_upload_and_no_binned_ones(store):
    a = store.create_account("1.1.1.1")
    uid, binned = add(store, a), add(store, a)
    store.delete_upload(binned, "owner1")
    store.admin_action(uid, "official", by="owner1")
    (row,) = store.admin_view()["recent"]
    assert (row["id"], row["official"], row["hidden"], row["resort"]) == (uid, True, False, None)


# -- push --

def test_a_push_does_not_follow_a_redirect(tmp_path):
    seen = []

    class Redirecting(BaseHTTPRequestHandler):
        def do_POST(self):
            seen.append(self.path)
            self.send_response(302)
            self.send_header("Location", "/internal")
            self.end_headers()

        def do_GET(self):
            seen.append(self.path)
            self.send_response(200)
            self.end_headers()

        def log_message(self, *args):
            pass
    srv = HTTPServer(("127.0.0.1", 0), Redirecting)
    Thread(target=srv.serve_forever, daemon=True).start()
    try:
        assert webpush.Pusher(str(tmp_path / "v.pem")).send(f"http://127.0.0.1:{srv.server_port}/push") == 302
    finally:
        srv.shutdown()
        srv.server_close()
    assert seen == ["/push"]
    assert webpush.valid_endpoint("https://web.push.apple.com/x") and webpush.valid_endpoint("https://web.push.apple.com:443/x")
    assert not webpush.valid_endpoint("https://web.push.apple.com:8443/x")


# -- a restored backup --

def test_a_restored_backup_does_not_bring_deleted_days_back(tmp_path, clock):
    import shutil
    from day.snapshot import snapshot
    live, old = tmp_path / "live", tmp_path / "old"
    store = DayStore(str(live), SECRET, set(), clock=clock)
    leaver, stayer = store.create_account("1.1.1.1"), store.create_account("2.2.2.2")
    gone, kept, with_account = add(store, stayer), add(store, stayer), add(store, leaver)
    snapshot(live, old)
    store.delete_upload(gone, stayer)
    store.delete_account(leaver)
    snapshot(live, tmp_path / "latest")
    store.close()
    shutil.copy(tmp_path / "latest" / "deleted.txt", old)   # as docs/setup-backups.md says
    back = DayStore(str(old), SECRET, set(), clock=clock)
    assert len(back.uploads_of(stayer)) == 2
    assert back.apply_deleted() == 3                         # two days and an account
    assert [d["id"] for d in back.uploads_of(stayer)] == [kept]
    assert not back._db.execute("select 1 from accounts where id=?", (leaver,)).fetchone()
    assert sorted(os.listdir(back._originals)) == [kept + ".gpx.gz"] and with_account
    assert back.apply_deleted() == 0


# -- mistakes in the app --

def test_an_app_error_leaves_one_clean_line_and_not_too_many(env, capfd):  # noqa: F811
    api, _, _ = env
    body = {"version": "abc 2026-12-25", "kind": "TypeError", "at": "index-A1.js:1:2\nfake line", "who": "Anna"}
    assert api.call("POST", "/day/oops", body)[0] == 204
    line = [x for x in capfd.readouterr().err.splitlines() if x.startswith("app error:")]
    assert line == ["app error: abc 2026-12-25 | TypeError | index-A1.js:1:2fake line"]
    assert [api.call("POST", "/day/oops", {})[0] for _ in range(10)] == [204] * 9 + [429]
