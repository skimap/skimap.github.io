"""The day server over HTTP, on an ephemeral port with a temporary data directory."""
import base64
import hashlib
import json
import os
import socket
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

import pytest
from cryptography.hazmat.primitives.asymmetric import ec, rsa

import day.store as store_module
from day.clean import clean_day
from day.google import KeyCache
from day.gpx import parse_gpx
from day.server import main, make_server
from day.store import DayStore, UPLOADS_PER_ACCOUNT
from tests.test_day_auth import (auth_data, b64u, client_data, ec_cose, jwks, jwt, make_reg, sign)

ORIGIN = "https://siterkep.hu"
EXPORT = "e" * 32
CLIENT_ID = "client-123.apps.googleusercontent.com"
FIX = Path(__file__).parent / "fixtures" / "day"
GPX = (FIX / "one_run.gpx").read_bytes()


def unb64(s):
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


class Api:
    def __init__(self, port):
        self.base = f"http://127.0.0.1:{port}"

    def call(self, method, path, body=None, token=None, headers=None, raw=None):
        h = dict(headers or {})
        data = raw
        if body is not None:
            data = json.dumps(body).encode()
            h["Content-Type"] = "application/json"
        if token:
            h["Authorization"] = "Bearer " + token
        req = urllib.request.Request(self.base + path, data=data, method=method, headers=h)
        try:
            with urllib.request.urlopen(req, timeout=5) as r:
                payload = r.read()
                return r.status, (json.loads(payload) if payload.startswith((b"{", b"[")) else payload), r.headers
        except urllib.error.HTTPError as e:
            payload = e.read()
            return e.code, json.loads(payload), e.headers

    def register(self, key, cred_id):
        st, o, _ = self.call("POST", "/day/passkey/register/start", {})
        assert st == 200
        ch = unb64(o["options"]["challenge"])
        assert o["challengeId"] == o["options"]["challenge"]
        cd = client_data("webauthn.create", ch)
        st, out, _ = self.call("POST", "/day/passkey/register/finish", {
            "challengeId": o["challengeId"], "clientDataJSON": b64u(cd),
            "attestationObject": b64u(make_reg(key, ec_cose(key), cred_id))})
        return st, out

    def login_body(self, key, cred_id, count=1):
        st, o, _ = self.call("POST", "/day/passkey/login/start", {})
        assert st == 200
        cd = client_data("webauthn.get", unb64(o["options"]["challenge"]))
        ad = auth_data(0x05, count)
        sig = sign(key, ad + hashlib.sha256(cd).digest())
        return {"challengeId": o["challengeId"], "id": b64u(cred_id), "clientDataJSON": b64u(cd),
                "authenticatorData": b64u(ad), "signature": b64u(sig)}


@pytest.fixture(scope="module")
def ec_k():
    return ec.generate_private_key(ec.SECP256R1())


@pytest.fixture(scope="module")
def rsa_k():
    return rsa.generate_private_key(65537, 2048)


@pytest.fixture
def env(tmp_path, rsa_k):
    store = DayStore(str(tmp_path / "data"), b"s" * 32, set())
    keys = KeyCache(fetch=lambda: (json.dumps(jwks(rsa_k)).encode(), "max-age=3600"))
    server = make_server(0, [ORIGIN, "https://test.example"], store, CLIENT_ID, keys, EXPORT)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    api = Api(server.server_address[1])
    yield api, store, server
    server.shutdown()
    server.server_close()
    store.close()


def signed_in(api, key, cred_id):
    st, out = api.register(key, cred_id)
    assert st == 200
    return out["token"]


def test_health_and_unknown(env):
    api, _, _ = env
    st, body, h = api.call("GET", "/day/health")
    assert (st, body) == (200, b"ok")
    assert h["Cache-Control"] == "no-store"
    assert api.call("GET", "/day/nope")[0] == 404
    assert api.call("GET", "/other")[0] == 404


def test_full_flow(env, ec_k):
    api, store, _ = env
    t1 = signed_in(api, ec_k, b"cred-one")
    st, up, _ = api.call("POST", "/day/uploads", token=t1, raw=GPX,
                         headers={"Content-Type": "application/gpx+xml"})
    assert st == 201 and up["parts"] >= 1
    st, mine, _ = api.call("GET", "/day/uploads", token=t1)
    assert st == 200 and mine["uploads"][0]["id"] == up["id"]
    assert "added" in mine["uploads"][0]
    part = up["id"] + "-0"

    ek2 = ec.generate_private_key(ec.SECP256R1())
    t2 = signed_in(api, ek2, b"cred-two")
    assert api.call("POST", "/day/reports", {"kind": "descent", "target": part, "reason": "gps_error"}, t2)[0] == 204
    assert api.call("POST", "/day/reports", {"kind": "descent", "target": part, "reason": "gps_error"}, t2)[0] == 409

    st, hid, h = api.call("GET", "/day/hidden")
    assert hid == {"files": ["day-" + part], "segments": {}}
    assert h["Cache-Control"] == "public, max-age=60"
    assert "added" not in json.dumps(hid)

    assert api.call("GET", "/day/export")[0] == 401
    assert api.call("GET", "/day/export", token="wrong" * 8)[0] == 401
    st, ex, _ = api.call("GET", "/day/export", token=EXPORT)
    assert st == 200 and "day-" + part not in [p["id"] for p in ex["parts"]]

    # not an owner yet
    assert api.call("GET", "/day/admin", token=t2)[0] == 403
    assert api.call("GET", "/day/admin")[0] == 401
    store._owners.add(store.account_for_token(t1))
    st, adm, _ = api.call("GET", "/day/admin", token=t1)
    assert st == 200 and adm["reported"][0]["target"] == part
    assert api.call("POST", "/day/admin/" + part, {"action": "restore"}, t1)[0] == 204
    assert api.call("POST", "/day/admin/" + part, {"action": "bogus"}, t1)[0] == 400
    assert api.call("GET", "/day/hidden")[1] == {"files": [], "segments": {}}
    st, ex, _ = api.call("GET", "/day/export", token=EXPORT)
    assert "day-" + part in [p["id"] for p in ex["parts"]]
    assert set(ex["parts"][0]) == {"id", "season", "official", "points"}

    assert api.call("DELETE", "/day/uploads/" + up["id"], token=t2)[0] == 403
    store._owners.discard(store.account_for_token(t1))  # an owner's delete would go to the bin; this is a visitor's
    assert api.call("DELETE", "/day/uploads/" + up["id"], token=t1)[0] == 204
    assert api.call("GET", "/day/uploads", token=t1)[1] == {"uploads": []}
    assert api.call("DELETE", "/day/uploads/" + up["id"], token=t1)[0] == 404


def test_login_logout_delete_account(env, ec_k):
    api, _, _ = env
    t1 = signed_in(api, ec_k, b"cred-one")
    body = api.login_body(ec_k, b"cred-one", 5)
    st, out, _ = api.call("POST", "/day/passkey/login/finish", body)
    assert st == 200 and out["token"]
    # same challenge again: single use
    assert api.call("POST", "/day/passkey/login/finish", body)[:2] == (400, {"error": "bad_challenge"})
    # counter going backwards
    st, out, _ = api.call("POST", "/day/passkey/login/finish", api.login_body(ec_k, b"cred-one", 3))
    assert (st, out) == (401, {"error": "counter_replay"})
    # unknown credential
    st, out, _ = api.call("POST", "/day/passkey/login/finish", api.login_body(ec_k, b"nobody", 9))
    assert (st, out) == (401, {"error": "unknown_credential"})
    # a registration challenge cannot be used for login
    st, o, _ = api.call("POST", "/day/passkey/register/start", {})
    bad = api.login_body(ec_k, b"cred-one", 9)
    bad["challengeId"] = o["challengeId"]
    assert api.call("POST", "/day/passkey/login/finish", bad)[0] == 400
    # same credential id cannot register twice
    assert api.register(ec_k, b"cred-one")[0] == 409
    assert api.call("POST", "/day/logout", token=t1)[0] == 204
    assert api.call("GET", "/day/uploads", token=t1)[0] == 401
    t2 = out_token = api.call("POST", "/day/passkey/login/finish", api.login_body(ec_k, b"cred-one", 20))[1]["token"]
    assert api.call("DELETE", "/day/account", token=t2)[0] == 204
    assert api.call("GET", "/day/uploads", token=out_token)[0] == 401
    assert api.call("POST", "/day/passkey/login/finish", api.login_body(ec_k, b"cred-one", 30))[0] == 401


