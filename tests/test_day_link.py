"""Linking sign-in methods to the signed-in account, and merging accounts."""
import time

import pytest
from cryptography.hazmat.primitives.asymmetric import ec

from day.store import FRESH_SIGN_IN_S, SESSION_TTL_S, DayStore, StoreError
from tests.test_day_server import CLIENT_ID, GPX, ec_k, env, rsa_k, signed_in, unb64  # noqa: F401 (fixtures)
import hashlib

from tests.test_day_auth import auth_data, b64u, client_data, ec_cose, jwt, make_reg, sign
from tests.test_day_store import SECRET, code, fresh, result

HDR = {"Content-Type": "application/gpx+xml"}


@pytest.fixture
def store(tmp_path):
    return DayStore(str(tmp_path / "data"), SECRET, {"owner1"})


def account(store, ip="1.1.1.1"):
    return store.create_account(ip)


def test_merge_moves_uploads_credentials_push_and_reports(store):
    a, b = account(store), account(store)
    up = store.add_upload(b, "1.1.1.1", fresh(), result())
    store.add_credential(b, b"b-cred", b"cose", 0)
    store.add_push(b, "https://push/b")
    store.report(b, "descent", up["id"] + "-0", "gps_error")
    b_token = store.new_session(b)
    assert store.merge_accounts(a, b) == a
    assert [u["id"] for u in store.uploads_of(a)] == [up["id"]]
    assert store.credential(b"b-cred")[0] == a
    assert store._db.execute("select account from push_subs where endpoint=?", ("https://push/b",)).fetchone() == (a,)
    assert store._db.execute("select account from reports").fetchall() == [(a,)]
    assert store.account_for_token(b_token) is None
    assert store._db.execute("select 1 from accounts where id=?", (b,)).fetchone() is None
    rows = store._db.execute("select account, action, kind, target, note from log where action='merge'").fetchall()
    assert rows == [(a, "merge", "account", b, 1)]


def test_merge_keeps_one_report_per_target(store):
    a, b = account(store), account(store)
    up = store.add_upload(a, "1.1.1.1", fresh(), result())
    target = up["id"] + "-0"
    store.report(a, "descent", target, "gps_error")
    store.report(b, "descent", target, "gps_error")
    store.merge_accounts(a, b)
    assert store._db.execute("select account, target from reports").fetchall() == [(a, target)]


def test_merge_moves_google(store):
    a, b = account(store), account(store)
    store.set_google(b, "sub-b")
    store.merge_accounts(a, b)
    assert store.account_by_google("sub-b") == a
    assert store.sign_in_methods(a)["google"] is True


def test_merge_refuses_two_google_ids(store):
    a, b = account(store), account(store)
    store.set_google(a, "sub-a")
    store.set_google(b, "sub-b")
    with pytest.raises(StoreError) as e:
        store.merge_accounts(a, b)
    assert code(e) == (409, "google_already_linked")
    assert store.account_by_google("sub-a") == a and store.account_by_google("sub-b") == b


def test_merge_same_account_is_a_no_op(store):
    a = account(store)
    assert store.merge_accounts(a, a) == a
    assert store._db.execute("select 1 from accounts where id=?", (a,)).fetchone()


def test_survivor_prefers_staff(store):
    store._editors.add("ed")
    v = account(store)
    assert store.survivor(v, "owner1") == ("owner1", v)
    assert store.survivor("owner1", v) == ("owner1", v)
    with pytest.raises(StoreError) as e:
        store.survivor("owner1", "ed")
    assert code(e) == (409, "staff_account")
    with pytest.raises(StoreError) as e:
        store.merge_accounts(v, "owner1")
    assert code(e) == (409, "staff_account")


def test_survivor_keeps_the_first_when_neither_is_staff(store):
    a, b = account(store), account(store)
    assert store.survivor(a, b) == (a, b)


def test_sign_in_methods(store):
    a = account(store)
    assert store.sign_in_methods(a) == {"passkeys": 0, "google": False}
    store.add_credential(a, b"c1", b"k", 0)
    store.add_credential(a, b"c2", b"k", 0)
    store.set_google(a, "s")
    assert store.sign_in_methods(a) == {"passkeys": 2, "google": True}


def test_set_google_refuses_a_different_key(store):
    a = account(store)
    store.set_google(a, "s")
    store.set_google(a, "s")  # same key: fine
    with pytest.raises(StoreError) as e:
        store.set_google(a, "other")
    assert code(e) == (409, "google_already_linked")


# -- HTTP --

def google_token(rsa_k, sub):
    now = time.time()
    return jwt(rsa_k, {"iss": "https://accounts.google.com", "aud": CLIENT_ID, "exp": now + 600,
                       "iat": now, "sub": sub})


def google_in(api, rsa_k, sub):
    st, out, _ = api.call("POST", "/day/google", {"credential": google_token(rsa_k, sub)})
    assert st == 200
    return out["token"]


