import base64
import hashlib
import json
import struct

import pytest
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec, padding, rsa

from day import cbor, google, passkey
from day.cbor import CborError
from day.google import GoogleError, KeyCache, verify_id_token
from day.passkey import PasskeyError

ORIGINS = {"https://siterkep.hu", "https://www.siterkep.hu"}
ORIGIN = "https://siterkep.hu"
RP_HASH = hashlib.sha256(b"siterkep.hu").digest()
CHALLENGE = bytes(range(32))


def b64u(b):
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def enc(v):
    """A tiny CBOR encoder for the tests."""
    def head(major, n):
        if n < 24:
            return bytes([major << 5 | n])
        if n < 256:
            return bytes([major << 5 | 24, n])
        if n < 65536:
            return bytes([major << 5 | 25]) + struct.pack(">H", n)
        return bytes([major << 5 | 26]) + struct.pack(">I", n)
    if v is None:
        return b"\xf6"
    if v is True:
        return b"\xf5"
    if v is False:
        return b"\xf4"
    if isinstance(v, int):
        return head(0, v) if v >= 0 else head(1, -1 - v)
    if isinstance(v, bytes):
        return head(2, len(v)) + v
    if isinstance(v, str):
        b = v.encode()
        return head(3, len(b)) + b
    if isinstance(v, list):
        return head(4, len(v)) + b"".join(enc(x) for x in v)
    if isinstance(v, dict):
        return head(5, len(v)) + b"".join(enc(k) + enc(x) for k, x in v.items())
    raise TypeError(v)


@pytest.fixture(scope="module")
def ec_key():
    return ec.generate_private_key(ec.SECP256R1())


@pytest.fixture(scope="module")
def rsa_key():
    return rsa.generate_private_key(65537, 2048)


def ec_cose(key, alg=-7):
    n = key.public_key().public_numbers()
    return enc({1: 2, 3: alg, -1: 1, -2: n.x.to_bytes(32, "big"), -3: n.y.to_bytes(32, "big")})


def rsa_cose(key):
    n = key.public_key().public_numbers()
    return enc({1: 3, 3: -257, -1: n.n.to_bytes(256, "big"), -2: n.e.to_bytes(3, "big")})


def sign(key, data):
    if isinstance(key, ec.EllipticCurvePrivateKey):
        return key.sign(data, ec.ECDSA(hashes.SHA256()))
    return key.sign(data, padding.PKCS1v15(), hashes.SHA256())


def client_data(typ, challenge=CHALLENGE, origin=ORIGIN, **extra):
    d = {"type": typ, "challenge": b64u(challenge), "origin": origin}
    d.update(extra)
    return json.dumps(d).encode()


def auth_data(flags=0x05, count=0, rp=RP_HASH, attested=b""):
    return rp + bytes([flags]) + struct.pack(">I", count) + attested


def attested(cred_id, cose):
    return b"\x00" * 16 + struct.pack(">H", len(cred_id)) + cred_id + cose


def make_reg(key, cose, cred_id=b"cred-1", **kw):
    ad = auth_data(0x45, kw.pop("count", 0), attested=attested(cred_id, cose), **kw)
    return enc({"fmt": "none", "attStmt": {}, "authData": ad})


def make_login(key, count=1, cd=None, flags=0x05, rp=RP_HASH, sig=None):
    cd = cd if cd is not None else client_data("webauthn.get")
    ad = auth_data(flags, count, rp=rp)
    sig = sig if sig is not None else sign(key, ad + hashlib.sha256(cd).digest())
    return cd, ad, sig


KEYS = ["ec", "rsa"]


@pytest.fixture(params=KEYS)
def kc(request, ec_key, rsa_key):
    return (ec_key, ec_cose(ec_key)) if request.param == "ec" else (rsa_key, rsa_cose(rsa_key))


# ---------------- options ----------------

def test_registration_options():
    o = passkey.registration_options(CHALLENGE, b"u" * 16)
    assert o["rp"] == {"id": "siterkep.hu", "name": "siterkep.hu"}
    assert o["challenge"] == b64u(CHALLENGE)
    assert o["user"]["id"] == b64u(b"u" * 16)
    assert [p["alg"] for p in o["pubKeyCredParams"]] == [-7, -257]
    assert o["authenticatorSelection"] == {"residentKey": "required", "userVerification": "preferred"}
    assert o["attestation"] == "none"
    assert o["timeout"] == 300000
    json.dumps(o)