def test_register_refusals(env, ec_k):
    api, _, _ = env
    st, o, _ = api.call("POST", "/day/passkey/register/start", {})
    ch = unb64(o["options"]["challenge"])
    good = {"challengeId": o["challengeId"],
            "clientDataJSON": b64u(client_data("webauthn.create", ch, origin="https://evil.example")),
            "attestationObject": b64u(make_reg(ec_k, ec_cose(ec_k)))}
    assert api.call("POST", "/day/passkey/register/finish", good)[:2] == (400, {"error": "bad_origin"})
    # challenge already consumed by the failed try
    assert api.call("POST", "/day/passkey/register/finish", good)[0] == 400
    for bad in ({}, {"challengeId": 5}, {"challengeId": "!!"}, {"challengeId": "AAAA"},
                {"challengeId": o["challengeId"], "clientDataJSON": 7, "attestationObject": "x"}):
        assert api.call("POST", "/day/passkey/register/finish", bad)[0] == 400


def test_accounts_per_ip(env, monkeypatch):
    monkeypatch.setattr("day.store.ACCOUNTS_PER_IP", 5)
    api, _, _ = env
    for i in range(5):
        k = ec.generate_private_key(ec.SECP256R1())
        assert api.register(k, b"c%d" % i)[0] == 200
    st, out = api.register(ec.generate_private_key(ec.SECP256R1()), b"c-last")
    assert (st, out) == (429, {"error": "account_limit"})


def test_retry_after_on_429(env, ec_k):
    api, _, server = env
    server.auth_limiter.hits = 1
    assert api.call("POST", "/day/passkey/login/start", {})[0] == 200
    st, out, h = api.call("POST", "/day/passkey/login/start", {})
    assert st == 429 and int(h["Retry-After"]) > 0


def test_google(env, rsa_k):
    api, _, server = env
    now = time.time()
    payload = {"iss": "https://accounts.google.com", "aud": CLIENT_ID, "exp": now + 600,
               "iat": now, "sub": "12345"}
    st, out, _ = api.call("POST", "/day/google", {"credential": jwt(rsa_k, payload)})
    assert st == 200 and out["token"]
    st, out, _ = api.call("POST", "/day/google", {"credential": jwt(rsa_k, payload)})
    assert st == 200
    assert api.call("POST", "/day/google", {"credential": jwt(rsa_k, {**payload, "aud": "x"})})[0] == 401
    assert api.call("POST", "/day/google", {"credential": 5})[0] == 401
    assert api.call("POST", "/day/google", {})[0] == 401
    server.google_client_id = None
    assert api.call("POST", "/day/google", {"credential": jwt(rsa_k, payload)}) [:1] == (404,)


def test_report_needs_sign_in_and_valid(env, ec_k):
    api, _, _ = env
    assert api.call("POST", "/day/reports", {"kind": "segment", "target": "s1", "reason": "other"})[0] == 401
    t = signed_in(api, ec_k, b"c1")
    assert api.call("POST", "/day/reports", {"kind": "segment", "target": "s1", "reason": "other"}, t)[0] == 204
    assert api.call("POST", "/day/reports", {"kind": "x", "target": "s1", "reason": "other"}, t)[0] == 400
    assert api.call("POST", "/day/reports", {"kind": "segment", "target": ["a"], "reason": "other"}, t)[0] == 400
    assert api.call("POST", "/day/reports", raw=b"[1]", token=t)[0] == 400
    assert api.call("POST", "/day/reports", raw=b"{bad", token=t)[:2] == (400, {"error": "bad_json"})


# ---------------- hostile uploads (Review Focus 1) ----------------

BILLION = (b'<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY a "aaaaaaaaaa">'
           b'<!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;"><!ENTITY c "&b;&b;&b;&b;&b;&b;&b;&b;&b;&b;">]>'
           b'<gpx><trk><trkseg><trkpt lat="1" lon="1"><ele>&c;</ele></trkpt></trkseg></trk></gpx>')
EXTERNAL = (b'<?xml version="1.0"?><!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]>'
            b'<gpx><trk><trkseg><trkpt lat="1" lon="1"><ele>&e;</ele></trkpt></trkseg></trk></gpx>')
DOCTYPE = b'<?xml version="1.0"?><!DOCTYPE gpx><gpx></gpx>'
NAN = (b'<gpx><trk><trkseg><trkpt lat="nan" lon="1"><time>2026-01-01T10:00:00Z</time></trkpt>'
       b'</trkseg></trk></gpx>')
BADUTF = b'<gpx><trk><trkseg><trkpt lat="1" lon="1"><name>\xff\xfe</name></trkpt></trkseg></trk></gpx>'
MANY = (b'<gpx><trk><trkseg>' + b'<trkpt lat="1" lon="1"/>' * 200_001
        + b'</trkseg></trk></gpx>')
YEAR_ONE = GPX.replace(b"2026-02-01", b"0001-01-01").replace(b"Z</time>", b"+23:59</time>")
YEAR_9999 = GPX.replace(b"2026-02-01", b"9999-12-31").replace(b"Z</time>", b"-23:59</time>")
EMPTIES = b"<gpx>" + b"<a/>" * 1_300_000 + b"</gpx>"
EMPTYGPX = b'<gpx><trk><trkseg></trkseg></trk></gpx>'


@pytest.mark.parametrize("body", [BILLION, EXTERNAL, DOCTYPE, NAN, BADUTF, MANY, EMPTYGPX, b"", b"\x00" * 100,
                                  b"not xml", b"<gpx>" * 5000, YEAR_ONE, YEAR_9999, EMPTIES])
def test_hostile_bodies_are_4xx_json(env, ec_k, body):
    api, _, _ = env
    t = signed_in(api, ec_k, b"c1")
    start = time.time()
    st, out, _ = api.call("POST", "/day/uploads", token=t, raw=body)
    assert 400 <= st < 500, (st, out)
    assert isinstance(out["error"], str)
    assert time.time() - start < 2


def test_clean_rejection_is_422(env, ec_k):
    api, _, _ = env
    t = signed_in(api, ec_k, b"c1")
    flat = (FIX / "flat_walk.gpx").read_bytes()
    assert api.call("POST", "/day/uploads", token=t, raw=flat)[:2] == (422, {"error": "no_skiing"})


def raw_request(port, head, body=b""):
    s = socket.create_connection(("127.0.0.1", port), timeout=2)
    s.sendall(head.encode() + body)
    out = b""
    while True:
        try:
            chunk = s.recv(65536)
        except socket.timeout:
            break
        if not chunk:
            break
        out += chunk
    s.close()
    return out


def test_big_content_length_without_body_is_413(env, ec_k):
    api, _, server = env
    t = signed_in(api, ec_k, b"c1")
    port = server.server_address[1]
    start = time.time()
    out = raw_request(port, f"POST /day/uploads HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer {t}\r\n"
                            f"Content-Length: {6 * 1024 * 1024}\r\n\r\n")
    assert out.startswith(b"HTTP/1.0 413") or out.startswith(b"HTTP/1.1 413")
    assert b'"too_large"' in out
    assert time.time() - start < 2
    out = raw_request(port, f"POST /day/uploads HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer {t}\r\n\r\n")
    assert b" 413 " in out.split(b"\r\n")[0]


def test_chunked_is_411(env, ec_k):
    api, _, server = env
    t = signed_in(api, ec_k, b"c1")
    out = raw_request(server.server_address[1],
                      f"POST /day/uploads HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer {t}\r\n"
                      "Transfer-Encoding: chunked\r\n\r\n5\r\nhello\r\n0\r\n\r\n")
    assert b" 411 " in out.split(b"\r\n")[0] and b"length_required" in out


def test_upload_needs_sign_in_before_reading(env):
    api, _, _ = env
    assert api.call("POST", "/day/uploads", raw=GPX)[:2] == (401, {"error": "sign_in"})
    assert api.call("POST", "/day/uploads", raw=GPX, token="junk")[0] == 401
    assert api.call("POST", "/day/uploads", raw=GPX, headers={"Authorization": "Basic abc"})[0] == 401


# ---------------- CORS ----------------

