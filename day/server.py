"""HTTP server for "add your day": sign-in, GPX upload, reports and the nightly export.

Standard library plus the day package. Run with `python3 -m day.server` behind a TLS proxy
(see docs/setup-day.md). Writes no access log and logs no IPs or account ids.
"""
from __future__ import annotations

import base64
import contextlib
import hmac
import json
import os
import re
import signal
import secrets
import sqlite3
import sys
import threading
import time
from urllib.parse import parse_qs, urlsplit
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from . import backups, passkey
from .builds import BuildError, Builds
from .webpush import Pusher, valid_endpoint
from .clean import CleanError, clean_day
from .daywatch import DayWatch
from .google import GoogleError, KeyCache, verify_id_token
from .gpx import GpxError, first_day, parse_gpx, plain_gpx
from .mapwatch import MapWatch
from .nightly import Nightly, fetch_descents, fetch_json, fetch_manifest, parse_at
from .pace import MAX_ROUTES, PaceWatch
from .passkey import PasskeyError
from .removed import compare
from .resorts import guess_resort, load_resorts
from .slopes import load_slopes
from .snow import SnowNight, has_season, make_weather, read_place, see
from .stops import KINDS
from .shortcut import language, said_added, said_not
from .version import version
from .store import FRESH_SIGN_IN_S, DayStore, StoreError

MAX_UPLOAD = 5 * 1024 * 1024
MAX_JSON = 64 * 1024
MAX_PARSES = 2  # GPX parses at once; each can hold tens of MB
SWEEP_EVERY = 3600
TICK_EVERY = 300
DEFAULT_TILES = "https://tiles.siterkep.hu"
AUTH_HITS = 60  # sign-in requests per IP per window
AUTH_WINDOW = 600
HEALTH = " ".join(["ok", version()]).strip().encode()  # "ok 1a2b3c4": which commit runs here
API_HITS = 600  # signed-in requests per account per window; owners and editors have none
SNOW_HITS = 300  # cards opened per IP per window: many phones can be behind one address of their network
OOPS_HITS = 10    # reported app errors per IP per window, and for everybody per day
OOPS_TOTAL = 300
# Until this day the hidden list is also given by name, for apps that have not updated since the hashes came.
HIDDEN_NAMES_UNTIL = "2027-02-01"
DEFAULT_ORIGINS = "https://siterkep.hu,https://www.siterkep.hu"
ID_RE = re.compile(r"[A-Za-z0-9_-]{1,64}")
B64U_RE = re.compile(r"[A-Za-z0-9_-]*")
MAP_VERSION_RE = re.compile(r"^\d{8}-\d{4}-[0-9a-f]{4,40}$", re.ASCII)  # tools/build_tiles.py make_version


class ApiError(Exception):
    def __init__(self, status: int, code: str, retry_after: int | None = None):
        super().__init__(f"{status} {code}")
        self.status = status
        self.code = code
        self.retry_after = retry_after


class RateLimiter:
    """In-memory sliding window per key, for the unauthenticated endpoints."""

    def __init__(self, hits: int, window: int, clock=time.time):
        self.hits, self.window, self.clock = hits, window, clock
        self.lock = threading.Lock()
        self.seen: dict[str, list[float]] = {}

    def check(self, key: str) -> None:
        with self.lock:
            now = self.clock()
            recent = [t for t in self.seen.get(key, []) if now - t < self.window]
            if len(recent) >= self.hits:
                self.seen[key] = recent
                raise ApiError(429, "too_many_requests", int(self.window - (now - recent[0])) + 1)
            recent.append(now)
            self.seen[key] = recent

    def sweep(self) -> None:
        with self.lock:
            now = self.clock()
            for key in list(self.seen):
                self.seen[key] = [t for t in self.seen[key] if now - t < self.window]
                if not self.seen[key]:
                    del self.seen[key]


def _b64u_encode(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode("ascii")


def _b64u_decode(value: object, max_len: int) -> bytes:
    if not isinstance(value, str) or len(value) > max_len or not B64U_RE.fullmatch(value):
        raise ApiError(400, "bad_request")
    try:
        return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))
    except ValueError:
        raise ApiError(400, "bad_request") from None


def _until_midnight(now: float) -> int:
    return 86400 - int(now) % 86400


