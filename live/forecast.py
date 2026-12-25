"""The weather forecast of a ski area, asked once an hour for everyone. Standard library only.

A phone asks this server; the server asks Open-Meteo when nobody asked for that area in the last hour. It
stays under the service's free limits by itself, and when it cannot answer, the phone asks the service directly.
Everything is in memory: nothing is written to disk.
"""
from __future__ import annotations

import http.client
import json
import math
import threading
import time
import urllib.parse
import urllib.request
from collections import deque
from typing import Callable, Mapping

from live.errors import LiveError

AREA_TTL = 3600          # one ask an hour per area
STALE_MAX = 6 * 3600     # an older one stands in this long while the service cannot be asked
PAUSE = 300              # after a failed ask the service is left alone
# Below the service's free limits (600 a minute, 5000 an hour, 10000 a day, 300000 a month), in windows that roll.
# One ask here is one of its calls (open-meteo.com/en/pricing). Passing the data on is allowed with credit (CC BY 4.0).
PER_MINUTE, PER_HOUR, PER_DAY = 300, 4000, 9000
IP_PER_HOUR = 120        # new areas one address can have fetched
TIMEOUT = 4
MAX_ANSWER = 200_000
MAX_AREAS = 1000         # kept at once: about 25 MB, and more areas than anyone looks at in six hours
COLUMNS = ("time", "temperature_2m", "cloud_cover_low", "cloud_cover_mid", "snowfall")


def ask(url: str) -> bytes:
    with urllib.request.urlopen(url, timeout=TIMEOUT) as r:
        return r.read(MAX_ANSWER)


def _place(query: Mapping[str, str]) -> tuple[str, str, int]:
    try:
        lat, lon, elev = (float(query[k]) for k in ("lat", "lon", "elev"))
    except (KeyError, TypeError, ValueError):
        raise LiveError(400, "bad_request")
    if not (-90 <= lat <= 90 and -180 <= lon <= 180 and -500 <= elev <= 6000):  # false for nan too
        raise LiveError(400, "bad_request")
    return f"{lat:.4f}", f"{lon:.4f}", round(elev)


def _url(place: tuple[str, str, int]) -> str:
    q = {"latitude": place[0], "longitude": place[1], "elevation": place[2], "hourly": ",".join(COLUMNS[1:]),
         "timezone": "auto", "past_days": 1, "forecast_days": 3}
    return "https://api.open-meteo.com/v1/forecast?" + urllib.parse.urlencode(q, safe=",")


def _hourly(raw: bytes) -> dict[str, list]:
    """The columns the app reads; ValueError when the answer is not a forecast."""
    answer = json.loads(raw)
    hourly = answer.get("hourly") if isinstance(answer, dict) else None
    if not isinstance(hourly, dict):
        raise ValueError("no hourly values")
    out = {k: hourly.get(k) for k in COLUMNS}
    if not all(isinstance(v, list) for v in out.values()) or len({len(v) for v in out.values()}) != 1 or not out["time"]:
        raise ValueError("uneven columns")
    return out


class Forecasts:
    def __init__(self, fetch: Callable[[str], bytes] = ask, clock: Callable[[], float] = time.monotonic):
        self.fetch = fetch
        self.clock = clock
        self.lock = threading.Lock()
        self.areas: dict[tuple, tuple[float, dict]] = {}
        self.asking: dict[tuple, threading.Event] = {}
        self.asked: deque[float] = deque()
        self.asked_by: dict[str, deque[float]] = {}
        self.paused_until = -math.inf

    def get(self, query: Mapping[str, str], ip: str) -> dict:
        place = _place(query)
        while True:
            with self.lock:
                now = self.clock()
                kept = self.areas.get(place)
                if kept and now - kept[0] < AREA_TTL:
                    return self._view(kept, now)
                other = self.asking.get(place)
                if other is None:
                    if not self._may_ask(ip, now):
                        return self._older(kept, now)
                    done = self.asking[place] = threading.Event()
                    break
            if not other.wait(TIMEOUT * 2):
                raise LiveError(503, "no_forecast")
        fresh = None
        try:
            fresh = _hourly(self.fetch(_url(place)))
        except (OSError, http.client.HTTPException, ValueError):  # unreachable, refused, or no forecast in the answer
            pass
        finally:
            with self.lock:
                now = self.clock()
                if fresh is not None:
                    self.areas.pop(place, None)  # so that the dict stays in the order of asking
                    kept = self.areas[place] = (now, fresh)
                    while len(self.areas) > MAX_AREAS:
                        del self.areas[next(iter(self.areas))]
                else:
                    self.paused_until = now + PAUSE
                del self.asking[place]
                done.set()
        return self._view(kept, now) if fresh is not None else self._older(kept, now)

    def _may_ask(self, ip: str, now: float) -> bool:
        """Count one ask, unless the service is resting or a limit is reached. Caller holds the lock."""
        if now < self.paused_until:
            return False
        while self.asked and now - self.asked[0] >= 86400:
            self.asked.popleft()
        mine = self.asked_by.setdefault(ip, deque())
        while mine and now - mine[0] >= 3600:
            mine.popleft()
        within = lambda n, seconds: len(self.asked) < n or now - self.asked[-n] >= seconds
        if len(mine) >= IP_PER_HOUR or not (within(PER_MINUTE, 60) and within(PER_HOUR, 3600) and within(PER_DAY, 86400)):
            return False
        self.asked.append(now)
        mine.append(now)
        return True

    def _older(self, kept: tuple[float, dict] | None, now: float) -> dict:
        if kept is None or now - kept[0] > STALE_MAX:
            raise LiveError(503, "no_forecast")
        return self._view(kept, now)

    @staticmethod
    def _view(kept: tuple[float, dict], now: float) -> dict:
        return {"age": max(0, int(now - kept[0])), "hourly": kept[1]}

    def sweep(self) -> None:
        with self.lock:
            now = self.clock()
            for place in [p for p, (t, _) in self.areas.items() if now - t > STALE_MAX]:
                del self.areas[place]
            for ip in [i for i, hits in self.asked_by.items() if not hits or now - hits[-1] >= 3600]:
                del self.asked_by[ip]