def link_register(api, token, key, cred_id):
    st, o, _ = api.call("POST", "/day/link/passkey/register/start", {}, token)
    assert st == 200
    cd = client_data("webauthn.create", unb64(o["options"]["challenge"]))
    return api.call("POST", "/day/link/passkey/register/finish", {
        "challengeId": o["challengeId"], "clientDataJSON": b64u(cd),
        "attestationObject": b64u(make_reg(key, ec_cose(key), cred_id))}, token)


def link_login(api, token, key, cred_id, count=5):
    st, o, _ = api.call("POST", "/day/link/passkey/login/start", {}, token)
    assert st == 200
    cd = client_data("webauthn.get", unb64(o["options"]["challenge"]))
    ad = auth_data(0x05, count)
    sig = sign(key, ad + hashlib.sha256(cd).digest())
    return api.call("POST", "/day/link/passkey/login/finish", {
        "challengeId": o["challengeId"], "id": b64u(cred_id), "clientDataJSON": b64u(cd),
        "authenticatorData": b64u(ad), "signature": b64u(sig)}, token)


def me(api, token):
    st, out, _ = api.call("GET", "/day/me", token=token)
    assert st == 200
    return out


def upload(api, token):
    st, out, _ = api.call("POST", "/day/uploads", token=token, raw=GPX, headers=HDR)
    assert st == 201
    return out["id"]


def test_link_needs_a_session(env):
    api, _, _ = env
    for path in ("/day/link/passkey/register/start", "/day/link/passkey/register/finish",
                 "/day/link/passkey/login/start", "/day/link/passkey/login/finish", "/day/link/google"):
        st, out, _ = api.call("POST", path, {})
        assert (st, out) == (401, {"error": "sign_in"}), path


def test_link_new_passkey_adds_to_the_signed_in_account(env, rsa_k, ec_k):
    api, _, _ = env
    g = google_in(api, rsa_k, "g1")
    gid = me(api, g)["id"]
    st, out, _ = link_register(api, g, ec_k, b"phone")
    assert (st, out["merged"]) == (200, False) and out["token"]
    st, login, _ = api.call("POST", "/day/passkey/login/finish", api.login_body(ec_k, b"phone", 3))
    assert st == 200 and me(api, login["token"])["id"] == gid
    m = me(api, out["token"])
    assert (m["id"], m["passkeys"], m["google"]) == (gid, 1, True)


def test_link_existing_passkey_merges(env, rsa_k, ec_k):
    api, _, _ = env
    p = signed_in(api, ec_k, b"cred-p")
    pid = me(api, p)["id"]
    uid = upload(api, p)
    g = google_in(api, rsa_k, "g2")
    gid = me(api, g)["id"]
    st, out, _ = link_login(api, g, ec_k, b"cred-p")
    assert (st, out["merged"]) == (200, True)
    assert me(api, out["token"])["id"] == gid != pid
    st, mine, _ = api.call("GET", "/day/uploads", token=out["token"])
    assert [u["id"] for u in mine["uploads"]] == [uid]
    assert api.call("GET", "/day/uploads", token=p)[0] == 401


def test_link_google_sets_or_merges(env, rsa_k, ec_k):
    api, _, _ = env
    p = signed_in(api, ec_k, b"cred-p")
    pid = me(api, p)["id"]
    cred = google_token(rsa_k, "S")
    st, out, _ = api.call("POST", "/day/link/google", {"credential": cred}, p)
    assert (st, out["merged"]) == (200, False)
    assert me(api, p)["google"] is True
    q = signed_in(api, ec.generate_private_key(ec.SECP256R1()), b"cred-q")
    qid = me(api, q)["id"]
    st, out, _ = api.call("POST", "/day/link/google", {"credential": cred}, q)
    assert (st, out["merged"]) == (200, True)
    m = me(api, out["token"])
    assert (m["id"], m["google"], m["passkeys"]) == (qid, True, 2) and qid != pid
    assert api.call("GET", "/day/me", token=p)[0] == 401


def test_link_keeps_the_staff_account(env, rsa_k, ec_k):
    api, store, _ = env
    o = signed_in(api, ec_k, b"cred-o")
    oid = me(api, o)["id"]
    store._owners.add(oid)
    v = google_in(api, rsa_k, "gv")
    st, out, _ = link_login(api, v, ec_k, b"cred-o")
    assert (st, out["merged"]) == (200, True)
    m = me(api, out["token"])
    assert (m["id"], m["owner"], m["google"]) == (oid, True, True)
    assert api.call("GET", "/day/me", token=v)[0] == 401


def test_link_two_staff_accounts_is_refused(env, rsa_k, ec_k):
    api, store, _ = env
    o = signed_in(api, ec_k, b"cred-o")
    v = google_in(api, rsa_k, "gv")
    store._owners.update({me(api, o)["id"], me(api, v)["id"]})
    st, out, _ = link_login(api, v, ec_k, b"cred-o")
    assert (st, out) == (409, {"error": "staff_account"})
    assert me(api, o) and me(api, v)