class Handler(BaseHTTPRequestHandler):
    server_version = "skimap-day"
    sys_version = ""
    timeout = 15  # a stalled client must not hold a thread forever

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
              extra: dict[str, str] | None = None, cache: str = "no-store") -> None:
        self.send_response(status)
        self.send_header("Cache-Control", cache)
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

    def _json(self, status: int, obj: object, extra: dict[str, str] | None = None,
              cache: str = "no-store") -> None:
        self._send(status, json.dumps(obj, separators=(",", ":")).encode(), extra=extra, cache=cache)

    def _stream(self, chunks) -> None:
        """200 JSON with no Content-Length, closed at the end; the body is never held whole."""
        self.send_response(200)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Type", "application/json")
        self.send_header("Connection", "close")
        self.end_headers()
        self.close_connection = True
        try:
            for chunk in chunks:
                self.wfile.write(chunk)
        except Exception as e:  # headers are out already: the client sees a short body and skips tonight
            print("day export", type(e).__name__, file=sys.stderr, flush=True)

    def _read_body(self, limit: int, need_length: bool = False) -> bytes:
        if self.headers.get("Transfer-Encoding"):
            raise ApiError(411, "length_required")
        raw = self.headers.get("Content-Length")
        if raw is None:
            if need_length:
                raise ApiError(413, "too_large")
            return b""
        try:
            length = int(raw)
        except ValueError:
            raise ApiError(400, "bad_request") from None
        if length < 0:
            raise ApiError(400, "bad_request")
        if length > limit:
            raise ApiError(413, "too_large")
        data = self.rfile.read(length)
        if len(data) != length:
            raise ApiError(400, "bad_request")
        return data

    def _read_json(self) -> dict:
        try:
            body = json.loads(self._read_body(MAX_JSON))
        except (ValueError, RecursionError):
            raise ApiError(400, "bad_json") from None
        if not isinstance(body, dict):
            raise ApiError(400, "bad_request")
        return body

    def _token(self) -> str | None:
        auth = self.headers.get("Authorization") or ""
        if auth[:7].lower() == "bearer " and auth[7:].strip():
            return auth[7:].strip()
        return None

    def _account(self) -> str:
        account = self.server.store.account_for_token(self._token())
        if account is None:
            raise ApiError(401, "sign_in")
        if self.server.store.role_of(account) is None:
            self.server.api_limiter.check(account)
        return account

    def _fresh_account(self) -> str:
        """The signed-in account, if its session is from the last FRESH_SIGN_IN_S (linking needs that)."""
        account = self._account()
        age = self.server.store.session_age(self._token())
        if age is None or age > FRESH_SIGN_IN_S:
            raise ApiError(403, "fresh_sign_in")
        return account

    def _endpoint(self) -> str:
        endpoint = self._read_json().get("endpoint")
        if not valid_endpoint(endpoint):
            raise ApiError(400, "bad_endpoint")
        return endpoint

    def _owner(self) -> str:
        account = self._account()
        if not self.server.store.is_owner(account):
            raise ApiError(403, "forbidden")
        return account

    def _staff(self) -> tuple[str, str]:
        """The signed-in owner or editor: (account, role)."""
        account = self._account()
        role = self.server.store.role_of(account)
        if role is None:
            raise ApiError(403, "forbidden")
        return account, role

    def _dispatch(self, method: str) -> None:
        try:
            self._route(method)
        except ApiError as e:
            self._error(e.status, e.code, e.retry_after)
        except StoreError as e:
            self._error(e.status, e.code, _until_midnight(time.time()) if e.status == 429 else None)
        except Exception as e:  # never a hang or a traceback for the client
            # the owner needs to see why: type, method and path only (no query, IP, token or account)
            print(type(e).__name__, method, self.path.split("?")[0][:120], file=sys.stderr, flush=True)
            self._error(500, "server_error")

    def _error(self, status: int, code: str, retry_after: int | None = None) -> None:
        extra = {"Retry-After": str(retry_after)} if retry_after else None
        self._json(status, {"error": code}, extra)

    # -- routing --

    def _route(self, method: str) -> None:
        parts = self.path.split("?")[0].strip("/").split("/")
        if not parts or parts[0] != "day":
            raise ApiError(404, "not_found")
        parts = parts[1:]
        server = self.server
        store: DayStore = server.store
        n = len(parts)
        if parts == ["health"] and method == "GET":
            if not store.ping():
                raise ApiError(503, "database")
            return self._send(200, HEALTH, "text/plain")
        if parts == ["hidden"] and method == "GET":
            if parse_qs(urlsplit(self.path).query).get("v") == ["2"]:
                found = {"keys": store.hidden_keys()}
            else:
                today = time.strftime("%Y-%m-%d", time.gmtime(server.clock()))
                found = {"files": store.hidden_files() if today < HIDDEN_NAMES_UNTIL else []}
            return self._json(200, {**found, "segments": store.hidden_segments()}, cache="public, max-age=60")
        if n == 3 and parts[0] == "passkey" and method == "POST":
            return self._passkey(parts[1], parts[2])
        if n == 4 and parts[:2] == ["link", "passkey"] and method == "POST":
            return self._passkey(parts[2], parts[3], link=self._fresh_account())
        if parts == ["link", "google"] and method == "POST":
            return self._google(link=self._fresh_account())
        if parts == ["google"] and method == "POST":
            return self._google()
        if parts == ["logout"] and method == "POST":
            self._account()
            store.end_session(self._token())
            return self._send(204)
        if parts == ["logout", "others"] and method == "POST":
            store.end_sessions(self._account(), keep=self._token())
            return self._send(204)
        if parts == ["passkeys"] and method == "GET":
            return self._json(200, {"passkeys": store.passkeys(self._account())})
        if n == 2 and parts[0] == "passkeys" and method == "DELETE":
            store.remove_passkey(self._fresh_account(), parts[1], keep=self._token())
            return self._send(204)
        if parts == ["me"] and method == "GET":
            account = self._account()
            role = store.role_of(account)
            return self._json(200, {"id": account, "owner": role == "owner", "editor": role == "editor",
                                    "name": store.person_name(account), **store.sign_in_methods(account)})
        if parts == ["me"] and method == "POST":
            account = self._account()
            body = self._read_json()
            if "name" not in body:
                raise ApiError(400, "bad_request")
            return self._json(200, {"name": store.set_person_name(account, body["name"])})
        if parts == ["limits"] and method == "GET":
            return self._json(200, store.limits_of(self._account(), self._client_ip()))
        if parts == ["oops"] and method == "POST":
            return self._oops()
        if parts == ["account"] and method == "DELETE":
            store.delete_account(self._account())
            return self._send(204)
        if parts == ["add-key"] and method == "GET":
            return self._json(200, {"key": store.add_key_of(self._account())})
        if parts == ["add-key"] and method == "POST":
            return self._json(201, {"secret": store.new_add_key(self._account())})
        if parts == ["add-key"] and method == "DELETE":
            store.drop_add_key(self._account())
            return self._send(204)
        if parts == ["shortcut"] and method == "POST":
            return self._shortcut()
        if parts == ["uploads"] and method == "POST":
            return self._upload()
        if parts == ["uploads"] and method == "GET":
            return self._json(200, {"uploads": store.uploads_of(self._account())})
        if n == 2 and parts[0] == "uploads" and method == "GET":
            account = self._account()
            if not ID_RE.fullmatch(parts[1]):
                raise ApiError(404, "not_found")
            return self._json(200, store.upload_track(parts[1], account))
        if n == 3 and parts[0] == "uploads" and parts[2] == "stops" and method in ("GET", "POST"):
            account = self._account()
            if not ID_RE.fullmatch(parts[1]):
                raise ApiError(404, "not_found")
            if method == "POST":
                body = self._read_json()
                at, kind = body.get("at"), body.get("kind", "")  # null: back to the estimate
                if type(at) is not int or not (kind is None or isinstance(kind, str) and kind in KINDS):
                    raise ApiError(400, "bad_request")
            stops = store.kept_stops(parts[1], account)
            if stops is None:  # the first time: the whole recording is read, like an upload
                if not server.parse_slots.acquire(timeout=10):
                    raise ApiError(503, "busy", 5)
                try:
                    store.find_stops(parts[1])
                finally:
                    server.parse_slots.release()
                stops = store.kept_stops(parts[1], account)
            if method == "POST":
                stops = store.correct_stop(parts[1], account, at, kind)
            return self._json(200, {"stops": stops})
        if n == 3 and parts[0] == "uploads" and parts[2] == "hide" and method == "POST":
            account = self._account()
            if not ID_RE.fullmatch(parts[1]):
                raise ApiError(404, "not_found")
            hidden = self._read_json().get("hidden")
            if not isinstance(hidden, bool):
                raise ApiError(400, "bad_request")
            store.set_user_hidden(parts[1], account, hidden)
            return self._json(200, {"ok": True})
        if n == 3 and parts[0] == "uploads" and parts[2] == "mine" and method == "POST":
            account = self._account()
            if not ID_RE.fullmatch(parts[1]):
                raise ApiError(404, "not_found")
            mine = self._read_json().get("mine")
            if not isinstance(mine, bool):
                raise ApiError(400, "bad_request")
            store.set_mine(parts[1], account, mine)
            return self._json(200, {"ok": True})
        if parts == ["speed"] and method == "GET":
            return self._json(200, store.speed_of(self._account()))
        if parts == ["speed"] and method == "POST":
            account = self._account()
            on = self._read_json().get("on")
            if not isinstance(on, bool):
                raise ApiError(400, "bad_request")
            store.set_speed_on(account, on)
            return self._json(200, store.speed_of(account))
        if n == 2 and parts[0] == "uploads" and method == "DELETE":
            account = self._account()
            if not ID_RE.fullmatch(parts[1]):
                raise ApiError(404, "not_found")
            store.delete_upload(parts[1], account)
            return self._send(204)
        if parts == ["reports"] and method == "POST":
            account = self._account()
            body = self._read_json()
            if store.report(account, body.get("kind"), body.get("target"), body.get("reason"), self._client_ip()):
                return self._send(204)
            return self._json(202, {"queued": True})
        if parts == ["names"] and method == "POST":
            store.suggest_name(self._account(), self._read_json(), self._client_ip())
            server.notify_new("name")
            return self._send(204)
        if parts == ["snow"] and method in ("GET", "POST"):
            return self._snow(method)
        if parts == ["snow", "ahead"] and method == "GET":
            return self._snow_ahead()
        if parts == ["admin", "snow"] and method == "GET":
            self._owner()
            return self._json(200, store.snow_view())
        if parts == ["admin", "names"] and method == "POST":
            return self._decide_name(self._owner(), self._read_json())
        if parts == ["admin", "build"] and method in ("GET", "POST"):
            account = self._owner()
            try:
                if method == "GET":
                    return self._json(200, server.builds.latest())
                server.builds.start()
            except BuildError as e:
                raise ApiError(e.status, e.code) from None
            store.log_note(account, "rebuild", "build", "")
            return self._json(202, {})
        if parts == ["admin", "backup"] and method == "GET":
            self._owner()
            return self._json(200, {"set_up": bool(server.backup_token), "copies": backups.copies(store)})
        if parts == ["admin", "uploads"] and method == "GET":
            self._owner()
            return self._json(200, store.upload_room())
        if parts == ["push", "key"] and method == "GET":
            self._account()
            if server.pusher is None:
                raise ApiError(503, "no_push")
            return self._json(200, {"key": server.pusher.public_key()})
        if parts == ["push", "why"] and method == "POST":
            # no sign-in: the service worker has no session, and only this browser and we know the endpoint
            server.auth_limiter.check(self._client_ip())
            return self._json(200, {"kinds": store.take_push(self._endpoint())})
        if parts == ["push", "day"] and method in ("POST", "DELETE"):
            server.push_limiter.check(self._client_ip())
            account = self._account()
            endpoint = self._endpoint()
            if method == "POST":
                store.add_day_push(account, endpoint)
            else:
                store.remove_day_push(account, endpoint)
            return self._send(204)
        if parts == ["push", "uses"] and method == "POST":
            server.push_limiter.check(self._client_ip())
            account = self._account()
            return self._json(200, {"uses": store.push_uses(account, self._endpoint())})
        if parts == ["push"] and method in ("POST", "DELETE"):
            account = self._owner()
            endpoint = self._endpoint()
            if method == "POST":
                store.add_push(account, endpoint)
            else:
                store.remove_push(account, endpoint)
            return self._send(204)
        if parts == ["admin"] and method == "GET":
            self._owner()
            return self._json(200, store.admin_view())
        if parts == ["admin", "priority"] and method in ("GET", "POST"):
            account = self._owner()
            if method == "GET":
                return self._json(200, {"areas": store.priority()})
            store.set_priority(self._read_json().get("areas"))
            store.log_note(account, "priority", "build", "", after=store.priority())
            return self._send(204)
        if parts == ["admin", "track"] and method == "POST":
            account, _ = self._staff()
            body = self._read_json()
            store.admin_track(body.get("target"), body.get("action"), by=account)
            return self._send(204)
        if n == 2 and parts[0] == "admin" and method == "POST":
            account, _ = self._staff()
            if not ID_RE.fullmatch(parts[1]):
                raise ApiError(404, "not_found")
            store.admin_action(parts[1], self._read_json().get("action"), by=account)
            return self._send(204)
        if parts == ["studio", "reports"] and method == "GET":
            self._staff()
            return self._json(200, {"reported": store.staff_reports()})
        if parts == ["studio", "resorts"] and method == "GET":
            _, role = self._staff()
            return self._json(200, {"resorts": store.studio_resorts(), "role": role})
        if parts == ["studio", "resort"] and method == "GET":
            self._staff()
            query = parse_qs(urlsplit(self.path).query)
            if query.get("unknown") == ["1"]:
                return self._json(200, store.studio_resort(None))
            name = query.get("name", [None])[0]
            if not name:
                raise ApiError(400, "bad_request")
            return self._json(200, store.studio_resort(name))
        if parts == ["studio", "track"] and method == "GET":
            self._staff()
            track_id = parse_qs(urlsplit(self.path).query).get("id", [None])[0]
            if not track_id:
                raise ApiError(400, "bad_request")
            row = store.track_row(track_id)
            if row["source"] == "archive":
                if not server.parse_slots.acquire(blocking=False):
                    raise ApiError(503, "busy", 5)  # an archive file is parsed in memory like an upload
                try:
                    got = store.track_points(track_id)
                finally:
                    server.parse_slots.release()
            else:
                got = store.track_points(track_id)
            return self._json(200, {"row": row, **got})
        if parts == ["studio", "removed"] and method == "GET":
            self._staff()
            track_id = parse_qs(urlsplit(self.path).query).get("id", [None])[0]
            if not track_id:
                raise ApiError(400, "bad_request")
            with self._parse_slot():
                got = store.removed_parts(track_id)
            return self._json(200, got)
        if parts == ["studio", "track"] and method == "POST":
            account, _ = self._staff()
            body = self._read_json()
            if not isinstance(body.get("id"), str) or not isinstance(body.get("action"), str):
                raise ApiError(400, "bad_request")
            with self._parse_slot() if body["action"] == "put_back" else contextlib.nullcontext():
                row = store.track_action(account, body["id"], body["action"], body)
            return self._json(200, row)
        if parts == ["studio", "tracks"] and method == "POST":
            account, _ = self._staff()
            body = self._read_json()
            if not isinstance(body.get("ids"), list) or not isinstance(body.get("action"), str):
                raise ApiError(400, "bad_request")
            return self._json(200, store.track_actions(account, body["ids"], body["action"], body.get("body")))
        if parts == ["studio", "decisions"] and method == "GET":
            self._staff()
            return self._json(200, {"decisions": store.decisions_list()})
        if parts == ["studio", "decision"] and method == "POST":
            account, _ = self._staff()
            return self._json(200, store.decide(account, self._read_json()))
        if parts == ["studio", "bin"] and method == "GET":
            self._staff()
            return self._json(200, {"tracks": store.bin_list()})
        if parts == ["studio", "bin", "empty"] and method == "POST":
            account = self._owner()
            return self._json(200, {"removed": store.empty_bin(account)})
        if parts == ["studio", "log"] and method == "GET":
            self._owner()
            query = parse_qs(urlsplit(self.path).query)
            before = query.get("before", [None])[0]
            if before is not None and not before.isdigit():
                raise ApiError(400, "bad_before")
            return self._json(200, store.log_entries(before=None if before is None else int(before)))
        if parts == ["studio", "undo"] and method == "POST":
            account, _ = self._staff()
            entry = self._read_json().get("id")
            if type(entry) is not int:
                raise ApiError(400, "bad_id")
            store.undo(account, entry)
            return self._send(204)
        if parts == ["studio", "undo-map"] and method == "POST":
            account, _ = self._staff()
            version = self._read_json().get("from")
            if not isinstance(version, str) or not MAP_VERSION_RE.fullmatch(version):
                raise ApiError(400, "bad_request")
            try:
                server.builds.undo(version)
            except BuildError as e:
                raise ApiError(e.status, e.code) from None
            store.log_note(account, "undo_map", "build", version)
            return self._json(202, {})
        if parts == ["backup"] and method == "POST":  # the homeserver, after a good copy
            if not server.backup_token:
                raise ApiError(503, "no_token")
            if not hmac.compare_digest((self._token() or "").encode(), server.backup_token):
                raise ApiError(401, "sign_in")
            try:
                backups.save_report(store, self._read_json(), server.clock())
            except backups.BadReport:
                raise ApiError(400, "bad_copies") from None
            return self._send(204)
        if parts == ["export"] and method == "GET":
            token = (self._token() or "").encode()
            if not hmac.compare_digest(token, server.export_token):
                raise ApiError(401, "sign_in")
            return self._stream(store.export_stream())
        raise ApiError(404, "not_found")

    def _query(self) -> dict[str, str]:
        return {k: v[0] for k, v in parse_qs(urlsplit(self.path).query).items()}

    def _snow_ahead(self) -> None:
        """A phone's map rests on a ski area around there: its weather is loaded before a slope is tapped. Nothing is kept
        of who asked."""
        server, query = self.server, self._query()
        server.ahead_limiter.check(self._client_ip())
        try:
            place = read_place(float(query["lat"]), float(query["lon"]), "ahead", None, None)
        except (KeyError, ValueError):
            raise ApiError(400, "bad_place") from None
        if server.snow_weather and has_season(server.clock(), place["lat"]):
            server.snow_weather.ahead(place["lat"], place["lon"])
        self._send(204)

    def _snow(self, method: str) -> None:
        """What the snow is like on a slope (day/snow.py); a POST first keeps what a skier there says about it. With
        `hours=1` a GET answers for every hour of the sun view instead of now."""
        server, store, ip = self.server, self.server.store, self._client_ip()
        server.snow_limiter.check(ip)
        now, answer, hours = server.clock(), None, False
        if method == "POST":
            place, answer = store.check_snow(self._read_json(), ip)
        else:
            query = self._query()
            try:
                numbers = {k: float(query[k]) if k in query else None for k in ("lat", "lon", "aspect", "slope")}
            except ValueError:
                raise ApiError(400, "bad_place") from None
            place = read_place(numbers["lat"], numbers["lon"], query.get("run"), numbers["aspect"], numbers["slope"])
            hours = query.get("hours") == "1"
        if not has_season(now, place["lat"]):
            raise ApiError(503, "off_season")
        weather = server.snow_weather.at(place["lat"], place["lon"]) if server.snow_weather else None
        if weather and hours:
            return self._json(200, store.snow_hours(place, weather, now))
        x = see(weather, now, place) if weather else None
        seen = x if not answer else see(weather, answer["at"], place) if weather else None
        if x is None or seen is None:
            raise ApiError(503, "no_weather", 60)
        if answer:
            store.add_snow(place, answer, weather.elev, seen, ip)
        self._json(200, store.snow_card(place, weather.elev, x))

    def _decide_name(self, account: str, body: dict) -> None:
        """approve (with the owner's wording, if given) or reject a suggested name, or take an approved one back."""
        store, action = self.server.store, body.get("action")
        if action == "approve":
            store.approve_name(account, body.get("id"), body.get("name"))
        elif action == "reject":
            store.reject_name(account, body.get("id"))
        elif action == "take_back":
            store.take_back_name(account, body.get("area"))
        else:
            raise ApiError(400, "bad_action")
        self._send(204)

    # -- sign-in --

    def _session(self, account: str) -> None:
        self._json(200, {"token": self.server.store.new_session(account)})

    def _take(self, kind: str, body: dict) -> bytes:
        challenge = _b64u_decode(body.get("challengeId"), 43)
        if len(challenge) != 32 or not self.server.store.take_challenge(kind, challenge):
            raise ApiError(400, "bad_challenge")
        return challenge

    def _linked(self, link: str, other: str | None, added: str | None = None) -> None:
        """Answer a link route: attach/merge, then a new session of the account that survives.
        `added` names a login this request attached to `link` ("passkey" | "google"); it is logged."""
        store = self.server.store
        keep, merged = link, False
        if other is not None and other != link:
            keep, gone = store.survivor(link, other)
            store.merge_accounts(keep, gone)
            merged = True
        if added:
            store.log_note(keep, "link", added, "", role=store.role_of(keep) or "visitor")
        self._json(200, {"token": store.new_session(keep), "merged": merged})

    def _passkey(self, flow: str, step: str, link: str | None = None) -> None:
        server, store = self.server, self.server.store
        if flow not in ("register", "login") or step not in ("start", "finish"):
            raise ApiError(404, "not_found")
        ip = self._client_ip()
        server.auth_limiter.check(ip)
        if step == "start":
            self._read_body(MAX_JSON)
            challenge = store.new_challenge(flow)
            if flow == "register":
                options = passkey.registration_options(challenge, secrets.token_bytes(16))
            else:
                options = passkey.login_options(challenge)
            return self._json(200, {"options": options, "challengeId": _b64u_encode(challenge)})
        body = self._read_json()
        cd = _b64u_decode(body.get("clientDataJSON"), 8192)
        if flow == "register":
            att = _b64u_decode(body.get("attestationObject"), 24000)
            challenge = self._take("register", body)
            try:
                cred_id, cose, count = passkey.verify_registration(cd, att, challenge, server.origins)
            except PasskeyError as e:
                raise ApiError(400, e.code) from None
            if store.credential(cred_id) is not None:
                raise ApiError(409, "credential_exists")
            if link is not None:
                try:
                    store.add_credential(link, cred_id, cose, count)
                except sqlite3.IntegrityError:
                    raise ApiError(409, "credential_exists") from None
                return self._linked(link, None, "passkey")
            account = store.create_account(ip)
            try:
                store.add_credential(account, cred_id, cose, count)
            except sqlite3.IntegrityError:
                store.delete_account(account)
                raise ApiError(409, "credential_exists") from None
            return self._session(account)
        cred_id = _b64u_decode(body.get("id"), 1400)
        auth_data = _b64u_decode(body.get("authenticatorData"), 24000)
        signature = _b64u_decode(body.get("signature"), 2000)
        challenge = self._take("login", body)
        known = store.credential(cred_id)
        if known is None:
            raise ApiError(401, "unknown_credential")
        account, cose, stored = known
        try:
            count = passkey.verify_login(cd, auth_data, signature, cose, stored, challenge, server.origins,
                                         need_verified=store.role_of(account) is not None)
        except PasskeyError as e:
            raise ApiError(401, e.code) from None
        store.update_sign_count(cred_id, count)
        if link is not None:
            return self._linked(link, account)
        self._session(account)

    def _google(self, link: str | None = None) -> None:
        server = self.server
        if not server.google_client_id:
            raise ApiError(404, "not_found")
        ip = self._client_ip()
        server.auth_limiter.check(ip)
        credential = self._read_json().get("credential")
        try:
            sub = verify_id_token(credential, server.google_client_id, server.google_keys, time.time())
        except GoogleError as e:
            raise ApiError(503 if e.code == "keys_unavailable" else 401, e.code) from None
        if link is not None:
            other = server.store.account_by_google(sub)
            if other is None:
                server.store.set_google(link, sub)
            return self._linked(link, other, "google" if other is None else None)
        self._session(server.store.account_for_google(sub, ip))

    # -- upload --

    @contextlib.contextmanager
    def _parse_slot(self):
        """At most MAX_PARSES recordings are in memory; one more is told to come back."""
        if not self.server.parse_slots.acquire(blocking=False):
            raise ApiError(503, "busy", 5)
        try:
            yield
        finally:
            self.server.parse_slots.release()

    def _upload(self) -> None:
        server, store = self.server, self.server.store
        account, ip = self._account(), self._client_ip()
        store.check_upload_allowed(account, ip)  # 429 before anything is read
        asked = parse_qs(self.path.partition("?")[2], keep_blank_values=True).get("date")
        date = store.ski_date(asked[0]) if asked else None  # what the person says, against the file's own times
        out, _ = self._add_day(account, ip, lambda: store.count_upload_attempt(account, ip), date)
        self._json(201, out)

    def _add_day(self, account: str, ip: str, count_attempt, date: str | None = None):
        """Read the body as a recording, clean it and store it. -> (what the store kept, the cleaned day)"""
        server, store = self.server, self.server.store
        if not server.parse_slots.acquire(blocking=False):
            raise ApiError(503, "busy", 5)  # at most MAX_PARSES bodies are in memory
        try:
            data = self._read_body(MAX_UPLOAD, need_length=True)
            if not data:
                raise ApiError(400, "not_gpx")
            count_attempt()  # failed attempts count too
            try:
                segments = parse_gpx(data)
                result, _ = compare(segments, store.resorts, server.on_slope)
            except GpxError as e:
                raise ApiError(413 if e.code == "too_large" else 400, e.code) from None
            except CleanError as e:
                raise ApiError(422, e.code) from None
            # Only what was read is kept: a name, a note or a pulse in the file is not.
            out = store.add_upload(account, ip, plain_gpx(segments), result, counted=True, date=date or first_day(segments))
            server.notify_new("upload")  # returns at once; the push goes out in the background
            return out, result
        finally:
            server.parse_slots.release()

    def _shortcut(self) -> None:
        """A recording from the iPhone shortcut (Share menu). Its key adds a day and does nothing else: it is no session,
        and no other address takes it. The answer is a sentence that the shortcut shows as it is, always with 200:
        whether Shortcuts shows the text of an answer with an error status is not documented."""
        lang = language(self.headers.get("Accept-Language"))
        try:
            text = self._from_shortcut(lang)
        except (ApiError, StoreError) as e:
            text = said_not(e.code, lang)
        except Exception as e:  # as in _dispatch: the type only
            print(type(e).__name__, "POST /day/shortcut", file=sys.stderr, flush=True)
            text = said_not("server_error", lang)
        self._send(200, text.encode(), "text/plain; charset=utf-8")

    def _from_shortcut(self, lang: str) -> str:
        store, ip = self.server.store, self._client_ip()
        known = store.account_for_add_key(self._token())
        if known is None:
            self.server.key_limiter.check(ip)  # only wrong keys count, so guessing stops and a real key goes on working
            raise ApiError(401, "bad_key")
        account, key = known
        store.check_add_key_allowed(account, ip)
        out, result = self._add_day(account, ip, lambda: store.count_upload_attempt(account, ip))
        store.add_key_used(key)
        points = [p for part in result["parts"] for p in part["points"]]
        return said_added(out["parts"], guess_resort(points, store.resorts), out["date"], lang)

    # -- verbs --

    def do_GET(self) -> None:
        self._dispatch("GET")

    def do_HEAD(self) -> None:
        """The health address only: monitoring services ask with HEAD, the same answer without its text."""
        if self.path.split("?")[0] == "/day/health":
            self._dispatch("GET")
        else:
            self._send(405)

    def _oops(self) -> None:
        """A mistake in the app, as frontend/src/oops.ts tells it: one line in the journal, with nothing about who."""
        self.server.oops_limiter.check(self._client_ip())
        self.server.oops_total.check("")
        body = self._read_json()
        said = [re.sub(r"[^\w.:+ -]", "", str(body.get(k) or ""), flags=re.ASCII)[:120] for k in ("version", "kind", "at")]
        print("app error:", " | ".join(said), file=sys.stderr, flush=True)
        self._send(204)

    def do_POST(self) -> None:
        self._dispatch("POST")

    def do_DELETE(self) -> None:
        self._dispatch("DELETE")

    def do_OPTIONS(self) -> None:
        origin = self.headers.get("Origin")
        extra = {}
        if origin and origin in self.server.origins:
            extra = {
                "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
                "Access-Control-Allow-Headers": "Content-Type, Authorization",
                "Access-Control-Max-Age": "600",
            }
        self._send(204, extra=extra)


