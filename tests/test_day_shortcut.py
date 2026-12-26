"""The key of the iPhone shortcut: what it can do, and everything it must not be able to do."""
import threading
from pathlib import Path

import pytest

from day.server import make_server
from day.shortcut import SAID, language, said_added, said_not
from day.store import ADD_KEY_TTL_S, UPLOADS_PER_ACCOUNT, UPLOADS_PER_ADD_KEY, DayStore, StoreError
from tests.test_day_server import EXPORT, FIX, GPX, ORIGIN, Api


class Clock:
    now = 1_770_000_000

    def __call__(self):
        return self.now


@pytest.fixture
def world(tmp_path):
    """(api, store, clock) with one resort, Kaprun-like, at the fixture's place."""
    clock = Clock()
    store = DayStore(str(tmp_path / "data"), b"s" * 32, ["owner"], clock=clock)
    server = make_server(0, [ORIGIN], store, None, None, EXPORT, clock=clock)
    server.key_limiter.clock = clock
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield Api(server.server_address[1]), store, clock
    server.shutdown()
    server.server_close()
    store.close()


def person(store, ip="1.1.1.1"):
    account = store.create_account(ip)
    return account, store.new_session(account)


def make_key(api, session):
    st, out, _ = api.call("POST", "/day/add-key", token=session)
    assert st == 201
    return out["secret"]


def send(api, key, body=GPX, lang="en-GB,en;q=0.9"):
    st, out, headers = api.call("POST", "/day/shortcut", raw=body, token=key, headers={"Accept-Language": lang})
    assert st == 200 and headers["Content-Type"] == "text/plain; charset=utf-8"
    return out.decode()


def test_the_key_adds_a_day_to_its_account(world):
    api, store, _ = world
    account, session = person(store)
    key = make_key(api, session)
    assert api.call("GET", "/day/add-key", token=session)[1] == {"key": {"made": "2026-02-02", "used": None, "days": 0}}
    assert "1 descent added" in send(api, key)
    days = store.uploads_of(account)
    assert len(days) == 1 and days[0]["status"] == "tonight" and days[0]["date"] == "2026-02-01"
    seen = api.call("GET", "/day/add-key", token=session)[1]["key"]
    assert seen["days"] == 1 and seen["used"].startswith("2026-02-02T")
    assert key not in str(seen)
    assert send(api, key, lang="hu-HU") == SAID["hu"]["duplicate"]


def test_the_key_is_good_for_nothing_else(world):
    api, store, _ = world
    _, session = person(store)
    key = make_key(api, session)
    send(api, key)
    day = api.call("GET", "/day/uploads", token=session)[1]["uploads"][0]["id"]
    for method, path, body in [
            ("GET", "/day/me", None), ("GET", "/day/uploads", None), ("POST", "/day/uploads", None),
            ("GET", f"/day/uploads/{day}", None), ("DELETE", f"/day/uploads/{day}", None),
            ("POST", f"/day/uploads/{day}/hide", {"hidden": True}), ("DELETE", "/day/account", None),
            ("GET", "/day/passkeys", None), ("POST", "/day/logout", None), ("POST", "/day/logout/others", None),
            ("POST", "/day/link/passkey/register/start", {}), ("GET", "/day/add-key", None), ("POST", "/day/add-key", None),
            ("DELETE", "/day/add-key", None), ("POST", "/day/reports", {"kind": "track", "target": "x", "reason": "other"}),
            ("GET", "/day/admin", None), ("GET", "/day/studio/log", None), ("GET", "/day/export", None)]:
        st, _, _ = api.call(method, path, body, token=key, raw=GPX if path == "/day/uploads" and method == "POST" else None)
        assert st == 401, (method, path)
    assert len(api.call("GET", "/day/uploads", token=session)[1]["uploads"]) == 1


