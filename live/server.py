"""Live group positions for a small group of skiers, and what everyone shares: the weather forecast and which lifts are
open. Standard library only.

State lives in memory: nothing is written to disk and no access log is kept.
Run it with `python3 -m live.server` behind a TLS-terminating proxy (see docs/setup-live.md).
"""
from __future__ import annotations

import hashlib
import json
import math
import os
import re
import secrets
import sys
import threading
import time
import unicodedata
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Callable

from live.errors import LiveError
from live.forecast import WARM_EVERY, Forecasts
from live.status import Statuses
from live.version import version

HEALTH = " ".join(["ok", version()]).strip().encode()  # "ok 1a2b3c4": which commit runs here

MAX_BODY = 1024
MAX_MEMBERS = 30
MAX_GROUPS = 5000
CREATE_PER_HOUR = 10
POST_INTERVAL = 5
MEMBER_TTL = 600
GROUP_TTL = 43200
SWEEP_EVERY = 60
NAME_MAX = 24
MEET_TTL = 10800
LABEL_MAX = 40
ETA_MAX = 86400
MODES = ("fastest", "blue", "red")
WAYS = ("easy", "hard")
VIA_MAX = 5

ID_RE = re.compile(r"[A-Za-z0-9_-]{22}")
DEFAULT_ORIGINS = "https://siterkep.hu,https://www.siterkep.hu"


# The joiners inside emoji and in Persian or Hindi names, and the tags in the flags of England, Scotland and Wales.
# Every other format character (the ones that turn the reading direction, for one) is refused.
JOINERS = {"\u200c", "\u200d", *map(chr, range(0xE0020, 0xE0080))}


def _plain(text: str) -> bool:
    """No control (Cc) and no format (Cf) characters, except those that names and emoji are made with."""
    return all(c in JOINERS or unicodedata.category(c) not in ("Cc", "Cf") for c in text)


def _public_id(gid: str, member: str) -> str:
    """What the others in a group see of a member. The phone's own id is what lets it post, so nobody else is told it."""
    return hashlib.sha256(f"{gid}/{member}".encode()).hexdigest()[:22]


def _is_id(value: object) -> bool:
    return isinstance(value, str) and ID_RE.fullmatch(value) is not None


def _number(value: object) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise LiveError(400, "bad_request")
    try:
        value = float(value)
    except OverflowError:  # a whole number with hundreds of digits
        raise LiveError(400, "bad_request") from None
    if not math.isfinite(value):
        raise LiveError(400, "bad_request")
    return value


def _eta(value: object) -> int | None:
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, int) or not 0 <= value <= ETA_MAX:
        raise LiveError(400, "bad_request")
    return value


def _place(lat: object, lon: object) -> tuple[float, float]:
    lat, lon = _number(lat), _number(lon)
    if not (-90 <= lat <= 90 and -180 <= lon <= 180):
        raise LiveError(400, "bad_request")
    return lat, lon


def _split(value: object, mode: str) -> dict | None:
    """The group splits up: `mode` is the easier way, the harder one leads through these points."""
    if value is None:
        return None
    via = value.get("via") if isinstance(value, dict) else None
    if mode == "fastest" or not isinstance(via, list) or not 1 <= len(via) <= VIA_MAX:
        raise LiveError(400, "bad_request")
    if any(not isinstance(p, list) or len(p) != 2 for p in via):
        raise LiveError(400, "bad_request")
    return {"id": secrets.token_urlsafe(6), "via": [list(_place(*p)) for p in via]}


def _pick(value: object) -> tuple[str, str] | None:
    """Which way this person takes, and of which split."""
    if value is None:
        return None
    if not isinstance(value, dict) or not isinstance(value.get("split"), str) or value.get("way") not in WAYS:
        raise LiveError(400, "bad_request")
    return value["split"], value["way"]


def _label(value: object) -> str:
    if value is None:
        return ""
    if not isinstance(value, str):
        raise LiveError(400, "bad_label")
    value = value.strip()
    if len(value) > LABEL_MAX or not _plain(value):
        raise LiveError(400, "bad_label")
    return value