PUSH_EVERY = 600  # seconds: at most one push to the owners per this long


class DayServer(ThreadingHTTPServer):
    daemon_threads = True
    request_queue_size = 128  # phones that connect in the same moment wait here; the default of 5 turned them away
    pusher = None
    clock = staticmethod(time.time)
    on_slope = None  # day/slopes.py: is a point at a lift or on a slope? None: both ends of every day are cut

    def notify_new(self, kind: str) -> None:
        """Tell the owners about an upload or a suggested name: at most one push of a kind per PUSH_EVERY, never
        blocks, never raises."""
        try:
            if self.pusher is None:
                return
            with self.push_lock:
                now = self.clock()
                last = self.last_push.get(kind)
                if last is not None and now - last < PUSH_EVERY:
                    return
                self.last_push[kind] = now
            self.notify_owners(kind)
        except Exception as e:
            print("push", type(e).__name__, file=sys.stderr, flush=True)

    def notify_owners(self, kind: str) -> None:
        """Note what it is about for every owner device, then push in the background. Never blocks, never raises."""
        try:
            if self.pusher is None:
                return
            self.push_devices(self.store.queue_push(kind))
        except Exception as e:
            print("push", type(e).__name__, file=sys.stderr, flush=True)

    def push_devices(self, endpoints) -> None:
        """Push to these devices in the background (what it is about is noted already)."""
        threading.Thread(target=self._push_all, args=(endpoints,), daemon=True).start()

    def _push_all(self, endpoints) -> None:
        try:
            for endpoint in endpoints:
                try:
                    if self.pusher.send(endpoint) in (404, 410):
                        self.store.drop_push(endpoint)
                except Exception as e:  # log the type only: the endpoint identifies a device
                    print("push", type(e).__name__, file=sys.stderr, flush=True)
        except Exception as e:
            print("push", type(e).__name__, file=sys.stderr, flush=True)

    def handle_error(self, request, client_address) -> None:
        pass  # client disconnects must not print tracebacks (or addresses) into the journal