def test_an_owners_key_is_no_stronger(world):
    api, store, _ = world
    with store._db:
        store._db.execute("insert into accounts(id, created) values('owner', '2026-01-01')")
    session = store.new_session("owner")
    key = make_key(api, session)
    assert api.call("GET", "/day/admin", token=session)[0] == 200
    assert api.call("GET", "/day/admin", token=key)[0] == 401
    for _ in range(UPLOADS_PER_ADD_KEY):
        assert send(api, key, b"<gpx/>") == SAID["en"][""]
    assert send(api, key) == SAID["en"]["upload_limit"]


def test_a_session_is_not_a_key(world):
    api, store, _ = world
    _, session = person(store)
    for token in (session, "", "x", EXPORT):
        assert send(api, token) == SAID["en"]["bad_key"]


def test_the_key_has_a_small_daily_limit_and_counts_in_the_persons(world):
    api, store, clock = world
    account, session = person(store)
    key = make_key(api, session)
    for _ in range(UPLOADS_PER_ADD_KEY):
        send(api, key, b"<gpx/>")  # a failed attempt counts too
    assert send(api, key) == SAID["en"]["upload_limit"]
    assert store.uploads_of(account) == []
    assert api.call("POST", "/day/uploads", raw=GPX, token=session)[0] == 201  # the person still can
    assert store._count("upload_account", account) == UPLOADS_PER_ADD_KEY + 1 < UPLOADS_PER_ACCOUNT
    clock.now += 86400
    assert send(api, key) == SAID["en"]["duplicate"]


def test_the_key_adds_nothing_once_the_persons_day_is_full(world, monkeypatch):
    api, store, clock = world
    monkeypatch.setattr("day.store.UPLOADS_PER_ACCOUNT", 3)
    account, session = person(store)
    key = make_key(api, session)
    for _ in range(2):
        api.call("POST", "/day/uploads", raw=b"<gpx/>", token=session)
    send(api, key, b"<gpx/>")
    assert send(api, key) == SAID["en"]["upload_limit"]
    assert send(api, make_key(api, session)) == SAID["en"]["upload_limit"]  # nor does a new key
    assert api.call("POST", "/day/uploads", raw=GPX, token=session)[0] == 429
    assert store.uploads_of(account) == []
    clock.now += 86400
    assert "added" in send(api, make_key(api, session))


def test_a_new_key_does_not_give_a_new_limit_for_the_address(world, monkeypatch):
    api, store, _ = world
    monkeypatch.setattr("day.store.UPLOADS_PER_IP", 15)
    _, session = person(store)
    said = []
    for _ in range(4):
        key = make_key(api, session)
        said += [send(api, key, b"<gpx/>") for _ in range(5)]
    assert said.count(SAID["en"]["upload_limit"]) == 5


@pytest.mark.parametrize("end", ["off", "new", "others", "passkey", "account", "year"])
def test_what_ends_a_key(world, end):
    api, store, clock = world
    account, session = person(store)
    key = make_key(api, session)
    if end == "off":
        assert api.call("DELETE", "/day/add-key", token=session)[0] == 204
        assert api.call("GET", "/day/add-key", token=session)[1] == {"key": None}
    elif end == "new":
        assert make_key(api, session) != key
    elif end == "others":
        assert api.call("POST", "/day/logout/others", token=session)[0] == 204
    elif end == "passkey":
        store.add_credential(account, b"a", b"k", 0)
        store.add_credential(account, b"b", b"k", 0)
        store.remove_passkey(account, store.passkeys(account)[0]["id"], keep=session)
    elif end == "account":
        assert api.call("DELETE", "/day/account", token=session)[0] == 204
    else:
        clock.now += ADD_KEY_TTL_S
        assert store.add_key_of(account) is None
    assert send(api, key) == SAID["en"]["bad_key"]


def test_signing_out_on_one_phone_keeps_the_key_and_use_keeps_it_alive(world):
    api, store, clock = world
    _, session = person(store)
    key = make_key(api, session)
    api.call("POST", "/day/logout", token=session)
    clock.now += ADD_KEY_TTL_S - 100
    assert "added" in send(api, key)
    clock.now += ADD_KEY_TTL_S - 100
    assert send(api, key) == SAID["en"]["duplicate"]
    store.sweep()
    assert store.account_for_add_key(key)
    clock.now += 200
    store.sweep()
    assert store._db.execute("select count(*) from add_keys").fetchone() == (0,)