def test_cors(env):
    api, _, _ = env
    st, _, h = api.call("GET", "/day/health", headers={"Origin": ORIGIN})
    assert h["Access-Control-Allow-Origin"] == ORIGIN and h["Vary"] == "Origin"
    st, _, h = api.call("GET", "/day/health", headers={"Origin": "https://evil.example"})
    assert "Access-Control-Allow-Origin" not in h
    req = urllib.request.Request(api.base + "/day/uploads", method="OPTIONS", headers={
        "Origin": "https://test.example", "Access-Control-Request-Method": "POST"})
    with urllib.request.urlopen(req, timeout=5) as r:
        assert r.status == 204
        assert r.headers["Access-Control-Allow-Origin"] == "https://test.example"
        assert r.headers["Access-Control-Allow-Headers"] == "Content-Type, Authorization"
        assert r.headers["Access-Control-Allow-Methods"] == "GET, POST, DELETE, OPTIONS"
        assert r.headers["Access-Control-Max-Age"] == "600"
    req = urllib.request.Request(api.base + "/day/uploads", method="OPTIONS", headers={"Origin": "https://evil.example"})
    with urllib.request.urlopen(req, timeout=5) as r:
        assert "Access-Control-Allow-Origin" not in r.headers
    # errors carry CORS too, so the app can read them
    st, _, h = api.call("GET", "/day/uploads", headers={"Origin": ORIGIN})
    assert st == 401 and h["Access-Control-Allow-Origin"] == ORIGIN


def test_client_ip_uses_last_forwarded_entry_from_loopback(env, monkeypatch):
    monkeypatch.setattr("day.store.ACCOUNTS_PER_IP", 5)
    api, _, _ = env
    for i in range(5):
        k = ec.generate_private_key(ec.SECP256R1())
        st, o, _ = api.call("POST", "/day/passkey/register/start", {})
        ch = unb64(o["options"]["challenge"])
        st, _, _ = api.call("POST", "/day/passkey/register/finish", {
            "challengeId": o["challengeId"], "clientDataJSON": b64u(client_data("webauthn.create", ch)),
            "attestationObject": b64u(make_reg(k, ec_cose(k), b"x%d" % i))},
            headers={"X-Forwarded-For": "6.6.6.6, 9.9.9.9"})
        assert st == 200
    # a different last hop has its own allowance; a spoofed first hop does not help
    k = ec.generate_private_key(ec.SECP256R1())
    st, o, _ = api.call("POST", "/day/passkey/register/start", {})
    ch = unb64(o["options"]["challenge"])
    body = {"challengeId": o["challengeId"], "clientDataJSON": b64u(client_data("webauthn.create", ch)),
            "attestationObject": b64u(make_reg(k, ec_cose(k), b"y"))}
    assert api.call("POST", "/day/passkey/register/finish", body, headers={"X-Forwarded-For": "1.1.1.1, 9.9.9.9"})[0] == 429


def test_main_refuses_without_secrets(monkeypatch):
    for var in ("DAY_SECRET", "DAY_EXPORT_TOKEN"):
        monkeypatch.delenv(var, raising=False)
    with pytest.raises(SystemExit):
        main()
    monkeypatch.setenv("DAY_SECRET", "x" * 32)
    with pytest.raises(SystemExit):
        main()


def test_store_sweep_drops_expired(tmp_path):
    t = [1_800_000_000.0]
    store = DayStore(str(tmp_path / "d"), b"s" * 32, set(), clock=lambda: t[0])
    store.new_challenge("login")
    tok = store.new_session(store.create_account("1.1.1.1"))
    t[0] += 200 * 86400
    store.sweep()
    assert store._db.execute("select count(*) from challenges").fetchone()[0] == 0
    assert store._db.execute("select count(*) from sessions").fetchone()[0] == 0
    assert store.account_for_token(tok) is None


# ---------------- upload limits before reading, failed attempts counted ----------------

def test_failed_uploads_count_toward_limit(env, ec_k):
    api, _, _ = env
    t = signed_in(api, ec_k, b"c1")
    for _ in range(UPLOADS_PER_ACCOUNT):
        assert api.call("POST", "/day/uploads", token=t, raw=b"not xml")[0] == 400
    st, out, h = api.call("POST", "/day/uploads", token=t, raw=GPX)
    assert (st, out) == (429, {"error": "upload_limit"}) and int(h["Retry-After"]) > 0


def test_uploading_the_same_day_twice_answers_duplicate(env, ec_k):
    api, _, _ = env
    t = signed_in(api, ec_k, b"c1")
    assert api.call("POST", "/day/uploads", token=t, raw=GPX)[0] == 201
    assert api.call("POST", "/day/uploads", token=t, raw=GPX)[:2] == (409, {"error": "duplicate"})


def test_limit_answers_without_reading_body(env, ec_k):
    api, _, server = env
    t = signed_in(api, ec_k, b"c1")
    for _ in range(UPLOADS_PER_ACCOUNT):
        api.call("POST", "/day/uploads", token=t, raw=b"x")
    out = raw_request(server.server_address[1],
                      f"POST /day/uploads HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer {t}\r\n"
                      "Content-Length: 1000000\r\n\r\n")
    assert b" 429 " in out.split(b"\r\n")[0] and b"Retry-After" in out


def test_busy_without_reading_body(env, ec_k):
    api, _, server = env
    t = signed_in(api, ec_k, b"c1")
    assert server.parse_slots.acquire(blocking=False) and server.parse_slots.acquire(blocking=False)
    try:
        start = time.time()
        out = raw_request(server.server_address[1],
                          f"POST /day/uploads HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer {t}\r\n"
                          "Content-Length: 1000000\r\n\r\n")
        assert b" 503 " in out.split(b"\r\n")[0] and b'"busy"' in out and b"Retry-After: 5" in out
        assert time.time() - start < 2
    finally:
        server.parse_slots.release()
        server.parse_slots.release()
    assert api.call("POST", "/day/uploads", token=t, raw=GPX)[0] == 201
    # the slot is released after failures too (the same day again is answered, as a duplicate)
    for _ in range(3):
        api.call("POST", "/day/uploads", token=t, raw=b"x")
    assert api.call("POST", "/day/uploads", token=t, raw=GPX)[0] == 409


def test_catch_all_logs_type_method_and_path_only(env, ec_k, capsys, monkeypatch):
    api, store, server = env
    t = signed_in(api, ec_k, b"c1")

    def boom(account):
        raise RuntimeError("secret detail " + account)
    monkeypatch.setattr(server.store, "uploads_of", boom)
    st, out, _ = api.call("GET", "/day/uploads?x=secretquery", token=t)
    assert (st, out) == (500, {"error": "server_error"})
    err = capsys.readouterr().err
    assert "RuntimeError GET /day/uploads" in err
    for leak in ("secretquery", "secret detail", t, "127.0.0.1"):
        assert leak not in err


def test_me_names_the_signed_in_account_and_whether_it_owns_the_site(env, ec_k):
    api, store, _ = env
    assert api.call("GET", "/day/me")[0] == 401
    t = signed_in(api, ec_k, b"cred-me")
    account = store.account_for_token(t)
    st, me, h = api.call("GET", "/day/me", token=t)
    assert (st, me) == (200, {"id": account, "owner": False, "editor": False, "name": None, "passkeys": 1, "google": False})
    assert h["Cache-Control"] == "no-store"
    store._owners.add(account)
    assert api.call("GET", "/day/me", token=t)[1] == {"id": account, "owner": True, "editor": False, "name": None, "passkeys": 1, "google": False}


class FakeBuilds:
    def __init__(self):
        self.started = 0
        self.fail = None
        self.undone = []

    def latest(self):
        if self.fail:
            raise self.fail
        return {"state": "running", "started": "2026-12-11T10:00:00Z", "finished": None}

    def start(self):
        if self.fail:
            raise self.fail
        self.started += 1

    def undo(self, from_version):
        if self.fail:
            raise self.fail
        self.undone.append(from_version)


