"""Live group positions for a small group of skiers. Standard library only.

State lives in memory: nothing is written to disk and no access log is kept.
Run it with `python3 -m live.server` behind a TLS-terminating proxy (see docs/setup-live.md).
"""
from __future__ import annotations

import json
import math
import os
import re
import secrets
import threading
import time
import unicodedata
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Callable

MAX_BODY = 1024
MAX_MEMBERS = 30
MAX_GROUPS = 5000
CREATE_PER_HOUR = 10
POST_INTERVAL = 5
MEMBER_TTL = 600
GROUP_TTL = 43200
SWEEP_EVERY = 60
NAME_MAX = 24

ID_RE = re.compile(r"[A-Za-z0-9_-]{22}")
DEFAULT_ORIGINS = "https://siterkep.hu,https://www.siterkep.hu"


class LiveError(Exception):
    def __init__(self, status: int, code: str, retry_after: int | None = None):
        super().__init__(f"{status} {code}")
        self.status = status
        self.code = code
        self.retry_after = retry_after


def _is_id(value: object) -> bool:
    return isinstance(value, str) and ID_RE.fullmatch(value) is not None


def _number(value: object) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise LiveError(400, "bad_request")
    return float(value)


class Store:
    """All groups. Every public method takes the one lock, so handler threads can share it."""

    def __init__(self, clock: Callable[[], float] = time.time):
        self.clock = clock
        self.lock = threading.Lock()
        self.groups: dict[str, dict] = {}
        self.creates: dict[str, list[float]] = {}
        self.started = clock()

    def _new_group(self, ip: str, now: float, gid: str | None = None) -> str:
        """Count one creation against `ip` and add a group. Caller holds the lock."""
        hits = [t for t in self.creates.get(ip, []) if now - t < 3600]
        if len(hits) >= CREATE_PER_HOUR:
            self.creates[ip] = hits
            raise LiveError(429, "too_many_groups", retry_after=int(3600 - (now - hits[0])) + 1)
        if len(self.groups) >= MAX_GROUPS:
            raise LiveError(503, "full")
        hits.append(now)
        self.creates[ip] = hits
        gid = gid or secrets.token_urlsafe(16)
        self.groups[gid] = {"members": {}, "touched": now}
        return gid

    def create(self, ip: str) -> str:
        with self.lock:
            return self._new_group(ip, self.clock())

    def post(self, gid: str, body: object, ip: str) -> dict:
        if not _is_id(gid) or not isinstance(body, dict):
            raise LiveError(400, "bad_request")
        member = body.get("member")
        if not _is_id(member):
            raise LiveError(400, "bad_request")
        name = body.get("name")
        name = name.strip() if isinstance(name, str) else ""
        if not 1 <= len(name) <= NAME_MAX:
            raise LiveError(400, "bad_name")
        # control characters (Cc) and format characters (Cf, e.g. the bidi overrides) have no place in a name
        if any(unicodedata.category(c) in ("Cc", "Cf") for c in name):
            raise LiveError(400, "bad_name")
        lat, lon, acc = body.get("lat"), body.get("lon"), body.get("acc")
        if (lat is None) != (lon is None):
            raise LiveError(400, "bad_request")
        if lat is not None:
            lat, lon = _number(lat), _number(lon)
            if not (-90 <= lat <= 90 and -180 <= lon <= 180):
                raise LiveError(400, "bad_request")
        if acc is not None:
            acc = _number(acc)
            if acc < 0:
                raise LiveError(400, "bad_request")
        with self.lock:
            now = self.clock()
            group = self.groups.get(gid)
            if group is not None and now - group["touched"] > GROUP_TTL:
                del self.groups[gid]
                group = None
            if group is None:
                # After a restart every group is forgotten. For one group lifetime an unknown id may
                # be a group from before the restart, so it is recreated; later, it really has ended.
                if now - self.started > GROUP_TTL:
                    raise LiveError(404, "ended")
                self._new_group(ip, now, gid)
                group = self.groups[gid]
            members = group["members"]
            self._drop_stale(members, now)
            known = members.get(member)
            if known is not None:
                wait = POST_INTERVAL - (now - known["t"])
                if wait > 0:
                    raise LiveError(429, "too_fast", retry_after=math.ceil(wait))
            elif len(members) >= MAX_MEMBERS:
                raise LiveError(409, "group_full")
            members[member] = {"name": name, "lat": lat, "lon": lon, "acc": acc, "t": now}
            group["touched"] = now
            return {
                "members": [
                    {"id": mid, "name": m["name"], "lat": m["lat"], "lon": m["lon"],
                     "acc": m["acc"], "age": int(now - m["t"])}
                    for mid, m in members.items()
                ],
                "now": int(now),
            }

    def leave(self, gid: str, mid: str) -> None:
        if not _is_id(gid) or not _is_id(mid):
            raise LiveError(400, "bad_request")
        with self.lock:
            group = self.groups.get(gid)
            if group is not None:
                group["members"].pop(mid, None)

    def sweep(self) -> None:
        with self.lock:
            now = self.clock()
            for gid in [g for g, v in self.groups.items() if now - v["touched"] > GROUP_TTL]:
                del self.groups[gid]
            for group in self.groups.values():
                self._drop_stale(group["members"], now)
            for ip in list(self.creates):
                self.creates[ip] = [t for t in self.creates[ip] if now - t < 3600]
                if not self.creates[ip]:
                    del self.creates[ip]

    @staticmethod
    def _drop_stale(members: dict, now: float) -> None:
        for mid in [m for m, v in members.items() if now - v["t"] > MEMBER_TTL]:
            del members[mid]