def test_login_options():
    o = passkey.login_options(CHALLENGE)
    assert o["challenge"] == b64u(CHALLENGE)
    assert o["rpId"] == "siterkep.hu"
    json.dumps(o)


# ---------------- registration ----------------

def test_register_happy(kc):
    key, cose = kc
    cid, ck, cnt = passkey.verify_registration(
        client_data("webauthn.create"), make_reg(key, cose, count=0), CHALLENGE, ORIGINS)
    assert cid == b"cred-1" and ck == cose and cnt == 0
    # the stored key verifies a later login
    cd, ad, sig = make_login(key, count=1)
    assert passkey.verify_login(cd, ad, sig, ck, 0, CHALLENGE, ORIGINS) == 1


def code(fn, *a):
    with pytest.raises(PasskeyError) as e:
        fn(*a)
    return e.value.code


def reg_ad(ec_key, ad):
    return enc({"fmt": "none", "attStmt": {}, "authData": ad})


def test_register_failures(ec_key):
    cose = ec_cose(ec_key)
    ao = make_reg(ec_key, cose)
    ok = client_data("webauthn.create")
    reg = passkey.verify_registration

    def run(cd=ok, att=ao, challenge=CHALLENGE):
        return code(reg, cd, att, challenge, ORIGINS)

    assert run(cd=client_data("webauthn.create", origin="https://evil.example")) == "bad_origin"
    assert run(cd=client_data("webauthn.get")) == "bad_type"
    assert run(cd=client_data("webauthn.create", challenge=b"x" * 32)) == "bad_challenge"
    assert run(cd=client_data("webauthn.create", crossOrigin=True)) == "cross_origin"
    reg(client_data("webauthn.create", crossOrigin=False), ao, CHALLENGE, ORIGINS)
    assert run(att=make_reg(ec_key, cose, rp=hashlib.sha256(b"evil").digest())) == "bad_rp"
    assert run(att=reg_ad(ec_key, auth_data(0x44, 0, attested=attested(b"c", cose)))) == "user_not_present"
    assert run(att=reg_ad(ec_key, auth_data(0x01))) == "no_credential"
    assert run(att=make_reg(ec_key, ec_cose(ec_key, alg=-8))) == "unsupported_alg"
    assert run(att=b"\xff\xff") == "bad_attestation"
    assert run(att=b"x" * 100000) == "bad_attestation"
    assert run(cd=b"not json") == "bad_client_data"
    assert run(cd=b"x" * 100000) == "bad_client_data"
    assert run(cd=b"[]") == "bad_client_data"
    assert run(challenge=b"") == "bad_challenge"
    assert run(challenge=b"short") == "bad_challenge"
    # a short expected challenge is refused even when the client echoes it
    assert run(cd=client_data("webauthn.create", challenge=b"short"), challenge=b"short") == "bad_challenge"
    bad = enc({1: 2, 3: -7, -1: 1, -2: b"\x01" * 32, -3: b"\x02" * 32})
    assert run(att=make_reg(ec_key, bad)) == "bad_key"


# ---------------- login ----------------

def test_login_happy(kc):
    key, cose = kc
    cd, ad, sig = make_login(key, count=5)
    assert passkey.verify_login(cd, ad, sig, cose, 4, CHALLENGE, ORIGINS) == 5
    assert passkey.verify_login(cd, ad, sig, cose, 0, CHALLENGE, ORIGINS) == 5
    # both zero is allowed
    cd, ad, sig = make_login(key, count=0)
    assert passkey.verify_login(cd, ad, sig, cose, 0, CHALLENGE, ORIGINS) == 0