def test_putting_the_previous_map_back_is_for_staff(env, ec_k):
    from day.builds import BuildError
    api, store, server = env
    t_own = signed_in(api, ec_k, b"cred-u1")
    t_ed = signed_in(api, ec_k, b"cred-u2")
    t_vis = signed_in(api, ec_k, b"cred-u3")
    store._owners.add(store.account_for_token(t_own))
    store._editors.add(store.account_for_token(t_ed))
    fake = server.builds = FakeBuilds()
    body = {"from": "20261222-0217-abcd123"}

    def put_back(b, token):
        return api.call("POST", "/day/studio/undo-map", b, token)[:2]

    assert api.call("POST", "/day/studio/undo-map", body)[0] == 401
    assert put_back(body, t_vis)[0] == 403
    for bad in (None, 5, "", "latest", "20261222-0217", "20261222-0217-abc", "20261222-0217-ABCD",
                "20261222-0217-abcd\n", " 20261222-0217-abcd", "20261222-0217-" + "a" * 41):
        assert put_back({"from": bad}, t_own) == (400, {"error": "bad_request"}), bad
    assert put_back({}, t_own) == (400, {"error": "bad_request"})
    assert fake.undone == [] and store.log_entries()["entries"] == []
    for token in (t_own, t_ed):
        assert put_back(body, token) == (202, {})
    assert fake.undone == [body["from"]] * 2
    e = store.log_entries()["entries"][0]
    assert (e["action"], e["kind"], e["role"], e["undoable"]) == ("undo_map", "build", "editor", False)
    for status, code in ((409, "already_running"), (503, "no_token"), (502, "github_failed")):
        fake.fail = BuildError(status, code)
        assert put_back(body, t_own) == (status, {"error": code})
    assert len(store.log_entries()["entries"]) == 2  # a refused one is not logged


def test_build_endpoints_are_for_owners(env, ec_k, tmp_path):
    from day.builds import BuildError
    api, store, server = env
    t1 = signed_in(api, ec_k, b"cred-b1")
    t2 = signed_in(api, ec_k, b"cred-b2")
    assert api.call("GET", "/day/admin/build")[0] == 401
    assert api.call("POST", "/day/admin/build")[0] == 401
    assert api.call("GET", "/day/admin/build", token=t2)[0] == 403
    assert api.call("POST", "/day/admin/build", {}, t2)[0] == 403
    store._owners.add(store.account_for_token(t1))
    # no builds given: not configured
    st, out, _ = api.call("GET", "/day/admin/build", token=t1)
    assert (st, out) == (503, {"error": "no_token"})
    assert api.call("POST", "/day/admin/build", {}, t1)[1] == {"error": "no_token"}
    fake = server.builds = FakeBuilds()
    st, out, h = api.call("GET", "/day/admin/build", token=t1)
    assert (st, out["state"]) == (200, "running")
    assert h["Cache-Control"] == "no-store"
    assert api.call("POST", "/day/admin/build", {}, t1)[:2] == (202, {})
    assert fake.started == 1
    e = store.log_entries()["entries"][0]
    assert e["action"] == "rebuild" and e["undoable"] is False
    # GitHub down: 502, and the next request still works
    fake.fail = BuildError(502, "github_failed")
    assert api.call("GET", "/day/admin/build", token=t1)[:2] == (502, {"error": "github_failed"})
    assert api.call("POST", "/day/admin/build", {}, t1)[:2] == (502, {"error": "github_failed"})
    fake.fail = BuildError(409, "already_running")
    assert api.call("POST", "/day/admin/build", {}, t1)[:2] == (409, {"error": "already_running"})
    fake.fail = None
    assert api.call("GET", "/day/admin/build", token=t1)[0] == 200
    assert api.call("POST", "/day/admin/build", {}, t1)[0] == 202


class FakePusher:
    def __init__(self, status=201, delay=0.0, boom=False):
        self.status, self.delay, self.boom = status, delay, boom
        self.sent = []
        self.done = threading.Event()

    def public_key(self):
        return "K" * 87

    def send(self, endpoint):
        self.sent.append(endpoint)
        try:
            time.sleep(self.delay)
            if self.boom:
                raise RuntimeError("push service on fire")
            return self.status
        finally:
            self.done.set()


EPUSH = "https://fcm.googleapis.com/fcm/send/abc"


def test_owner_push_routes_are_for_owners(env, ec_k):
    api, store, server = env
    server.pusher = FakePusher()
    t1 = signed_in(api, ec_k, b"cred-p1")
    t2 = signed_in(api, ec_k, b"cred-p2")
    assert api.call("GET", "/day/push/key")[0] == 401
    for method, path, body in (("POST", "/day/push", {"endpoint": EPUSH}),
                               ("DELETE", "/day/push", {"endpoint": EPUSH})):
        assert api.call(method, path, body)[0] == 401
        assert api.call(method, path, body, t2)[0] == 403
    store._owners.add(store.account_for_token(t1))
    st, out, h = api.call("GET", "/day/push/key", token=t1)
    assert (st, out) == (200, {"key": "K" * 87}) and h["Cache-Control"] == "no-store"
    for bad in ("http://fcm.googleapis.com/x", "https://evil.example/x", 5, None):
        assert api.call("POST", "/day/push", {"endpoint": bad}, t1)[:2] == (400, {"error": "bad_endpoint"})
    assert api.call("POST", "/day/push", {"endpoint": EPUSH}, t1)[0] == 204
    assert store.push_endpoints() == [EPUSH]
    assert api.call("DELETE", "/day/push", {"endpoint": EPUSH}, t1)[0] == 204
    assert store.push_endpoints() == []


def test_a_corrupt_push_key_does_not_stop_the_server(env, ec_k, tmp_path, capsys):
    from day.server import make_pusher
    api, store, server = env
    (tmp_path / "vapid.pem").write_text("this is not a key")
    server.pusher = make_pusher(str(tmp_path / "vapid.pem"))
    assert server.pusher is None
    err = capsys.readouterr().err
    assert err.startswith("push key ") and "not a key" not in err
    t1 = signed_in(api, ec_k, b"cred-p-bad")
    store._owners.add(store.account_for_token(t1))
    assert api.call("GET", "/day/push/key", token=t1)[:2] == (503, {"error": "no_push"})


_owner_ids = iter(range(10**6))


def owner_with_push(api, store, server, key, pusher, clock=None):
    server.pusher = pusher
    if clock:
        server.clock = clock
    t = signed_in(api, key, b"cred-push-owner-%d" % next(_owner_ids))
    store._owners.add(store.account_for_token(t))
    assert api.call("POST", "/day/push", {"endpoint": EPUSH}, t)[0] == 204
    return t


def test_an_upload_pushes_owners_without_waiting(env, ec_k):
    api, store, server = env
    now = [10_000.0]
    fake = FakePusher(delay=2)
    t = owner_with_push(api, store, server, ec_k, fake, clock=lambda: now[0])
    started = time.monotonic()
    assert api.call("POST", "/day/uploads", token=t, raw=GPX)[0] == 201
    assert time.monotonic() - started < 1
    assert fake.done.wait(5)
    assert fake.sent == [EPUSH]
    # within 10 minutes: nothing more
    now[0] += 599
    assert api.call("POST", "/day/uploads", token=t, raw=(FIX / "lift_and_runs.gpx").read_bytes())[0] == 201
    time.sleep(0.2)
    assert fake.sent == [EPUSH]
    # after 10 minutes: pushes again
    now[0] += 2
    fake.done.clear()
    assert api.call("POST", "/day/uploads", token=t, raw=(FIX / "gap_split.gpx").read_bytes())[0] == 201
    assert fake.done.wait(5)
    assert len(fake.sent) == 2


def test_gone_subscriptions_are_dropped(env, ec_k):
    api, store, server = env
    for status in (410, 404):
        fake = FakePusher(status=status)
        t = owner_with_push(api, store, server, ec_k, fake, clock=lambda: 10_000.0 + status * 10_000)
        assert store.push_endpoints() == [EPUSH]
        server.last_push = {}
        server.notify_new("upload")
        assert fake.done.wait(5)
        for _ in range(50):
            if not store.push_endpoints():
                break
            time.sleep(0.05)
        assert store.push_endpoints() == []


def test_a_failing_push_service_never_breaks_the_upload(env, ec_k, capsys):
    api, store, server = env
    fake = FakePusher(boom=True)
    t = owner_with_push(api, store, server, ec_k, fake, clock=lambda: 10_000.0)
    st, out, _ = api.call("POST", "/day/uploads", token=t, raw=GPX)
    assert st == 201
    assert fake.done.wait(5)
    time.sleep(0.2)
    assert store.push_endpoints() == [EPUSH]  # an error is not a 404/410: keep it
    assert api.call("GET", "/day/me", token=t)[0] == 200
    assert EPUSH not in capsys.readouterr().err  # logged by type only