class Handler(BaseHTTPRequestHandler):
    server_version = "skimap-live"
    sys_version = ""
    timeout = 10  # a stalled client must not hold a thread forever

    def log_message(self, *args) -> None:  # no access log
        pass

    # -- plumbing --

    def _client_ip(self) -> str:
        peer = self.client_address[0]
        forwarded = self.headers.get("X-Forwarded-For")
        if peer == "127.0.0.1" and forwarded:
            return forwarded.split(",")[-1].strip() or peer
        return peer

    def _send(self, status: int, payload: bytes = b"", ctype: str = "application/json",
              extra: dict[str, str] | None = None) -> None:
        self.send_response(status)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Vary", "Origin")
        origin = self.headers.get("Origin")
        if origin and origin in self.server.origins:
            self.send_header("Access-Control-Allow-Origin", origin)
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        if status != 204:
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(payload)))
        self.send_header("Connection", "close")
        self.end_headers()
        if payload and status != 204:
            self.wfile.write(payload)

    def _json(self, status: int, obj: object, extra: dict[str, str] | None = None) -> None:
        self._send(status, json.dumps(obj, separators=(",", ":")).encode(), extra=extra)

    def _read_body(self) -> bytes:
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            raise LiveError(400, "bad_request")
        if length < 0:
            raise LiveError(400, "bad_request")
        if length > MAX_BODY:
            raise LiveError(413, "too_large")
        return self.rfile.read(length)

    def _dispatch(self, method: str) -> None:
        try:
            self._route(method)
        except LiveError as e:
            extra = {"Retry-After": str(e.retry_after)} if e.retry_after else None
            self._json(e.status, {"error": e.code}, extra)

    def _route(self, method: str) -> None:
        parts = self.path.split("?")[0].strip("/").split("/")
        store: Store = self.server.store
        if parts == ["health"] and method == "GET":
            return self._send(200, b"ok", "text/plain")
        if parts == ["g"] and method == "POST":
            self._read_body()
            return self._json(201, {"group": store.create(self._client_ip())})
        if len(parts) == 2 and parts[0] == "g" and method == "POST":
            raw = self._read_body()
            try:
                data = json.loads(raw)
            except ValueError:
                raise LiveError(400, "bad_json")
            return self._json(200, store.post(parts[1], data, self._client_ip()))
        if len(parts) == 3 and parts[0] == "g" and method == "DELETE":
            store.leave(parts[1], parts[2])
            return self._send(204)
        raise LiveError(404, "not_found")

    # -- verbs --

    def do_GET(self) -> None:
        self._dispatch("GET")

    def do_POST(self) -> None:
        self._dispatch("POST")

    def do_DELETE(self) -> None:
        self._dispatch("DELETE")

    def do_OPTIONS(self) -> None:
        self._send(204, extra={
            "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
            "Access-Control-Allow-Headers": "Content-Type",
            "Access-Control-Max-Age": "600",
        })


class LiveServer(ThreadingHTTPServer):
    daemon_threads = True

    def handle_error(self, request, client_address) -> None:
        # Client disconnects and stray exceptions must not print tracebacks into the journal.
        pass


def make_server(port: int, origins, store: Store, host: str = "127.0.0.1") -> ThreadingHTTPServer:
    server = LiveServer((host, port), Handler)
    server.origins = frozenset(origins)
    server.store = store
    return server


def _sweep_forever(store: Store) -> None:
    while True:
        time.sleep(SWEEP_EVERY)
        store.sweep()


def main() -> None:
    port = int(os.environ.get("LIVE_PORT", "8787"))
    origins = [o.strip() for o in os.environ.get("LIVE_ORIGINS", DEFAULT_ORIGINS).split(",") if o.strip()]
    store = Store()
    threading.Thread(target=_sweep_forever, args=(store,), daemon=True).start()
    make_server(port, origins, store).serve_forever()


if __name__ == "__main__":
    main()
