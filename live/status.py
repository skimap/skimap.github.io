"""Which lifts and slopes of a resort are open, asked once an hour for everyone. Standard library only.

LiftRadar (liftradar.eu/api, CC BY 4.0) reads the resorts' own reports about three times a day. It has one list of all
resorts and one file for each resort's lifts and slopes, and asks everyone to read a file at most once an hour. A phone
asks this server; the server asks LiftRadar when nobody asked in the last hour, and only for resorts on the list. Every
answer says when it was reported: the phone decides what an older one is still worth. Everything is in memory.
"""
from __future__ import annotations

import http.client
import json
import math
import re
import threading
import time
import urllib.error
import urllib.request
from collections import deque
from datetime import datetime, timedelta
from typing import Callable, Mapping

from live.errors import LiveError

BASE = "https://liftradar.eu/json/"
AGENT = "skimap-live/1.0 (+https://siterkep.hu)"  # LiftRadar asks for the name of the app and where to reach its makers
TTL = 3600             # one ask an hour per file
STALE_MAX = 24 * 3600  # an older one stands in this long while LiftRadar cannot be asked
PAUSE = 300            # after a failed ask it is left alone, or only that file when it alone was at fault
IP_PER_HOUR = 120      # files one address can have fetched
TIMEOUT = 8
MAX_ANSWER = 8_000_000
MAX_KEPT = 400         # resorts at once: a few kilobytes each
MAX_CREDITS = 6
LIST_STANDS = timedelta(days=14)
KEY = re.compile(r"[a-z]{2}/[a-z0-9-]{1,80}")
STATES = {"open": "o", "closed": "c", "preparation": "p"}  # anything else is unknown, "u"
INDEX = "index.json"


def ask(url: str, etag: str | None) -> tuple[bytes, str | None] | None:
    """The file and its ETag; None when it is still the one we have."""
    headers = {"User-Agent": AGENT, **({"If-None-Match": etag} if etag else {})}
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=TIMEOUT) as r:
            return r.read(MAX_ANSWER), r.headers.get("ETag")
    except urllib.error.HTTPError as e:
        if e.code == 304:
            return None
        raise


def _text(value: object, longest: int) -> str:
    return " ".join(value.split())[:longest] if isinstance(value, str) else ""


def _counts(value: object) -> list[int] | None:
    """[open, all]"""
    n = [value.get(k) for k in ("open", "total")] if isinstance(value, dict) else []
    return n if n and all(type(v) is int and v >= 0 for v in n) and n[1] else None


def _credits(row: dict) -> list[str]:
    """The pages the report was read from that ask to be named, or do not say."""
    details = row.get("source_details")
    pages = details.get("conditions") if isinstance(details, dict) else None
    urls = [p.get("url") for p in pages or [] if isinstance(p, dict) and p.get("attribution_required") is not False]
    return [u for u in urls if isinstance(u, str) and re.match(r"https?://[^\s\"'<>]+$", u)][:MAX_CREDITS]


def _index(raw: bytes) -> dict[str, dict]:
    """What the app needs of each resort, by its key; ValueError when it is not the list of resorts."""
    doc = json.loads(raw)
    rows = doc.get("resorts") if isinstance(doc, dict) else None
    if not isinstance(rows, list) or not rows:
        raise ValueError("no resorts")
    out = {}
    for r in rows:
        if isinstance(r, dict) and KEY.fullmatch(key := f"{r.get('country')}/{r.get('id')}"):
            out[key] = {"open": r.get("status") if r.get("status") in ("open", "closed") else None,
                        "at": _text(r.get("checked_at"), 40), "lifts": _counts(r.get("lifts")),
                        "slopes": _counts(r.get("slopes")), "credit": _credits(r), "details": bool(r.get("details"))}
    return out


def reported_at(read: str, updated: str) -> str:
    """When LiftRadar read the report, or the resort's own time when that is of an earlier day."""
    try:
        a, b = datetime.fromisoformat(read), datetime.fromisoformat(updated)
        return updated if b.astimezone(a.tzinfo).date() < a.date() else read
    except (ValueError, TypeError, OverflowError):
        return read


def _keeps_change_times(source: object) -> bool:
    """The Open Data Hub of South Tyrol moves a lift's time only when its state changes: a week-old one is still true."""
    return bool(re.match(r"https?://([\w-]+\.)*opendatahub\.com(/|$)", _text(source, 500)))


def _still_stands(doc: dict) -> bool:
    """Intermaps, where many resorts keep their list, gives the time of the resort's last edit. It edits nothing while nothing
    changes, so the last edit is still what it says. Not when no lift is open or the edit is old: nobody may look after it."""
    if not re.match(r"https?://([\w-]+\.)*intermaps\.com(/|$)", _text(doc.get("source"), 500)):
        return False
    try:
        age = datetime.fromisoformat(_text(doc.get("fetched_at"), 40)) - datetime.fromisoformat(_text(doc.get("updated_at"), 40))
    except (ValueError, TypeError, OverflowError):
        return False
    return age <= LIST_STANDS and any(state == "o" for *_, state in _things(doc.get("lifts"), "type"))


def _things(rows: object, kind: str) -> list[list[str]]:
    """[name, type or difficulty, state] of each lift or slope"""
    out = []
    for x in rows if isinstance(rows, list) else []:
        # tools/status_names.py names them the same way: the app joins the two by the name
        name = _text(x.get("name"), 200) or _text(x.get("ref"), 200) if isinstance(x, dict) else ""
        if name:
            out.append([name, _text(x.get(kind), 20), STATES.get(_text(x.get("status"), 20), "u")])
    return out