class Store:
    """All groups. Every public method takes the one lock, so handler threads can share it.
    The clock only measures how long ago something was, so it is one that never steps back."""

    def __init__(self, clock: Callable[[], float] = time.monotonic):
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
        self.groups[gid] = {"members": {}, "meet": None, "touched": now}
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
        if not _plain(name):
            raise LiveError(400, "bad_name")
        lat, lon, acc = body.get("lat"), body.get("lon"), body.get("acc")
        if (lat is None) != (lon is None):
            raise LiveError(400, "bad_request")
        if lat is not None:
            lat, lon = _place(lat, lon)
        if acc is not None:
            acc = _number(acc)
            if acc < 0:
                raise LiveError(400, "bad_request")
        eta = _eta(body.get("eta"))
        pick = _pick(body.get("pick"))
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
            self._drop_stale(group, now)
            known = members.get(member)
            if known is not None:
                wait = POST_INTERVAL - (now - known["req"])
                # the first position comes a moment after joining: the others should not wait for it
                first_position = known["lat"] is None and lat is not None
                if wait > 0 and not first_position:
                    raise LiveError(429, "too_fast", retry_after=math.ceil(wait))
            elif len(members) >= MAX_MEMBERS:
                raise LiveError(409, "group_full")
            split = group["meet"] and group["meet"]["split"]
            # a choice for a split that was replaced or ended meanwhile is none
            way = pick[1] if pick and split and pick[0] == split["id"] else None
            members[member] = {"name": name, "lat": lat, "lon": lon, "acc": acc, "eta": eta, "way": way,
                               "due": self._due(known, way, eta, now), "t": now, "req": now}
            group["touched"] = now
            return self._view(gid, group, member, now)

    @staticmethod
    def _due(known: dict | None, way: str | None, eta: int | None, now: float) -> tuple[float, bool] | None:
        """(when this person is expected, whether they are there). A phone that was just taken out of a pocket does not
        know yet: what it said before stays, as long as the way is the same."""
        if way is None:
            return None
        if eta is not None:
            return now + eta, eta == 0
        return known["due"] if known and known["way"] == way else None

    def _view(self, gid: str, group: dict, asker: str, now: float) -> dict:
        """The response body every post and meet change returns: the asker under its own id, the others under
        their public one. Caller holds the lock."""
        self._drop_stale_meet(group, now)
        meet = group["meet"]
        shown = lambda mid: mid if mid == asker else _public_id(gid, mid)
        return {
            "members": [
                {"id": shown(mid), "name": m["name"], "lat": m["lat"], "lon": m["lon"],
                 "acc": m["acc"], "age": int(now - m["t"]), "eta": m["eta"],
                 **({} if m["way"] is None else {"way": m["way"], "due": m["due"] and round(m["due"][0] - now),
                                                 "there": bool(m["due"] and m["due"][1])})}
                for mid, m in group["members"].items()
            ],
            "meet": None if meet is None else {
                "lat": meet["lat"], "lon": meet["lon"], "label": meet["label"], "mode": meet["mode"],
                "noLifts": meet["noLifts"], "by": shown(meet["by"]), "age": int(now - meet["set"]),
                **({"split": meet["split"]} if meet["split"] else {}),
            },
            "split": True,  # this server knows splits: an app shows them only then
            "now": int(time.time()),
        }

    def set_meet(self, gid: str, body: object) -> dict:
        if not _is_id(gid) or not isinstance(body, dict):
            raise LiveError(400, "bad_request")
        member = body.get("member")
        if not _is_id(member):
            raise LiveError(400, "bad_request")
        lat, lon = _place(body.get("lat"), body.get("lon"))
        label = _label(body.get("label"))
        mode = body.get("mode", "fastest")
        if mode not in MODES:
            raise LiveError(400, "bad_request")
        split = _split(body.get("split"), mode)
        no_lifts = body.get("noLifts", False)
        if not isinstance(no_lifts, bool):
            raise LiveError(400, "bad_request")
        with self.lock:
            now = self.clock()
            group = self._member_group(gid, member, now)
            known = group["members"][member]
            wait = POST_INTERVAL - (now - known["req"])
            if wait > 0:
                raise LiveError(429, "too_fast", retry_after=math.ceil(wait))
            group["meet"] = {"lat": lat, "lon": lon, "label": label, "mode": mode,
                             "noLifts": no_lifts, "by": member, "set": now, "split": split}
            self._forget_ways(group)
            known["req"] = now
            group["touched"] = now
            return self._view(gid, group, member, now)

    def clear_meet(self, gid: str, member: str) -> None:
        if not _is_id(gid) or not _is_id(member):
            raise LiveError(400, "bad_request")
        with self.lock:
            group = self._member_group(gid, member, self.clock())
            group["meet"] = None
            self._forget_ways(group)

    def _member_group(self, gid: str, member: str, now: float) -> dict:
        """The live group `member` belongs to, else 403. Caller holds the lock."""
        group = self.groups.get(gid)
        if group is None or now - group["touched"] > GROUP_TTL:
            raise LiveError(403, "not_member")
        self._drop_stale(group, now)
        if member not in group["members"]:
            raise LiveError(403, "not_member")
        return group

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
                self._drop_stale(group, now)
            for ip in list(self.creates):
                self.creates[ip] = [t for t in self.creates[ip] if now - t < 3600]
                if not self.creates[ip]:
                    del self.creates[ip]

    @staticmethod
    def _drop_stale_meet(group: dict, now: float) -> None:
        if group["meet"] is not None and now - group["meet"]["set"] > MEET_TTL:
            group["meet"] = None
            Store._forget_ways(group)

    @staticmethod
    def _forget_ways(group: dict) -> None:
        for m in group["members"].values():
            m["eta"] = m["way"] = m["due"] = None

    @staticmethod
    def _drop_stale(group: dict, now: float) -> None:
        """Who was not heard from for ten minutes goes. Somebody on the way to the place where a split group meets again
        has the phone in a pocket: the others keep seeing the way and the expected time, but the position goes all the same."""
        Store._drop_stale_meet(group, now)
        for mid, m in list(group["members"].items()):
            if now - m["t"] <= MEMBER_TTL:
                continue
            if m["way"] is None:
                del group["members"][mid]
            else:
                m["lat"] = m["lon"] = m["acc"] = m["eta"] = None


