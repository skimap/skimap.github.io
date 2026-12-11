import base64
import json
import os
import stat
import urllib.error

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature

from day.webpush import Pusher, valid_endpoint

EP = "https://fcm.googleapis.com/fcm/send/abc123"


def unb64(s):
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def test_key_is_made_once_and_kept_private(tmp_path):
    path = str(tmp_path / "vapid.pem")
    a = Pusher(path)
    assert stat.S_IMODE(os.stat(path).st_mode) == 0o600
    key = a.public_key()
    assert len(key) == 87 and "=" not in key
    assert len(unb64(key)) == 65 and unb64(key)[0] == 4
    assert Pusher(path).public_key() == key


def test_vapid_header_verifies(tmp_path):
    p = Pusher(str(tmp_path / "vapid.pem"), subject="https://example.test", clock=lambda: 1000.0)
    auth = p.headers(EP + "?x=1")["Authorization"]
    assert auth == f"vapid t={auth[8:auth.index(',')]}, k={p.public_key()}"
    jwt = auth[len("vapid t="):auth.index(",")]
    h, c, s = jwt.split(".")
    assert json.loads(unb64(h)) == {"typ": "JWT", "alg": "ES256"}
    assert json.loads(unb64(c)) == {"aud": "https://fcm.googleapis.com", "exp": 1000 + 12 * 3600,
                                    "sub": "https://example.test"}
    raw = unb64(s)
    assert len(raw) == 64
    pub = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), unb64(p.public_key()))
    pub.verify(encode_dss_signature(int.from_bytes(raw[:32], "big"), int.from_bytes(raw[32:], "big")),
               (h + "." + c).encode(), ec.ECDSA(hashes.SHA256()))


class Resp:
    def __init__(self, status):
        self.status = status

    def __enter__(self):
        return self

    def __exit__(self, *a):
        pass


def test_send_posts_an_empty_body(tmp_path):
    seen = []

    def opener(req, timeout=None):
        seen.append((req, timeout))
        return Resp(201)

    p = Pusher(str(tmp_path / "vapid.pem"), opener=opener)
    assert p.send(EP) == 201
    req, timeout = seen[0]
    assert req.full_url == EP and req.get_method() == "POST"
    assert not req.data
    h = {k.lower(): v for k, v in req.header_items()}
    assert h["ttl"] == "86400" and h["urgency"] == "normal"
    assert h["authorization"].startswith("vapid t=")
    assert timeout == 10


def test_send_returns_http_status_and_zero_on_network_error(tmp_path):
    def gone(req, timeout=None):
        raise urllib.error.HTTPError(req.full_url, 410, "gone", {}, None)

    def down(req, timeout=None):
        raise OSError("down")

    assert Pusher(str(tmp_path / "a.pem"), opener=gone).send(EP) == 410
    assert Pusher(str(tmp_path / "b.pem"), opener=down).send(EP) == 0


def test_valid_endpoint():
    assert valid_endpoint(EP)
    assert valid_endpoint("https://updates.push.services.mozilla.com/wpush/v2/x")
    assert valid_endpoint("https://web.push.apple.com/abc")
    assert valid_endpoint("https://db5p.notify.windows.com/?token=x")
    assert not valid_endpoint("http://fcm.googleapis.com/x")
    assert not valid_endpoint("https://evil.example/x")
    assert not valid_endpoint("https://fcm.googleapis.com.evil.example/x")
    assert not valid_endpoint("https://notify.windows.com/x")
    assert not valid_endpoint("https://fcm.googleapis.com/" + "a" * 1000)
    assert not valid_endpoint("")