def test_view_an_upload_track(env, ec_k):
    api, store, _ = env
    t1 = signed_in(api, ec_k, b"cred-one")
    st, up, _ = api.call("POST", "/day/uploads", token=t1, raw=GPX,
                         headers={"Content-Type": "application/gpx+xml"})
    st, track, _ = api.call("GET", f"/day/uploads/{up['id']}", token=t1)
    assert st == 200 and track["id"] == up["id"] and len(track["parts"]) == up["parts"]
    assert len(track["parts"][0]["points"][0]) >= 2
    ek2 = ec.generate_private_key(ec.SECP256R1())
    t2 = signed_in(api, ek2, b"cred-two")
    assert api.call("GET", f"/day/uploads/{up['id']}", token=t2)[0] == 403
    assert api.call("GET", f"/day/uploads/{up['id']}")[0] == 401
    assert api.call("GET", "/day/uploads/no.pe", token=t1)[0] == 404


def test_the_stops_of_the_own_day(env, ec_k, monkeypatch):
    api, store, _ = env
    t1 = signed_in(api, ec_k, b"cred-one")
    up = api.call("POST", "/day/uploads", token=t1, raw=GPX, headers={"Content-Type": "application/gpx+xml"})[1]
    path = f"/day/uploads/{up['id']}/stops"
    read = []
    monkeypatch.setattr(store_module, "stops_of", lambda gpx: read.append(gpx) or [{"kind": "hut", "s": 1500, "name": "Hütte"}])
    want = {"stops": [{"kind": "hut", "s": 1500, "name": "Hütte"}]}
    assert api.call("GET", path, token=t1)[:2] == (200, want)
    assert api.call("GET", path, token=t1)[:2] == (200, want)
    assert len(read) == 1 and b"<trkpt" in read[0]  # worked out once, from the whole recording
    monkeypatch.setattr(store_module, "STOPS_VERSION", 99)  # a new rule: once more
    api.call("GET", path, token=t1)
    assert len(read) == 2
    assert "Hütte" not in repr((store.export(), store.uploads_of(api.call("GET", "/day/me", token=t1)[1]["id"])))
    t2 = signed_in(api, ec.generate_private_key(ec.SECP256R1()), b"cred-two")
    assert api.call("GET", path, token=t2)[0] == 403
    assert api.call("GET", path)[0] == 401
    assert api.call("GET", "/day/uploads/nope/stops", token=t1)[0] == 404


def test_correcting_a_stop(env, ec_k, monkeypatch):
    api, store, _ = env
    t1 = signed_in(api, ec_k, b"cred-one")
    up = api.call("POST", "/day/uploads", token=t1, raw=GPX, headers={"Content-Type": "application/gpx+xml"})[1]
    path = f"/day/uploads/{up['id']}/stops"
    hut = {"kind": "hut", "s": 1500, "at": 1000, "p": [47.2, 12.7], "name": "Alm"}
    lift = {"kind": "lift", "s": 300, "at": 4000, "p": [47.3, 12.8]}
    monkeypatch.setattr(store_module, "stops_of", lambda gpx: [hut, lift])
    fix = lambda at, kind, token=t1: api.call("POST", path, {"at": at, "kind": kind}, token)[:2]
    as_lift = {**hut, "kind": "lift", "was": "hut"}
    assert fix(1000, "lift") == (200, {"stops": [as_lift, lift]})  # also before the day was ever opened
    assert fix(4000, "other") == (200, {"stops": [as_lift, {**lift, "kind": "other", "was": "lift"}]})
    assert fix(4000, "wait")[1]["stops"][1] == {**lift, "kind": "wait", "was": "lift"}
    assert fix(4000, None) == (200, {"stops": [as_lift, lift]})
    assert api.call("GET", path, token=t1)[1] == {"stops": [as_lift, lift]}
    monkeypatch.setattr(store_module, "STOPS_VERSION", 99)  # a new rule keeps it
    assert api.call("GET", path, token=t1)[1] == {"stops": [as_lift, lift]}
    assert fix(1000, "hut") == (200, {"stops": [hut, lift]})  # the estimate's own kind takes it off
    assert store._db.execute("select stop_fixes from uploads").fetchone()[0] in (None, "[]")

    for at, kind in ((1000, "nap"), (1000, ["lift"]), (1000, 1), ("1000", "lift"), (True, "lift"), (None, "lift"), (1000.5, "lift")):
        assert fix(at, kind)[0] == 400, (at, kind)
    assert api.call("POST", path, {"at": 1000}, t1)[0] == 400  # no kind is not "take it off"
    assert fix(1001, "lift")[0] == 404 and fix(10 ** 30, "lift")[0] == 404
    t2 = signed_in(api, ec.generate_private_key(ec.SECP256R1()), b"cred-two")
    store._owners.add(store.account_for_token(t2))  # not even an owner
    assert fix(1000, "lift", t2)[0] == 403 and fix(1000, "lift", None)[0] == 401
    assert api.call("POST", "/day/uploads/nope/stops", {"at": 1000, "kind": "lift"}, t1)[0] == 404


def test_a_correction_without_the_recording(env, ec_k):
    api, store, _ = env
    t1 = signed_in(api, ec_k, b"cred-one")
    up = api.call("POST", "/day/uploads", token=t1, raw=GPX, headers={"Content-Type": "application/gpx+xml"})[1]
    os.remove(store._original_path(up["id"]))
    assert api.call("POST", f"/day/uploads/{up['id']}/stops", {"at": 1000, "kind": "lift"}, t1)[0] == 404


def test_no_stops_without_the_recording(env, ec_k):
    api, store, _ = env
    t1 = signed_in(api, ec_k, b"cred-one")
    up = api.call("POST", "/day/uploads", token=t1, raw=GPX, headers={"Content-Type": "application/gpx+xml"})[1]
    path = f"/day/uploads/{up['id']}/stops"
    assert isinstance(api.call("GET", path, token=t1)[1]["stops"], list)  # the real rules on a real file
    store._db.execute("update uploads set stops=null")
    os.remove(store._original_path(up["id"]))
    assert api.call("GET", path, token=t1)[:2] == (200, {"stops": None})


def test_track_report_and_owner_decision(env, ec_k):
    api, store, _ = env
    t1, t2 = signed_in(api, ec_k, b"o1"), signed_in(api, ec_k, b"r1")
    body = {"kind": "track", "target": "Mátra 5", "reason": "wrong_place"}
    assert api.call("POST", "/day/reports", body, t2)[0] == 204
    assert api.call("POST", "/day/admin/track", {"target": "Mátra 5", "action": "hide"}, t1)[0] == 403
    store._owners.add(store.account_for_token(t1))
    st, adm, _ = api.call("GET", "/day/admin", token=t1)
    assert adm["reported"] == [{"kind": "track", "target": "Mátra 5", "reasons": {"wrong_place": 1},
                                "hidden": False, "official": False, "person": None, "archive": True}]
    assert api.call("POST", "/day/admin/track", {"target": "Mátra 5", "action": "hide"}, t1)[0] == 204
    assert api.call("GET", "/day/hidden")[1] == {"files": ["Mátra 5"], "segments": {}}
    assert api.call("POST", "/day/admin/track", {"target": "Mátra 5", "action": "nope"}, t1)[0] == 400
    assert api.call("POST", "/day/admin/track", {"target": "other", "action": "hide"}, t1)[0] == 404
    assert api.call("POST", "/day/admin/track", {"target": ["x"], "action": "hide"}, t1)[0] == 404