def test_link_same_login_is_a_no_op(env, ec_k):
    api, _, _ = env
    p = signed_in(api, ec_k, b"cred-p")
    pid = me(api, p)["id"]
    st, out, _ = link_login(api, p, ec_k, b"cred-p")
    assert (st, out["merged"]) == (200, False)
    assert me(api, out["token"])["id"] == pid


def test_link_register_refuses_a_known_credential(env, ec_k):
    api, _, _ = env
    p = signed_in(api, ec_k, b"cred-p")
    st, out, _ = link_register(api, p, ec_k, b"cred-p")
    assert (st, out) == (409, {"error": "credential_exists"})


def test_link_is_rate_limited(env, rsa_k, ec_k):
    api, _, server = env
    p = signed_in(api, ec_k, b"cred-p")
    server.auth_limiter.seen.clear()
    server.auth_limiter.hits = 1
    cred = google_token(rsa_k, "S")
    assert api.call("POST", "/day/link/google", {"credential": cred}, p)[0] == 200
    assert api.call("POST", "/day/link/google", {"credential": cred}, p)[0] == 429


def link_rows(store):
    return store._db.execute("select account, action, kind, target, role from log where action='link'").fetchall()


def test_link_new_passkey_is_logged(env, rsa_k, ec_k):
    api, store, _ = env
    g = google_in(api, rsa_k, "gl1")
    gid = me(api, g)["id"]
    assert link_register(api, g, ec_k, b"phone")[0] == 200
    assert link_rows(store) == [(gid, "link", "passkey", "", "visitor")]


def test_link_new_google_is_logged(env, ec_k, rsa_k):
    api, store, _ = env
    p = signed_in(api, ec_k, b"cred-pl")
    pid = me(api, p)["id"]
    store._owners.add(pid)
    assert api.call("POST", "/day/link/google", {"credential": google_token(rsa_k, "GL")}, p)[0] == 200
    assert link_rows(store) == [(pid, "link", "google", "", "owner")]


def test_link_no_op_is_not_logged(env, ec_k):
    api, store, _ = env
    p = signed_in(api, ec_k, b"cred-p")
    assert link_login(api, p, ec_k, b"cred-p")[0] == 200
    assert link_rows(store) == []


# -- fresh sign-in --

def test_session_age(tmp_path):
    t = [1_800_000_000.0]
    store = DayStore(str(tmp_path / "d"), SECRET, set(), clock=lambda: t[0])
    tok = store.new_session(account(store))
    assert store.session_age(tok) == 0
    t[0] += 125
    assert store.session_age(tok) == 125
    assert store.session_age("unknown") is None
    assert store.session_age(None) is None
    t[0] += SESSION_TTL_S
    assert store.session_age(tok) is None


def clocked(store):
    now = [1_800_000_000.0]
    store._clock = lambda: now[0]
    return now


def test_link_refuses_a_session_older_than_ten_minutes(env, rsa_k, ec_k):
    api, store, _ = env
    other = signed_in(api, ec_k, b"cred-other")
    g = google_in(api, rsa_k, "gold")
    now = clocked(store)
    g = store.new_session(me(api, g)["id"])
    now[0] += FRESH_SIGN_IN_S + 1
    before = me(api, g)
    for path, body in (("/day/link/passkey/register/start", {}), ("/day/link/passkey/register/finish", {}),
                       ("/day/link/passkey/login/start", {}), ("/day/link/passkey/login/finish", {}),
                       ("/day/link/google", {"credential": google_token(rsa_k, "late")})):
        st, out, _ = api.call("POST", path, body, g)
        assert (st, out) == (403, {"error": "fresh_sign_in"}), path
    assert me(api, g) == before
    assert store.account_by_google("late") is None
    assert store.credential(b"cred-other") is not None and me(api, other)["passkeys"] == 1


def test_link_works_just_inside_ten_minutes_and_returns_a_fresh_token(env, rsa_k, ec_k):
    api, store, _ = env
    g = google_in(api, rsa_k, "gfresh")
    now = clocked(store)
    g = store.new_session(me(api, g)["id"])
    now[0] += FRESH_SIGN_IN_S - 1
    st, out, _ = link_register(api, g, ec_k, b"phone-1")
    assert st == 200
    now[0] += FRESH_SIGN_IN_S - 1  # the new token is measured from the link, not the old sign-in
    st, out, _ = link_register(api, out["token"], ec.generate_private_key(ec.SECP256R1()), b"phone-2")
    assert st == 200
    assert me(api, out["token"])["passkeys"] == 2


def test_link_freshness_is_checked_before_the_rate_limiter(env, rsa_k, ec_k):
    api, store, server = env
    p = signed_in(api, ec_k, b"cred-p")
    now = clocked(store)
    p = store.new_session(me(api, p)["id"])
    now[0] += FRESH_SIGN_IN_S + 1
    server.auth_limiter.seen.clear()
    server.auth_limiter.hits = 0
    st, out, _ = api.call("POST", "/day/link/google", {"credential": "x"}, p)
    assert (st, out) == (403, {"error": "fresh_sign_in"})