def _details(raw: bytes) -> bytes:
    """A resort's lifts and slopes as they are sent, in few bytes; ValueError when it is not such a file."""
    doc = json.loads(raw)
    if not isinstance(doc, dict) or "lifts" not in doc:
        raise ValueError("no lifts")
    at = _text(doc.get("fetched_at"), 40)
    if not _keeps_change_times(doc.get("source")) and not _still_stands(doc):
        at = reported_at(at, _text(doc.get("updated_at"), 40))
    lifts, slopes = _things(doc["lifts"], "type"), _things(doc.get("slopes"), "difficulty")
    return json.dumps({"at": at, "l": lifts, "r": slopes}, ensure_ascii=False, separators=(",", ":")).encode()


def _count(things: list[list[str]]) -> list[int] | None:
    """[open, all] of those whose state is known"""
    known = [state for *_, state in things if state != "u"]
    return [known.count("o"), len(known)] if known else None


class Statuses:
    def __init__(self, fetch: Callable[[str, str | None], tuple[bytes, str | None] | None] = ask,
                 clock: Callable[[], float] = time.monotonic):
        self.fetch = fetch
        self.clock = clock
        self.lock = threading.Lock()
        self.files: dict[str, tuple[float, str | None, object]] = {}  # when, the ETag, and what we keep of it
        self.asking: dict[str, threading.Event] = {}
        self.asked_by: dict[str, deque[float]] = {}
        self.paused_until = -math.inf
        self.rests: dict[str, float] = {}  # a file that is missing or not what we expect, and until when

    def get(self, query: Mapping[str, str], ip: str) -> dict:
        key = query.get("resort")
        if not isinstance(key, str) or not KEY.fullmatch(key):
            raise LiveError(400, "bad_request")
        head = self._file(INDEX, _index, None).get(key)
        if head is None:
            raise LiveError(404, "no_resort")
        out = {**{k: v for k, v in head.items() if k != "details"}, "l": [], "r": []}
        if head["details"]:
            try:
                kept = json.loads(self._file(f"{key}.details.json", _details, ip))
            except LiveError:  # the resort's numbers are still worth something
                return out
            if kept["l"] or kept["r"]:
                out.update(l=kept["l"], r=kept["r"], at=kept["at"] or head["at"],
                           lifts=_count(kept["l"]) or head["lifts"], slopes=_count(kept["r"]) or head["slopes"])
        return out

    def _file(self, name: str, read: Callable[[bytes], object], ip: str | None):
        while True:
            with self.lock:
                now = self.clock()
                kept = self.files.get(name)
                if kept and now - kept[0] < TTL:
                    return kept[2]
                other = self.asking.get(name)
                if other is None:
                    if now < max(self.paused_until, self.rests.get(name, -math.inf)) or (ip is not None and not self._may_ask(ip, now)):
                        return self._older(kept, now)
                    done = self.asking[name] = threading.Event()
                    break
            if not other.wait(2 * TIMEOUT):
                raise LiveError(503, "no_status")
        fresh = None
        try:
            fresh = self._ask(name, read, kept)
        finally:
            with self.lock:
                now = self.clock()
                if fresh is not None:
                    self.files.pop(name, None)  # so that the dict stays in the order of asking
                    self.files[name] = (now, *fresh)
                    for old in [n for n in self.files if n != INDEX][:-MAX_KEPT]:
                        del self.files[old]
                del self.asking[name]
                done.set()
        return fresh[1] if fresh is not None else self._older(kept, now)

    def _ask(self, name: str, read: Callable[[bytes], object], kept) -> tuple[str | None, object] | None:
        """(ETag, what we keep), or None when LiftRadar did not answer."""
        try:
            answer = self.fetch(BASE + name, kept[1] if kept else None)
            if answer is None:
                return kept[1:] if kept else None
            return answer[1], read(answer[0])
        except (OSError, http.client.HTTPException, ValueError) as e:
            missing = isinstance(e, urllib.error.HTTPError) and e.code in (404, 410)
            with self.lock:
                if missing or isinstance(e, ValueError):
                    self.rests[name] = self.clock() + PAUSE
                else:  # unreachable, or it refuses us
                    self.paused_until = self.clock() + PAUSE
            return None

    def _may_ask(self, ip: str, now: float) -> bool:
        """Count one file against `ip`, unless it had its share. Caller holds the lock."""
        mine = self.asked_by.setdefault(ip, deque())
        while mine and now - mine[0] >= 3600:
            mine.popleft()
        if len(mine) >= IP_PER_HOUR:
            return False
        mine.append(now)
        return True

    @staticmethod
    def _older(kept, now: float):
        if kept is None or now - kept[0] > STALE_MAX:
            raise LiveError(503, "no_status")
        return kept[2]

    def sweep(self) -> None:
        with self.lock:
            now = self.clock()
            for name in [n for n, (t, *_) in self.files.items() if now - t > STALE_MAX]:
                del self.files[name]
            for name in [n for n, until in self.rests.items() if now >= until]:
                del self.rests[name]
            for ip in [i for i, hits in self.asked_by.items() if not hits or now - hits[-1] >= 3600]:
                del self.asked_by[ip]