def test_priority_endpoints(env, ec_k):
    api, store, server = env
    t1 = signed_in(api, ec_k, b"cred-p1")
    t2 = signed_in(api, ec_k, b"cred-p2")
    assert api.call("GET", "/day/admin/priority")[0] == 401
    assert api.call("POST", "/day/admin/priority", {"areas": []})[0] == 401
    assert api.call("GET", "/day/admin/priority", token=t2)[0] == 403
    assert api.call("POST", "/day/admin/priority", {"areas": []}, t2)[0] == 403
    store._owners.add(store.account_for_token(t1))
    assert api.call("GET", "/day/admin/priority", token=t1)[:2] == (200, {"areas": []})
    assert api.call("POST", "/day/admin/priority", {"areas": ["b", "a"]}, t1)[0] == 204
    e = store.log_entries()["entries"][0]
    assert (e["action"], e["kind"], e["undoable"]) == ("priority", "build", False)
    assert api.call("GET", "/day/admin/priority", token=t1)[:2] == (200, {"areas": ["b", "a"]})
    assert api.call("POST", "/day/admin/priority", {"areas": "x"}, t1)[:2] == (400, {"error": "bad_priority"})
    assert api.call("POST", "/day/admin/priority", {}, t1)[:2] == (400, {"error": "bad_priority"})
    assert api.call("GET", "/day/admin/priority", token=t1)[1] == {"areas": ["b", "a"]}
    st, ex, _ = api.call("GET", "/day/export", token=EXPORT)
    assert st == 200 and ex["priority"] == ["b", "a"]


def test_the_owner_sees_how_many_days_are_kept_and_the_most_that_fit(env, ec_k):
    api, store, _ = env
    t1, t2 = signed_in(api, ec_k, b"cred-c1"), signed_in(api, ec_k, b"cred-c2")
    owner = store.account_for_token(t1)
    store._owners.add(owner)
    store._max_uploads = 5  # DAY_MAX_UPLOADS
    assert api.call("GET", "/day/admin/uploads")[0] == 401
    assert api.call("GET", "/day/admin/uploads", token=t2)[0] == 403
    assert api.call("GET", "/day/admin/uploads", token=t1)[:2] == (200, {"count": 0, "max": 5})
    result = {"season": "2025-26", "start": 1770000000, "parts": [{"points": [(47.2, 12.7, 2000.0, 0), (47.21, 12.7, 1800.0, 60)]}]}
    up = store.add_upload(owner, "1.1.1.1", b"<gpx/>", result)
    store.set_user_hidden(up["id"], owner, True)  # off the map, but kept: it counts
    assert api.call("GET", "/day/admin/uploads", token=t1)[:2] == (200, {"count": 1, "max": 5})


BACKUP = "b" * 32


def test_the_homeserver_reports_its_copies_and_only_the_owner_sees_them(env, ec_k):
    api, store, server = env
    t1, t2 = signed_in(api, ec_k, b"cred-b1"), signed_in(api, ec_k, b"cred-b2")
    store._owners.add(store.account_for_token(t1))
    server.clock = lambda: 1798267200  # 2026-12-26T06:40Z
    good = {"copies": ["2026-12-26T0424Z", "2026-12-25T0421Z"]}
    # no token on the server: nobody can report, an empty token least of all
    assert api.call("POST", "/day/backup", good)[:2] == (503, {"error": "no_token"})
    assert api.call("GET", "/day/admin/backup", token=t1)[:2] == (200, {"set_up": False, "copies": []})
    server.backup_token = BACKUP.encode()
    for bad in (None, "x" * 32, EXPORT, t1):
        assert api.call("POST", "/day/backup", good, bad)[0] == 401
    assert api.call("GET", "/day/admin/backup")[0] == 401
    assert api.call("GET", "/day/admin/backup", token=t2)[0] == 403
    assert api.call("GET", "/day/admin/backup", token=BACKUP)[0] == 401
    assert api.call("GET", "/day/export", token=BACKUP)[0] == 401
    assert api.call("POST", "/day/backup", good, BACKUP)[0] == 204
    seen = {"set_up": True, "copies": ["2026-12-25T04:21:00Z", "2026-12-26T04:24:00Z"]}
    assert api.call("GET", "/day/admin/backup", token=t1)[:2] == (200, seen)
    for bad in ({}, {"copies": []}, {"copies": "x"}, {"copies": [1]}, {"copies": ["latest"]}, {"copies": ["2026-13-01T0000Z"]},
                {"copies": ["2026-12-01T0000Z"] * 401}, {"copies": ["2027-01-09T0000Z"]}):
        assert api.call("POST", "/day/backup", bad, BACKUP)[:2] == (400, {"error": "bad_copies"})
    assert api.call("GET", "/day/admin/backup", token=t1)[1] == seen
    # a folder from a night with a wrong clock does not count as the newest copy
    assert api.call("POST", "/day/backup", {"copies": good["copies"] + ["2027-01-09T0000Z"]}, BACKUP)[0] == 204
    assert api.call("GET", "/day/admin/backup", token=t1)[1] == seen


def test_editor_resolves_reports_but_is_not_the_owner(env, ec_k):
    api, store, _ = env
    t_ed, t_own, t_vis = (signed_in(api, ec_k, c) for c in (b"ed", b"own", b"vis"))
    store._editors.add(store.account_for_token(t_ed))
    store._owners.add(store.account_for_token(t_own))
    assert api.call("POST", "/day/reports", {"kind": "track", "target": "Mátra 5", "reason": "wrong_place"}, t_vis)[0] == 204
    assert api.call("GET", "/day/me", token=t_ed)[1] == {"id": store.account_for_token(t_ed), "owner": False, "editor": True, "name": None, "passkeys": 1, "google": False}
    assert api.call("GET", "/day/admin", token=t_ed)[0] == 403          # the phone's owner check stays owner-only
    st, rep, _ = api.call("GET", "/day/studio/reports", token=t_ed)
    assert st == 200 and rep["reported"][0]["target"] == "Mátra 5"
    assert api.call("POST", "/day/admin/track", {"target": "Mátra 5", "action": "hide"}, t_ed)[0] == 204
    for path in ("/day/admin/build", "/day/studio/log"):
        assert api.call("GET", path, token=t_ed)[0] == 403
    st, log, _ = api.call("GET", "/day/studio/log", token=t_own)
    assert st == 200 and log["entries"][0]["action"] == "report_hide"
    assert api.call("POST", "/day/studio/undo", {"id": log["entries"][0]["id"]}, t_own)[0] == 204
    assert api.call("GET", "/day/hidden")[1] == {"files": [], "segments": {}}
    assert api.call("POST", "/day/studio/undo", {"id": "x"}, t_own)[0] == 400
    assert api.call("GET", "/day/studio/reports", token=t_vis)[0] == 403
    assert api.call("GET", "/day/studio/log?before=abc", token=t_own)[0] == 400
    assert api.call("POST", "/day/studio/undo", {"id": 9999}, t_own)[:2] == (404, {"error": "not_found"})


def test_studio_track_of_an_archive_file_is_busy_while_parse_slots_are_held(env, ec_k, tmp_path):
    api, store, server = env
    t = signed_in(api, ec_k, b"ed")
    store._editors.add(store.account_for_token(t))
    from day.archive import import_archive
    root = tmp_path / "tracks"
    (root / "raw" / "all").mkdir(parents=True)
    (root / "raw" / "all" / "A.gpx").write_bytes(GPX)
    import_archive(store, root)
    assert api.call("GET", "/day/studio/track?id=A", token=t)[0] == 200
    held = 0
    while server.parse_slots.acquire(blocking=False):
        held += 1
    try:
        st, out, h = api.call("GET", "/day/studio/track?id=A", token=t)
        assert (st, out) == (503, {"error": "busy"}) and h["Retry-After"] == "5"
    finally:
        for _ in range(held):
            server.parse_slots.release()
    assert api.call("GET", "/day/studio/track?id=A", token=t)[0] == 200


def test_studio_removed_parts_and_put_back(env, ec_k):
    api, store, server = env
    t = signed_in(api, ec_k, b"ed")
    store._editors.add(store.account_for_token(t))
    with open(os.path.join(os.path.dirname(__file__), "fixtures", "day", "lift_and_runs.gpx"), "rb") as f:
        st, up, _ = api.call("POST", "/day/uploads", token=t, raw=f.read(), headers={"Content-Type": "application/gpx+xml"})
    assert st == 201
    tid = "day-" + up["id"]
    st, out, _ = api.call("GET", "/day/studio/removed?id=" + tid, token=t)
    assert st == 200 and out["private"] and set(out) == {"removed", "private"}
    assert api.call("GET", "/day/studio/removed", token=t)[0] == 400
    assert api.call("GET", "/day/studio/removed?id=day-nope", token=t)[0] == 404
    span = out["removed"][0]["span"]
    st, row, _ = api.call("POST", "/day/studio/track", {"id": tid, "action": "put_back", "span": span}, t)
    assert st == 200 and row["restored"] and isinstance(row["log"], int)
    after = api.call("GET", "/day/studio/removed?id=" + tid, token=t)[1]["removed"]
    assert len(after) < len(out["removed"])
    held = 0
    while server.parse_slots.acquire(blocking=False):
        held += 1
    try:
        for method, path, body in (("GET", "/day/studio/removed?id=" + tid, None),
                                   ("POST", "/day/studio/track", {"id": tid, "action": "put_back", "span": span})):
            assert api.call(method, path, body, t)[:2] == (503, {"error": "busy"})
    finally:
        for _ in range(held):
            server.parse_slots.release()