def make_server(port: int, origins, store: DayStore, google_client_id, google_keys,
                export_token: str, host: str = "127.0.0.1",
                builds=None, pusher=None, clock=time.time,
                backup_token: str = "", on_slope=None, snow_weather=None) -> ThreadingHTTPServer:
    server = DayServer((host, port), Handler)
    server.origins = frozenset(origins)
    server.store = store
    server.google_client_id = google_client_id or None
    server.google_keys = google_keys
    server.export_token = export_token.encode("utf-8")
    server.backup_token = backup_token.encode("utf-8")  # empty: nobody can report backups
    server.builds = builds if builds is not None else Builds("")
    server.pusher = pusher
    server.on_slope = store.on_slope = on_slope
    server.clock = clock
    server.snow_weather = snow_weather  # None: no snow predictions
    server.snow_limiter = RateLimiter(SNOW_HITS, AUTH_WINDOW)
    server.ahead_limiter = RateLimiter(SNOW_HITS, AUTH_WINDOW)  # its own: it must not use up the cards
    server.push_lock = threading.Lock()
    server.last_push = {}  # kind: when
    server.auth_limiter = RateLimiter(AUTH_HITS, AUTH_WINDOW)
    server.api_limiter = RateLimiter(API_HITS, AUTH_WINDOW)
    server.key_limiter = RateLimiter(AUTH_HITS, AUTH_WINDOW)
    server.push_limiter = RateLimiter(AUTH_HITS, AUTH_WINDOW)  # its own: it must not use up sign-ins
    server.oops_limiter = RateLimiter(OOPS_HITS, AUTH_WINDOW)
    server.oops_total = RateLimiter(OOPS_TOTAL, 86400)
    server.parse_slots = threading.Semaphore(MAX_PARSES)
    return server


