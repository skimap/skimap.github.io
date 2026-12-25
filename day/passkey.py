"""WebAuthn passkey registration and login verification (ES256 and RS256).

Every failure raises PasskeyError with a short code. All input is untrusted.
"""
import base64
import hashlib
import hmac
import json

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec, padding, rsa

from . import cbor

RP_ID = "siterkep.hu"
RP_HASH = hashlib.sha256(RP_ID.encode()).digest()
MAX_CLIENT_DATA = 4096
MAX_ATTESTATION = 16384
MAX_AUTH_DATA = 16384
MAX_SIGNATURE = 1024
FLAG_UP = 0x01
FLAG_UV = 0x04
FLAG_AT = 0x40


class PasskeyError(Exception):
    def __init__(self, code):
        super().__init__(code)
        self.code = code


def _b64u(b):
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode("ascii")


def registration_options(challenge, user_id):
    return {
        "rp": {"id": RP_ID, "name": RP_ID},
        "user": {"id": _b64u(user_id), "name": RP_ID, "displayName": RP_ID},
        "challenge": _b64u(challenge),
        "pubKeyCredParams": [
            {"type": "public-key", "alg": -7},
            {"type": "public-key", "alg": -257},
        ],
        "authenticatorSelection": {"residentKey": "required", "userVerification": "preferred"},
        "attestation": "none",
        "timeout": 300000,
    }


def login_options(challenge):
    return {
        "challenge": _b64u(challenge),
        "rpId": RP_ID,
        "userVerification": "preferred",
        "timeout": 300000,
    }


def _check_client_data(raw, typ, challenge, origins):
    if not isinstance(challenge, (bytes, bytearray)) or len(challenge) < 16:
        raise PasskeyError("bad_challenge")
    if not isinstance(raw, (bytes, bytearray)) or len(raw) > MAX_CLIENT_DATA:
        raise PasskeyError("bad_client_data")
    try:
        cd = json.loads(bytes(raw).decode("utf-8"))
    except (ValueError, RecursionError):
        raise PasskeyError("bad_client_data") from None
    if not isinstance(cd, dict):
        raise PasskeyError("bad_client_data")
    if cd.get("type") != typ:
        raise PasskeyError("bad_type")
    got = cd.get("challenge")
    if not isinstance(got, str) or not hmac.compare_digest(
            got.encode("utf-8", "replace"), _b64u(challenge).encode()):
        raise PasskeyError("bad_challenge")
    origin = cd.get("origin")
    if not isinstance(origin, str) or origin not in origins:
        raise PasskeyError("bad_origin")
    if cd.get("crossOrigin", False) is not False:
        raise PasskeyError("cross_origin")


def _parse_auth_data(ad):
    if not isinstance(ad, (bytes, bytearray)) or len(ad) < 37 or len(ad) > MAX_AUTH_DATA:
        raise PasskeyError("bad_auth_data")
    ad = bytes(ad)
    if not hmac.compare_digest(ad[:32], RP_HASH):
        raise PasskeyError("bad_rp")
    flags = ad[32]
    if not flags & FLAG_UP:
        raise PasskeyError("user_not_present")
    return flags, int.from_bytes(ad[33:37], "big"), ad


def _public_key(cose_bytes):
    """Return (public_key, alg) from a COSE key; raise PasskeyError."""
    try:
        k = cbor.loads(cose_bytes)
        if not isinstance(k, dict):
            raise ValueError
        kty, alg = k.get(1), k.get(3)
        if kty == 2 and alg == -7 and k.get(-1) == 1:
            x, y = k.get(-2), k.get(-3)
            if not (isinstance(x, bytes) and isinstance(y, bytes) and len(x) == 32 and len(y) == 32):
                raise ValueError
            nums = ec.EllipticCurvePublicNumbers(
                int.from_bytes(x, "big"), int.from_bytes(y, "big"), ec.SECP256R1())
            return nums.public_key(), -7
        if kty == 3 and alg == -257:
            n, e = k.get(-1), k.get(-2)
            if not (isinstance(n, bytes) and isinstance(e, bytes)) or not 0 < len(e) <= 8:
                raise ValueError
            n_int = int.from_bytes(n, "big")
            if n_int.bit_length() < 2048 or n_int.bit_length() > 8192:
                raise ValueError
            return rsa.RSAPublicNumbers(int.from_bytes(e, "big"), n_int).public_key(), -257
    except (cbor.CborError, ValueError, TypeError):
        raise PasskeyError("bad_key") from None
    raise PasskeyError("unsupported_alg")


def verify_registration(client_data_json, attestation_object, challenge, origins):
    _check_client_data(client_data_json, "webauthn.create", challenge, origins)
    if not isinstance(attestation_object, (bytes, bytearray)) or len(attestation_object) > MAX_ATTESTATION:
        raise PasskeyError("bad_attestation")
    try:
        att = cbor.loads(bytes(attestation_object))
    except cbor.CborError:
        raise PasskeyError("bad_attestation") from None
    if not isinstance(att, dict) or not isinstance(att.get("authData"), bytes):
        raise PasskeyError("bad_attestation")
    flags, count, ad = _parse_auth_data(att["authData"])
    if not flags & FLAG_AT:
        raise PasskeyError("no_credential")
    if len(ad) < 55:
        raise PasskeyError("bad_auth_data")
    n = int.from_bytes(ad[53:55], "big")
    if n == 0 or n > 1023 or len(ad) < 55 + n:
        raise PasskeyError("bad_auth_data")
    cred_id = ad[55:55 + n]
    try:
        _, end = cbor.loads_prefix(ad[55 + n:])
    except cbor.CborError:
        raise PasskeyError("bad_key") from None
    cose = ad[55 + n:55 + n + end]
    _public_key(cose)
    return cred_id, cose, count


def verify_login(client_data_json, authenticator_data, signature, cose_key,
                 stored_count, challenge, origins, need_verified=False):
    """The new sign count. `need_verified`: the device must have checked who holds it (fingerprint, face, PIN)."""
    _check_client_data(client_data_json, "webauthn.get", challenge, origins)
    flags, count, ad = _parse_auth_data(authenticator_data)
    if need_verified and not flags & FLAG_UV:
        raise PasskeyError("user_not_verified")
    if not isinstance(signature, (bytes, bytearray)) or not 0 < len(signature) <= MAX_SIGNATURE:
        raise PasskeyError("bad_signature")
    pub, alg = _public_key(cose_key)
    signed = ad + hashlib.sha256(bytes(client_data_json)).digest()
    try:
        if alg == -7:
            pub.verify(bytes(signature), signed, ec.ECDSA(hashes.SHA256()))
        else:
            pub.verify(bytes(signature), signed, padding.PKCS1v15(), hashes.SHA256())
    except (InvalidSignature, ValueError):
        raise PasskeyError("bad_signature") from None
    if not (count == 0 and stored_count == 0) and count <= stored_count:
        raise PasskeyError("counter_replay")
    return count