def _report(e: Exception, *where: str) -> None:
    """One line for the journal: the type of the error and the place in this code, without what was sent."""
    tb = e.__traceback__
    while tb is not None and tb.tb_next is not None:
        tb = tb.tb_next
    at = f"{os.path.basename(tb.tb_frame.f_code.co_filename)}:{tb.tb_lineno}" if tb is not None else ""
    print("error", type(e).__name__, at, *where, file=sys.stderr, flush=True)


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
        if payload and status != 204 and self.command != "HEAD":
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

    def _read_json(self) -> object:
        raw = self._read_body()
        try:
            return json.loads(raw)
        except ValueError:
            raise LiveError(400, "bad_json")

    def _dispatch(self, method: str) -> None:
        try:
            self._route(method)
        except LiveError as e:
            extra = {"Retry-After": str(e.retry_after)} if e.retry_after else None
            self._json(e.status, {"error": e.code}, extra)
        except OSError:  # the phone went away
            raise
        except Exception as e:
            # What went wrong and in which kind of request: never the path (it holds the group), a name or an address.
            kind = self.path.split("?")[0].strip("/").split("/")[0]
            _report(e, method, kind if kind in ("g", "forecast", "status", "health") else "?")
            self._json(500, {"error": "server_error"})

    def _route(self, method: str) -> None:
        parts = self.path.split("?")[0].strip("/").split("/")
        store: Store = self.server.store
        if parts == ["health"] and method == "GET":
            weather = self.server.forecasts.health()
            return self._send(200, HEALTH + (b" " + weather.encode() if weather else b""), "text/plain")
        if parts in (["forecast"], ["status"]) and method == "GET":
            query = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
            if any(len(v) != 1 for v in query.values()):
                raise LiveError(400, "bad_request")
            shared = self.server.forecasts if parts == ["forecast"] else self.server.statuses
            return self._json(200, shared.get({k: v[0] for k, v in query.items()}, self._client_ip()))
        if parts == ["g"] and method == "POST":
            self._read_body()
            return self._json(201, {"group": store.create(self._client_ip())})
        if len(parts) == 2 and parts[0] == "g" and method == "POST":
            return self._json(200, store.post(parts[1], self._read_json(), self._client_ip()))
        if len(parts) == 3 and parts[0] == "g" and parts[2] == "meet":
            if method == "PUT":
                return self._json(200, store.set_meet(parts[1], self._read_json()))
            if method == "DELETE":
                query = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
                if len(query.get("member", [])) != 1:
                    raise LiveError(400, "bad_request")
                store.clear_meet(parts[1], query["member"][0])
                return self._send(204)
        if len(parts) == 3 and parts[0] == "g" and method == "DELETE":
            store.leave(parts[1], parts[2])
            return self._send(204)
        raise LiveError(404, "not_found")

    # -- verbs --

    def do_GET(self) -> None:
        self._dispatch("GET")

    def do_HEAD(self) -> None:
        """The health address only: monitoring services ask with HEAD, the same answer without its text."""
        if self.path.split("?")[0] == "/health":
            self._dispatch("GET")
        else:
            self._send(405)

    def do_POST(self) -> None:
        self._dispatch("POST")

    def do_PUT(self) -> None:
        self._dispatch("PUT")

    def do_DELETE(self) -> None:
        self._dispatch("DELETE")

    def do_OPTIONS(self) -> None:
        self._send(204, extra={
            "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
            "Access-Control-Allow-Headers": "Content-Type",
            "Access-Control-Max-Age": "600",
        })