def _sweep_forever(server) -> None:
    while True:
        time.sleep(SWEEP_EVERY)
        try:
            server.store.sweep()
            server.auth_limiter.sweep()
            server.push_limiter.sweep()
            server.key_limiter.sweep()
            server.api_limiter.sweep()
            server.oops_limiter.sweep()
            server.snow_limiter.sweep()
            server.ahead_limiter.sweep()
            server.oops_total.sweep()
        except Exception as e:
            print("sweep", type(e).__name__, file=sys.stderr, flush=True)


def every(n: int, job):
    """A timer job that runs `job` on the first tick and then on every n-th."""
    ticks = 0

    def tick() -> None:
        nonlocal ticks
        due = ticks % n == 0
        ticks += 1
        if due:
            job()

    return tick


def run_ticks(jobs) -> None:
    """Run each timer job once; a failing one does not stop the others."""
    for job in jobs:
        try:
            job()
        except Exception as e:
            print("timer job", type(e).__name__, file=sys.stderr, flush=True)


def _tick_forever(jobs) -> None:
    while True:
        run_ticks(jobs)
        time.sleep(TICK_EVERY)


def catch_up(store) -> None:
    """Bring days stored by an older version up to date, one job after the other: the last one changes the files the others read."""
    run_ticks([lambda: store.backfill_fingerprints(lambda b: clean_day(parse_gpx(b), store.resorts)),
               store.backfill_dates, store.backfill_numbers, store.strip_originals])