def test_login_failures(ec_key):
    cose = ec_cose(ec_key)

    # Every case is signed correctly over its own data and carries a valid
    # counter (7 > stored 4), so the one check under test is the only reason
    # it can fail.
    def run(cd=None, flags=0x05, rp=RP_HASH, count=7, stored=4, cose=cose,
            challenge=CHALLENGE, origins=ORIGINS, sig=None, ad=None):
        c, a, s = make_login(ec_key, count=count, cd=cd, flags=flags, rp=rp)
        if ad is not None:
            a, s = ad, None
        if sig is not None:
            s = sig
        return code(passkey.verify_login, c, a, s if s is not None else b"", cose, stored, challenge, origins)

    # control: all fine
    c, a, s = make_login(ec_key, count=7)
    assert passkey.verify_login(c, a, s, cose, 4, CHALLENGE, ORIGINS) == 7

    assert run(cd=client_data("webauthn.get", origin="https://evil.example")) == "bad_origin"
    assert run(cd=client_data("webauthn.create")) == "bad_type"
    assert run(cd=client_data("webauthn.get", challenge=b"y" * 32)) == "bad_challenge"
    assert run(challenge=b"z" * 32) == "bad_challenge"
    assert run(challenge=b"") == "bad_challenge"
    assert run(challenge=b"short") == "bad_challenge"
    assert run(cd=client_data("webauthn.get", challenge=b"short"), challenge=b"short") == "bad_challenge"
    assert run(cd=client_data("webauthn.get", crossOrigin=True)) == "cross_origin"
    assert run(cd=b"not json") == "bad_client_data"
    assert run(rp=hashlib.sha256(b"evil").digest()) == "bad_rp"
    assert run(flags=0x04) == "user_not_present"
    assert run(ad=b"\x00" * 36) == "bad_auth_data"
    # signature problems
    c, a, s = make_login(ec_key, count=7)
    assert run(sig=s[:-1] + bytes([s[-1] ^ 1])) == "bad_signature"
    assert run(sig=b"") == "bad_signature"
    assert run(cose=ec_cose(ec.generate_private_key(ec.SECP256R1()))) == "bad_signature"
    # clientData changed after signing
    c2 = client_data("webauthn.get", origin="https://www.siterkep.hu")
    assert code(passkey.verify_login, c2, a, s, cose, 4, CHALLENGE, ORIGINS) == "bad_signature"
    assert run(cose=ec_cose(ec_key, alg=-8)) == "unsupported_alg"
    # counter: backwards, standing still, zero after non-zero
    assert run(count=3, stored=4) == "counter_replay"
    assert run(count=5, stored=5) == "counter_replay"
    assert run(count=5, stored=9) == "counter_replay"
    assert run(count=0, stored=4) == "counter_replay"
    # a configured extra origin is accepted
    c3, a3, s3 = make_login(ec_key, count=6, cd=client_data("webauthn.get", origin="https://x.example"))
    assert passkey.verify_login(c3, a3, s3, cose, 5, CHALLENGE, {"https://x.example"}) == 6


# ---------------- CBOR ----------------

def test_cbor_roundtrip():
    v = {"a": [1, -1, 24, 70000, b"xy", "é", None, True, False], 3: {"k": 0}}
    assert cbor.loads(enc(v)) == v


def test_cbor_rejects():
    for bad in (
        b"\x81" * 20 + b"\x00",            # depth bomb
        b"\x5a\xff\xff\xff\xff",           # length 2^32-1 bytes
        b"\x5b\x00\x00\x00\x01\x00\x00\x00\x00",  # length 2^32
        b"\x9f\x01\xff",                   # indefinite array
        b"\x5f\x41a\xff",                  # indefinite bytes
        b"\xbf\xff",                       # indefinite map
        b"\x01\x02",                       # trailing bytes
        b"\xc0\x01",                       # tag
        b"\xfb\x00\x00\x00\x00\x00\x00\x00\x00",  # float
        b"\xa2\x01\x01\x01\x02",           # duplicate key
        b"\xa1\x80\x01",                   # unhashable key
        b"",
        b"\x18",                           # truncated
        b"\x62\xff\xfe",                   # bad utf-8
    ):
        with pytest.raises(CborError):
            cbor.loads(bad)
    with pytest.raises(CborError):
        cbor.loads(enc(list(range(2000))))
    with pytest.raises(CborError):
        cbor.loads(enc([[1]]), max_depth=1)


# ---------------- Google ----------------

KID = "kid-1"
CLIENT = "client-123.apps.googleusercontent.com"
NOW = 1_800_000_000.0


def jwks(key, kid=KID):
    n = key.public_key().public_numbers()
    return {"keys": [{"kid": kid, "kty": "RSA", "alg": "RS256", "use": "sig",
                      "n": b64u(n.n.to_bytes(256, "big")), "e": b64u(n.e.to_bytes(3, "big"))}]}