def test_joined_accounts_keep_the_key(world):
    api, store, _ = world
    a, _ = person(store)
    b, session = person(store, "2.2.2.2")
    key = make_key(api, session)
    store.merge_accounts(a, b)
    send(api, key)
    assert len(store.uploads_of(a)) == 1


def test_only_a_hash_of_the_key_is_kept(world):
    api, store, _ = world
    _, session = person(store)
    key = make_key(api, session)
    send(api, key)
    assert len(key) >= 43  # 256 bits
    assert key not in "\n".join(store._db.iterdump())


def test_guessing_keys_stops_but_the_real_key_goes_on(world):
    api, store, clock = world
    _, session = person(store)
    key = make_key(api, session)
    said = [send(api, f"guess-{i}", b"x") for i in range(62)]
    assert said[0] == SAID["en"]["bad_key"] and said[-1] == SAID["en"]["too_many_requests"]
    assert "added" in send(api, key)


def test_harmful_and_useless_files_are_turned_away(world):
    api, store, _ = world
    account, session = person(store)
    key = make_key(api, session)
    evil = b'<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY lol "lol">]>' + GPX.split(b"?>", 1)[1]
    assert send(api, key, evil) == SAID["en"][""]
    assert send(api, key, b"PK\x03\x04zip") == SAID["en"][""]
    assert send(api, key, b"\x0e\x20\x00\x00\x00\x00\x00\x00.FIT\x00\x00", "hu") == SAID["hu"][""]
    assert send(api, key, b"") == SAID["en"][""]
    assert send(api, key, (FIX / "flat_walk.gpx").read_bytes()) == SAID["en"]["no_skiing"]
    assert store.uploads_of(account) == []


def test_a_mistake_of_the_server_is_a_sentence_too_and_tells_nothing(world, monkeypatch, capfd):
    api, store, _ = world
    _, session = person(store)
    key = make_key(api, session)
    monkeypatch.setattr(store, "add_upload", lambda *a, **k: 1 / 0)
    assert send(api, key) == SAID["en"]["server_error"]
    err = capfd.readouterr().err
    assert "ZeroDivisionError" in err and key not in err


def test_the_sentences():
    assert set(SAID["hu"]) == set(SAID["en"])
    assert language("hu-HU,hu;q=0.9,en;q=0.8") == "hu"
    assert language("de-AT") == language(None) == "en"
    assert said_added(12, "Kaprun", "2026-02-01", "hu").startswith("Kaprun, 2026. 02. 01.: 12 lesiklás hozzáadva.")
    assert said_added(1, None, None, "en").startswith("1 descent added.")
    assert said_added(2, None, "2026-02-01", "en").startswith("2026-02-01: 2 descents added.")
    assert said_not("too_many_parts", "en") == SAID["en"]["too_long"]
    for code in ("not_gpx", "doctype", "no_time", "length_required"):
        assert said_not(code, "hu") == SAID["hu"][""]


def test_new_key_store_error_types(world):
    _, store, _ = world
    account, _ = person(store)
    _, hashed = store.account_for_add_key(store.new_add_key(account))
    for _ in range(UPLOADS_PER_ADD_KEY):
        store.count_add_key_attempt(account, hashed, "9.9.9.9")
    with pytest.raises(StoreError) as e:
        store.check_add_key_allowed(account, hashed, "9.9.9.9")
    assert e.value.status == 429


def test_a_restored_backup_does_not_switch_a_key_on_again(world):
    _, store, _ = world
    account, _ = person(store)
    key = store.new_add_key(account)
    before = store._db.execute("select * from add_keys").fetchall()
    store.drop_add_key(account)
    kept = store.new_add_key(account)
    store._db.executemany("insert into add_keys values(?,?,?,?,?)", before)  # as the older day.db would bring it back
    assert store.account_for_add_key(key)
    assert store.apply_deleted() == 1
    assert store.account_for_add_key(key) is None and store.account_for_add_key(kept)
    noted = (Path(store.path) / "deleted.txt").read_text()
    assert key not in noted
