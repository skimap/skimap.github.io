"""Web push (VAPID, no payload) to tell the owners that someone uploaded a day.

Standard library plus `cryptography` (python3-cryptography). The private key lives in one PEM
file (mode 600) and is made on first use. The opener and the clock are injected so tests never
touch the network.
"""
from __future__ import annotations

import base64
import json
import os
import time
import urllib.error
import urllib.request
from urllib.parse import urlsplit

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature

TIMEOUT = 10  # seconds per push
MAX_ENDPOINT = 1000
HOSTS = {"fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"}
SUFFIXES = (".notify.windows.com",)


def _b64u(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode("ascii")


def valid_endpoint(url: object) -> bool:
    if not isinstance(url, str) or not url or len(url) > MAX_ENDPOINT:
        return False
    try:
        u = urlsplit(url)
        host, port = u.hostname or "", u.port
    except ValueError:
        return False
    if u.scheme != "https" or u.username or u.password or port not in (None, 443):
        return False
    return host in HOSTS or any(host.endswith(s) and len(host) > len(s) for s in SUFFIXES)


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """The signed request is for this push service only: never follow it elsewhere."""
    def redirect_request(self, *args, **kwargs):
        return None


_open = urllib.request.build_opener(_NoRedirect).open


class Pusher:
    def __init__(self, key_path: str, subject: str = "https://siterkep.hu",
                 opener=_open, clock=time.time):
        self.subject, self.opener, self.clock = subject, opener, clock
        self.key = self._load(key_path)
        point = self.key.public_key().public_bytes(serialization.Encoding.X962,
                                                   serialization.PublicFormat.UncompressedPoint)
        self._public = _b64u(point)

    @staticmethod
    def _load(path: str):
        if os.path.exists(path):
            with open(path, "rb") as f:
                return serialization.load_pem_private_key(f.read(), password=None)
        key = ec.generate_private_key(ec.SECP256R1())
        pem = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                                serialization.NoEncryption())
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "wb") as f:
            f.write(pem)
        return key

    def public_key(self) -> str:
        return self._public

    def headers(self, endpoint: str) -> dict:
        u = urlsplit(endpoint)
        head = _b64u(json.dumps({"typ": "JWT", "alg": "ES256"}, separators=(",", ":")).encode())
        claims = _b64u(json.dumps({"aud": f"{u.scheme}://{u.netloc}", "exp": int(self.clock()) + 12 * 3600,
                                   "sub": self.subject}, separators=(",", ":")).encode())
        signing = f"{head}.{claims}".encode("ascii")
        r, s = decode_dss_signature(self.key.sign(signing, ec.ECDSA(hashes.SHA256())))
        sig = _b64u(r.to_bytes(32, "big") + s.to_bytes(32, "big"))
        return {"Authorization": f"vapid t={head}.{claims}.{sig}, k={self._public}",
                "TTL": "86400", "Urgency": "normal"}

    def send(self, endpoint: str) -> int:
        """HTTP status of the push service's answer; 0 when it could not be reached."""
        req = urllib.request.Request(endpoint, data=b"", method="POST", headers=self.headers(endpoint))
        try:
            with self.opener(req, timeout=TIMEOUT) as r:
                return int(r.status)
        except urllib.error.HTTPError as e:
            return e.code
        except Exception:
            return 0
