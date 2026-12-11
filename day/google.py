"""Google ID token (RS256 JWT) verification and a cached key source."""
import base64
import binascii
import json
import math
import threading
import time
import urllib.request

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding, rsa

CERTS_URL = "https://www.googleapis.com/oauth2/v3/certs"
ISSUERS = ("accounts.google.com", "https://accounts.google.com")
MAX_TOKEN = 8192
MAX_KEYS_BODY = 100_000
MAX_AGE_CAP = 86400
MIN_AGE = 60
DEFAULT_AGE = 3600


class GoogleError(Exception):
    def __init__(self, code):
        super().__init__(code)
        self.code = code


def _unb64(s):
    if not isinstance(s, str) or not s.isascii():
        raise GoogleError("bad_token")
    try:
        return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))
    except (binascii.Error, ValueError):
        raise GoogleError("bad_token") from None


def _json(part):
    try:
        v = json.loads(_unb64(part).decode("utf-8"))
    except (ValueError, RecursionError):
        raise GoogleError("bad_token") from None
    if not isinstance(v, dict):
        raise GoogleError("bad_token")
    return v


def _num(v):
    """A finite number (not a bool; JSON's NaN and Infinity are refused)."""
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def verify_id_token(token, client_id, keys, now):
    """Return the Google `sub` of a valid ID token or raise GoogleError."""
    if not isinstance(client_id, str) or not client_id:
        raise GoogleError("no_client_id")
    if not isinstance(token, str) or len(token) > MAX_TOKEN:
        raise GoogleError("bad_token")
    parts = token.split(".")
    if len(parts) != 3:
        raise GoogleError("bad_token")
    header, payload = _json(parts[0]), _json(parts[1])
    sig = _unb64(parts[2])
    if header.get("alg") != "RS256":
        raise GoogleError("bad_alg")
    kid = header.get("kid")
    try:
        jwk = next(k for k in keys().get("keys", [])
                   if isinstance(k, dict) and k.get("kid") == kid and k.get("kty") == "RSA")
        n = int.from_bytes(_unb64(jwk["n"]), "big")
        e = int.from_bytes(_unb64(jwk["e"]), "big")
        pub = rsa.RSAPublicNumbers(e, n).public_key()
    except StopIteration:
        raise GoogleError("unknown_key") from None
    except GoogleError:
        raise
    except (KeyError, TypeError, ValueError, AttributeError):
        raise GoogleError("bad_keys") from None
    try:
        pub.verify(sig, (parts[0] + "." + parts[1]).encode("ascii"),
                   padding.PKCS1v15(), hashes.SHA256())
    except (InvalidSignature, ValueError):
        raise GoogleError("bad_signature") from None
    if payload.get("iss") not in ISSUERS:
        raise GoogleError("bad_issuer")
    if payload.get("aud") != client_id:
        raise GoogleError("bad_audience")
    exp = payload.get("exp")
    if not _num(exp) or exp <= now:
        raise GoogleError("expired")
    iat = payload.get("iat")
    if not _num(iat) or iat > now + 300:
        raise GoogleError("not_yet_valid")
    nbf = payload.get("nbf")
    if nbf is not None and (not _num(nbf) or nbf > now + 60):
        raise GoogleError("not_yet_valid")
    sub = payload.get("sub")
    if not isinstance(sub, str) or not 0 < len(sub) <= 255:
        raise GoogleError("bad_subject")
    return sub


def _fetch_certs():
    req = urllib.request.Request(CERTS_URL, headers={"User-Agent": "siterkep-day"})
    with urllib.request.urlopen(req, timeout=5) as r:
        return r.read(MAX_KEYS_BODY + 1), r.headers.get("Cache-Control")


def _max_age(header):
    for part in (header or "").split(","):
        name, _, val = part.strip().partition("=")
        if name.lower() == "max-age":
            try:
                return max(MIN_AGE, min(int(val), MAX_AGE_CAP))
            except ValueError:
                break
    return DEFAULT_AGE


class KeyCache:
    """Callable returning Google's JWKS, cached for the response's max-age."""

    def __init__(self, fetch=_fetch_certs, clock=time.time):
        self._fetch = fetch
        self._clock = clock
        self._lock = threading.Lock()
        self._keys = None
        self._until = 0.0

    def __call__(self):
        with self._lock:
            now = self._clock()
            if self._keys is not None and now < self._until:
                return self._keys
            try:
                body, cc = self._fetch()
                if len(body) > MAX_KEYS_BODY:
                    raise ValueError("too big")
                keys = json.loads(body.decode("utf-8"))
                if not isinstance(keys, dict) or not isinstance(keys.get("keys"), list):
                    raise ValueError("bad keys")
            except Exception:
                if self._keys is not None:
                    self._until = now + MIN_AGE  # do not hammer a failing endpoint
                    return self._keys
                raise GoogleError("keys_unavailable") from None
            self._keys = keys
            self._until = now + _max_age(cc)
            return keys