def test_studio_resort_names_with_slash_and_accents(tmp_path, ec_k):
    name = "Kaprun - Kitzsteinhorn/Maiskogel"
    store = DayStore(str(tmp_path / "data"), b"s" * 32, set(), resorts=[(name, 47.2, 12.7), ("Sölden", 46.9, 11.0)])
    server = make_server(0, [ORIGIN], store, CLIENT_ID, KeyCache(fetch=lambda: (b"{}", "max-age=3600")), EXPORT)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    api = Api(server.server_address[1])
    try:
        t_vis, t_ed, t_own = (signed_in(api, ec_k, c) for c in (b"vis", b"ed", b"own"))
        store._editors.add(store.account_for_token(t_ed))
        store._owners.add(store.account_for_token(t_own))
        st, up, _ = api.call("POST", "/day/uploads", token=t_vis, raw=GPX, headers={"Content-Type": "application/gpx+xml"})
        assert st == 201
        tid = "day-" + up["id"]
        routes = [("GET", "/day/studio/resorts"), ("GET", "/day/studio/resort?unknown=1"),
                  ("GET", "/day/studio/track?id=" + tid), ("GET", "/day/studio/bin"),
                  ("GET", "/day/studio/removed?id=" + tid),
                  ("POST", "/day/studio/track"), ("POST", "/day/studio/bin/empty")]
        for method, path in routes:
            assert api.call(method, path, {} if method == "POST" else None)[0] == 401, path
            assert api.call(method, path, {} if method == "POST" else None, t_vis)[0] == 403, path
        st, out, h = api.call("GET", "/day/studio/resorts", token=t_ed)
        assert st == 200 and out["role"] == "editor" and h["Cache-Control"] == "no-store"
        assert out["resorts"] == [{"resort": name, "new": 1, "reports": 0, "unsorted": 0}]
        from urllib.parse import quote
        st, out, _ = api.call("GET", "/day/studio/resort?name=" + quote(name, safe=""), token=t_ed)
        assert st == 200 and [t["id"] for t in out["tracks"]] == [tid] and out["reports"] == []
        assert api.call("GET", "/day/studio/resort?name=" + quote("Sölden"), token=t_ed)[1]["tracks"] == []
        assert api.call("GET", "/day/studio/resort?unknown=1", token=t_ed)[1] == {"tracks": [], "reports": []}
        assert api.call("GET", "/day/studio/resort", token=t_ed)[0] == 400
        st, out, _ = api.call("GET", "/day/studio/track?id=" + tid, token=t_ed)
        assert st == 200 and out["row"]["id"] == tid and out["row"]["resort"] == name
        assert out["editable"] and len(out["pieces"]) >= 1 and all(len(p) >= 2 for p in out["pieces"])
        assert api.call("GET", "/day/studio/track?id=nope", token=t_ed)[0] == 404
        total = sum(len(p) for p in out["pieces"])
        assert api.call("POST", "/day/studio/track", {"id": tid, "action": "edits", "edits": {"keep": [0, total + 5]}},
                        t_ed)[:2] == (400, {"error": "bad_edits"})
        assert api.call("POST", "/day/studio/track", {"id": tid, "action": "edits", "edits": {"keep": [0, 0]}},
                        t_ed)[:2] == (400, {"error": "nothing_left"})
        st, edited, _ = api.call("POST", "/day/studio/track", {"id": tid, "action": "edits", "edits": {"keep": [1, total - 1]}}, t_ed)
        assert st == 200 and edited["edits"] == {"keep": [1, total - 1], "cuts": []}
        assert api.call("POST", "/day/studio/track", {"id": tid, "action": "edits", "edits": None}, t_ed)[1]["edits"] is None
        st, out, _ = api.call("POST", "/day/studio/track", {"id": tid, "action": "meta", "resort": "Sölden"}, t_ed)
        assert st == 200 and out["resort"] == "Sölden"
        assert api.call("GET", "/day/studio/resorts", token=t_ed)[1]["resorts"][0]["resort"] == "Sölden"
        assert api.call("POST", "/day/studio/track", {"id": tid, "action": "meta", "resort": name}, t_ed)[0] == 200
        assert api.call("POST", "/day/studio/track", {"id": tid, "action": "nope"}, t_ed)[:2] == (400, {"error": "bad_action"})
        assert api.call("POST", "/day/studio/track", {"id": 5, "action": "bin"}, t_ed)[0] == 400
        st, out, _ = api.call("POST", "/day/studio/track", {"id": tid, "action": "bin"}, t_ed)
        assert st == 200 and out["state"] == "bin"
        assert api.call("POST", "/day/studio/track", {"id": tid, "action": "accept"}, t_ed)[:2] == (409, {"error": "in_bin"})
        st, out, _ = api.call("GET", "/day/studio/bin", token=t_ed)
        assert st == 200 and [t["id"] for t in out["tracks"]] == [tid]
        assert api.call("POST", "/day/studio/bin/empty", {}, t_ed)[0] == 403
        assert api.call("POST", "/day/studio/bin/empty", {}, t_own)[:2] == (200, {"removed": 1})
        assert api.call("GET", "/day/studio/bin", token=t_ed)[1] == {"tracks": []}
    finally:
        server.shutdown()
        server.server_close()
        store.close()


def test_decision_endpoints_are_for_staff(env, ec_k):
    api, store, _ = env
    t_ed, t_vis = signed_in(api, ec_k, b"ed"), signed_in(api, ec_k, b"vis")
    store._editors.add(store.account_for_token(t_ed))
    sq = {"type": "Polygon", "coordinates": [[[12, 47], [12.001, 47], [12.001, 47.001], [12, 47.001], [12, 47]]]}
    assert api.call("GET", "/day/studio/decisions")[0] == 401
    assert api.call("POST", "/day/studio/decision", {"shape": sq, "accept": True})[0] == 401
    assert api.call("GET", "/day/studio/decisions", token=t_vis)[0] == 403
    assert api.call("POST", "/day/studio/decision", {"shape": sq, "accept": True}, t_vis)[0] == 403
    st, d, _ = api.call("POST", "/day/studio/decision", {"shape": sq, "accept": True}, t_ed)
    assert st == 200 and d["id"].startswith("d-") and d["accept"] is True
    st, out, _ = api.call("GET", "/day/studio/decisions", token=t_ed)
    assert (st, out) == (200, {"decisions": [{k: v for k, v in d.items() if k != "log"}]})  # the log row is only in the answer to the change
    assert api.call("POST", "/day/studio/decision", {"id": "d-nope", "shape": sq, "accept": True}, t_ed)[:2] == (
        404, {"error": "not_found"})
    assert api.call("POST", "/day/studio/decision", {"shape": sq, "grade": 7}, t_ed)[:2] == (
        400, {"error": "bad_decision"})
    assert api.call("GET", "/day/export", token=EXPORT)[1]["decisions"][0]["id"] == d["id"]


def test_hidden_names_the_hidden_segments_and_nothing_else(env, ec_k):
    api, store, _ = env
    token = signed_in(api, ec_k, b"ed")
    store._editors.add(store.account_for_token(token))
    sq = {"type": "Polygon", "coordinates": [[[12, 47], [12.001, 47], [12.001, 47.001], [12, 47.001], [12, 47]]]}
    st, d, _ = api.call("POST", "/day/studio/decision",
                        {"shape": sq, "resort": "Testberg", "seg": "k-1", "version": "v1", "hide": True}, token)
    assert st == 200
    st, hid, h = api.call("GET", "/day/hidden")  # no token: the route is public
    assert (st, hid) == (200, {"files": [], "segments": {"v1": ["k-1"]}})
    assert h["Cache-Control"] == "public, max-age=60"
    assert api.call("POST", "/day/studio/decision", {"id": d["id"]}, token)[0] == 200  # withdrawn
    assert api.call("GET", "/day/hidden")[1] == {"files": [], "segments": {}}