class LiveServer(ThreadingHTTPServer):
    daemon_threads = True
    request_queue_size = 128  # phones that connect in the same moment wait here; the default of 5 turned them away

    def handle_error(self, request, client_address) -> None:
        # Client disconnects and stray exceptions must not print tracebacks into the journal.
        pass


def make_server(port: int, origins, store: Store, host: str = "127.0.0.1",
                forecasts: Forecasts | None = None, statuses: Statuses | None = None) -> ThreadingHTTPServer:
    server = LiveServer((host, port), Handler)
    server.origins = frozenset(origins)
    server.store = store
    server.forecasts = forecasts or Forecasts()
    server.statuses = statuses or Statuses()
    return server


def sweep_once(kept) -> None:
    """Clean each store; one that fails must not stop the cleaning for good."""
    for k in kept:
        try:
            k.sweep()
        except Exception as e:
            _report(e, "sweep")


def _sweep_forever(*kept) -> None:
    while True:
        time.sleep(SWEEP_EVERY)
        sweep_once(kept)


def _warm_forever(forecasts: Forecasts) -> None:
    while True:
        ok = False
        try:
            ok = forecasts.warm()
        except Exception as e:
            _report(e, "warm")
        time.sleep(WARM_EVERY if ok else SWEEP_EVERY)


def main() -> None:
    port = int(os.environ.get("LIVE_PORT", "8787"))
    origins = [o.strip() for o in os.environ.get("LIVE_ORIGINS", DEFAULT_ORIGINS).split(",") if o.strip()]
    store, statuses = Store(), Statuses()
    forecasts = Forecasts(own=os.environ.get("WEATHER_URL", ""), free=os.environ.get("WEATHER_FREE", "") != "off")
    if forecasts.own:
        threading.Thread(target=_warm_forever, args=(forecasts,), daemon=True).start()
    threading.Thread(target=_sweep_forever, args=(store, forecasts, statuses), daemon=True).start()
    make_server(port, origins, store, forecasts=forecasts, statuses=statuses).serve_forever()


if __name__ == "__main__":
    main()