def _split(value: str) -> list[str]:
    return [v.strip() for v in value.split(",") if v.strip()]


def make_pusher(key_path: str):
    """The push sender, or None when its key cannot be created or read (push is then off, the day
    server still runs). Only the exception type is printed: never a path's content or a key."""
    try:
        return Pusher(key_path)
    except Exception as e:
        print("push key", type(e).__name__, file=sys.stderr, flush=True)
        return None


def main() -> None:
    env = os.environ
    secret, export_token = env.get("DAY_SECRET", ""), env.get("DAY_EXPORT_TOKEN", "")
    if len(secret) < 16 or len(export_token) < 16:
        sys.exit("DAY_SECRET and DAY_EXPORT_TOKEN must be set (at least 16 characters each); "
                 "see day/deploy/skimap-day.env.example")
    backup_token = env.get("DAY_BACKUP_TOKEN", "").strip()
    if backup_token and len(backup_token) < 16:
        sys.exit("DAY_BACKUP_TOKEN must be empty or at least 16 characters; see day/deploy/skimap-day.env.example")
    origins = _split(DEFAULT_ORIGINS) + _split(env.get("DAY_ORIGINS", ""))
    store = DayStore(env.get("DAY_DATA", "/var/lib/skimap-day"), secret.encode("utf-8"),
                     _split(env.get("DAY_OWNERS", "")), editors=_split(env.get("DAY_EDITORS", "")),
                     max_uploads=int(env.get("DAY_MAX_UPLOADS", "20000")), resorts=load_resorts())
    again = store.apply_deleted()
    if again:
        print(f"restored backup: {again} deleted days and accounts removed again", file=sys.stderr, flush=True)
    builds = Builds(env.get("DAY_GITHUB_TOKEN", "").strip(),
                    env.get("DAY_GITHUB_REPO", "skimap/skimap.github.io").strip()
                    or "skimap/skimap.github.io")
    server = make_server(int(env.get("DAY_PORT", "8788")), origins, store,
                         env.get("DAY_GOOGLE_CLIENT_ID", "").strip(), KeyCache(), export_token,
                         pusher=make_pusher(os.path.join(store.path, "vapid.pem")),
                         builds=builds, backup_token=backup_token, on_slope=load_slopes(),
                         snow_weather=make_weather(env.get("DAY_WEATHER", "")))
    threading.Thread(target=_sweep_forever, args=(server,), daemon=True).start()
    threading.Thread(target=catch_up, args=(store,), daemon=True).start()
    jobs = []
    tiles = env.get("DAY_TILES", "").strip().rstrip("/") or DEFAULT_TILES
    def manifest():
        return fetch_manifest(tiles + "/latest.json")

    at = parse_at(env.get("DAY_NIGHTLY", ""))
    if at:
        jobs.append(Nightly(store, builds, manifest, at=at).tick)
    jobs.append(every(3, MapWatch(store, builds, manifest, server.notify_owners).tick))  # every 15 minutes
    def descents(path):
        return fetch_descents(tiles + "/" + path)
    # Every tick, so that the list of days follows a new map within five minutes; it reads nothing while no day waits.
    jobs.append(DayWatch(store, manifest, descents, server.push_devices if server.pusher is not None else None).tick)
    def routes(path):
        return fetch_json(tiles + "/" + path, limit=MAX_ROUTES)
    jobs.append(PaceWatch(store, manifest, routes).tick)
    jobs.append(SnowNight(store).tick)
    threading.Thread(target=_tick_forever, args=(jobs,), daemon=True).start()
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    try:
        server.serve_forever()
    finally:
        store.close()  # writes day.db-wal into day.db, so that a stopped server is one whole file


if __name__ == "__main__":
    main()