def test_studio_tracks_batch_route(tmp_path, ec_k):
    store = DayStore(str(tmp_path / "data"), b"s" * 32, set())
    server = make_server(0, [ORIGIN], store, CLIENT_ID, KeyCache(fetch=lambda: (b"{}", "max-age=3600")), EXPORT)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    api = Api(server.server_address[1])
    try:
        t_vis, t_ed, t_own = (signed_in(api, ec_k, c) for c in (b"vis", b"ed", b"own"))
        store._editors.add(store.account_for_token(t_ed))
        store._owners.add(store.account_for_token(t_own))
        st, up, _ = api.call("POST", "/day/uploads", token=t_vis, raw=GPX, headers={"Content-Type": "application/gpx+xml"})
        assert st == 201
        tid = "day-" + up["id"]
        body = {"ids": [tid, "day-nope"], "action": "accept", "body": {}}
        assert api.call("POST", "/day/studio/tracks", body)[0] == 401
        assert api.call("POST", "/day/studio/tracks", body, t_vis)[0] == 403
        assert api.call("POST", "/day/studio/tracks", {**body, "action": "restore"}, t_ed)[:2] == (400, {"error": "bad_action"})
        assert api.call("POST", "/day/studio/tracks", {**body, "ids": ["day-x"] * 501}, t_ed)[:2] == (400, {"error": "too_many"})
        assert api.call("POST", "/day/studio/tracks", {"action": "accept"}, t_ed)[0] == 400
        st, out, _ = api.call("POST", "/day/studio/tracks", body, t_ed)
        assert st == 200 and out["results"] == [{"id": tid, "ok": True, "error": None},
                                                {"id": "day-nope", "ok": False, "error": "not_found"}]
        assert api.call("POST", "/day/studio/undo", {"id": out["log"]}, t_own)[0] == 204
    finally:
        server.shutdown()
        server.server_close()


def test_hide_route_is_own_only_and_changes_the_row(env, ec_k):
    api, store, _ = env
    t1 = signed_in(api, ec_k, b"cred-one")
    st, up, _ = api.call("POST", "/day/uploads", token=t1, raw=GPX,
                         headers={"Content-Type": "application/gpx+xml"})
    assert st == 201
    path = "/day/uploads/" + up["id"] + "/hide"
    assert api.call("POST", path, {"hidden": True})[0] == 401
    assert api.call("POST", path, {"hidden": "yes"}, t1)[0] == 400
    assert api.call("POST", "/day/uploads/" + "x" * 22 + "/hide", {"hidden": True}, t1)[0] == 404
    st, out, _ = api.call("POST", path, {"hidden": True}, t1)
    assert (st, out) == (200, {"ok": True})
    row = api.call("GET", "/day/uploads", token=t1)[1]["uploads"][0]
    assert row["status"] == "hidden" and {"km", "sketch"} <= set(row)
    other = store.create_account("1.1.1.1")
    t2 = store.new_session(other)
    assert api.call("POST", path, {"hidden": False}, t2)[0] == 403
    assert api.call("POST", path, {"hidden": False}, t1)[1] == {"ok": True}
    assert api.call("GET", "/day/uploads", token=t1)[1]["uploads"][0]["status"] != "hidden"


def test_any_account_turns_its_day_notifications_on_and_off(env, ec_k):
    api, store, server = env
    server.pusher = FakePusher()
    t = signed_in(api, ec_k, b"cred-day-push")
    body = {"endpoint": EPUSH}
    for method, path in (("POST", "/day/push/day"), ("DELETE", "/day/push/day"), ("POST", "/day/push/uses")):
        assert api.call(method, path, body)[0] == 401
        for bad in ("http://fcm.googleapis.com/x", "https://evil.example/x", 5, None):
            assert api.call(method, path, {"endpoint": bad}, t)[:2] == (400, {"error": "bad_endpoint"})
    assert api.call("GET", "/day/push/key", token=t)[:2] == (200, {"key": "K" * 87})
    assert api.call("POST", "/day/push/uses", body, t)[:2] == (200, {"uses": []})
    assert api.call("POST", "/day/push/day", body, t)[0] == 204
    assert api.call("POST", "/day/push/uses", body, t)[:2] == (200, {"uses": ["day"]})
    assert store.push_endpoints() == []  # not an owner device
    assert api.call("DELETE", "/day/push/day", body, t)[0] == 204
    assert api.call("POST", "/day/push/uses", body, t)[:2] == (200, {"uses": []})


def test_day_push_routes_are_limited_apart_from_sign_in(env, ec_k):
    api, _, server = env
    t = signed_in(api, ec_k, b"cred-day-limit")
    server.push_limiter.hits = 1
    assert api.call("POST", "/day/push/day", {"endpoint": EPUSH}, t)[0] == 204
    st, out, h = api.call("POST", "/day/push/uses", {"endpoint": EPUSH}, t)
    assert (st, out) == (429, {"error": "too_many_requests"}) and int(h["Retry-After"]) > 0
    assert api.call("POST", "/day/passkey/login/start", {})[0] == 200


def test_a_landed_day_is_pushed_and_a_gone_address_is_dropped(env, ec_k):
    api, store, server = env
    server.pusher = FakePusher(status=410)
    t = signed_in(api, ec_k, b"cred-day-gone")
    assert api.call("POST", "/day/push/day", {"endpoint": EPUSH}, t)[0] == 204
    st, up, _ = api.call("POST", "/day/uploads", token=t, raw=GPX)
    assert st == 201
    server.push_devices(store.day_landed([up["id"]]))
    assert server.pusher.done.wait(5)
    assert server.pusher.sent == [EPUSH]
    for _ in range(50):
        if not store.push_uses(store.account_for_token(t), EPUSH):
            break
        time.sleep(0.05)
    assert store.push_uses(store.account_for_token(t), EPUSH) == []


# ---------------- the date of the ski day ----------------

def test_an_upload_carries_the_date_the_person_gave(env, ec_k):
    api, _, _ = env
    t = signed_in(api, ec_k, b"c1")
    st, up, _ = api.call("POST", "/day/uploads?date=2025-03-02", token=t, raw=GPX)
    assert st == 201 and (up["season"], up["date"]) == ("2024-25", "2025-03-02")
    (mine,) = api.call("GET", "/day/uploads", token=t)[1]["uploads"]
    assert (mine["date"], mine["season"]) == ("2025-03-02", "2024-25")


def test_without_one_the_date_is_the_files_own(env, ec_k):
    api, _, _ = env
    t = signed_in(api, ec_k, b"c1")
    st, up, _ = api.call("POST", "/day/uploads", token=t, raw=GPX)
    assert st == 201 and up["season"] == "2025-26"
    assert api.call("GET", "/day/uploads", token=t)[1]["uploads"][0]["date"] == "2026-02-01"


def test_an_impossible_date_is_refused_and_costs_no_attempt(env, ec_k):
    api, store, _ = env
    t = signed_in(api, ec_k, b"c1")
    for bad in ("1970-01-01", "2999-01-01", "yesterday", ""):
        assert api.call("POST", f"/day/uploads?date={bad}", token=t, raw=GPX)[:2] == (400, {"error": "bad_date"})
    assert store._count("upload_account", store.account_for_token(t)) == 0
    assert api.call("GET", "/day/uploads", token=t)[1] == {"uploads": []}


def test_an_upload_keeps_an_end_that_the_server_finds_at_a_lift(env, ec_k):
    api, store, server = env
    asked, gpx = [], (FIX / "open_start.gpx").read_bytes()
    store._resorts = resorts = [("Here", 47.2, 12.7)]
    server.on_slope = lambda p: asked.append(p) or True
    token = api.register(ec_k, b"open-ends")[1]["token"]
    st, up, _ = api.call("POST", "/day/uploads", token=token, raw=gpx)
    assert st == 201 and asked
    (points,) = store._db.execute("select points from parts where upload=? order by n limit 1", (up["id"],)).fetchone()
    segments = parse_gpx(gpx)
    assert json.loads(points) == [list(p) for p in clean_day(segments, resorts, lambda p: True)["parts"][0]["points"]]
    assert json.loads(points) != [list(p) for p in clean_day(segments, resorts)["parts"][0]["points"]]