def jwt(key, payload=None, header=None, sig=None):
    p = {"iss": "https://accounts.google.com", "aud": CLIENT, "sub": "1234567890",
         "exp": NOW + 3600, "iat": NOW - 10}
    p.update(payload or {})
    h = {"alg": "RS256", "kid": KID, "typ": "JWT"}
    h.update(header or {})
    si = b64u(json.dumps(h).encode()) + "." + b64u(json.dumps(p).encode())
    if sig is None:
        sig = key.sign(si.encode(), padding.PKCS1v15(), hashes.SHA256())
    return si + "." + b64u(sig)


def gcheck(token, key, **kw):
    return verify_id_token(token, kw.get("client", CLIENT), lambda: jwks(key), kw.get("now", NOW))


def test_google_happy(rsa_key):
    assert gcheck(jwt(rsa_key), rsa_key) == "1234567890"
    assert gcheck(jwt(rsa_key, {"iss": "accounts.google.com"}), rsa_key) == "1234567890"


def test_google_refusals(rsa_key):
    other = rsa.generate_private_key(65537, 2048)
    cases = [
        jwt(rsa_key, {"aud": "someone-else"}),
        jwt(rsa_key, {"aud": [CLIENT]}),
        jwt(rsa_key, {"exp": NOW - 1}),
        jwt(rsa_key, {"exp": NOW}),
        jwt(rsa_key, {"exp": "9999999999"}),
        jwt(rsa_key, {"exp": True}),
        jwt(rsa_key, {"exp": float("nan")}),
        jwt(rsa_key, {"exp": float("inf")}),
        jwt(rsa_key, {"iat": None}),
        jwt(rsa_key, {"iat": "1799999990"}),
        jwt(rsa_key, {"iat": True}),
        jwt(rsa_key, {"iat": float("nan")}),
        jwt(rsa_key, {"iat": float("inf")}),
        jwt(rsa_key, {"iat": NOW + 301}),
        jwt(rsa_key, {"iss": "https://evil.example"}),
        jwt(rsa_key, {"sub": ""}),
        jwt(rsa_key, {"sub": 5}),
        jwt(rsa_key, header={"kid": "unknown"}),
        jwt(rsa_key, header={"alg": "none"}, sig=b""),
        jwt(rsa_key, header={"alg": "HS256"}, sig=b"x" * 32),
        jwt(other),
        jwt(rsa_key, sig=b"\x00" * 256),
        "a.b",
        "a.b.c.d",
        "",
        "!!!.!!!.!!!",
        jwt(rsa_key) + "A" * 10000,
    ]
    for t in cases:
        with pytest.raises(GoogleError):
            gcheck(t, rsa_key)
    with pytest.raises(GoogleError):
        verify_id_token(jwt(rsa_key), CLIENT, lambda: {"keys": "x"}, NOW)
    with pytest.raises(GoogleError):
        verify_id_token(jwt(rsa_key), "", lambda: jwks(rsa_key), NOW)


def test_google_iat_limit_is_inclusive(rsa_key):
    assert gcheck(jwt(rsa_key, {"iat": NOW + 300}), rsa_key) == "1234567890"


def test_key_cache_honours_max_age(rsa_key):
    calls = []
    clock = [1000.0]

    def fetch():
        calls.append(1)
        return json.dumps(jwks(rsa_key)).encode(), "public, max-age=600, must-revalidate"

    kc = KeyCache(fetch=fetch, clock=lambda: clock[0])
    assert kc()["keys"][0]["kid"] == KID
    kc()
    assert len(calls) == 1
    clock[0] += 601
    kc()
    assert len(calls) == 2


def test_key_cache_caps_at_24h_and_survives_failure(rsa_key):
    calls = []
    clock = [0.0]
    fail = [False]

    def fetch():
        calls.append(1)
        if fail[0]:
            raise OSError("down")
        return json.dumps(jwks(rsa_key)).encode(), "max-age=99999999"

    kc = KeyCache(fetch=fetch, clock=lambda: clock[0])
    kc()
    clock[0] = 86399
    kc()
    assert len(calls) == 1
    clock[0] = 86401
    fail[0] = True
    assert kc()["keys"]  # stale keys beat an outage
    fail2 = KeyCache(fetch=fetch, clock=lambda: clock[0])
    with pytest.raises(GoogleError):
        fail2()


def test_key_cache_bad_body():
    kc = KeyCache(fetch=lambda: (b"not json", None), clock=lambda: 0.0)
    with pytest.raises(GoogleError):
        kc()
