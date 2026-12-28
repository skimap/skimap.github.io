"""The weather forecast of a ski area, asked once an hour for everyone. Standard library only.

A phone asks this server; the server asks the weather service when nobody asked for that area in the last hour.
The service is our own copy of Open-Meteo where WEATHER_URL names one (docs/setup-weather.md). When that fails, the
last forecast stands in, and only then is Open-Meteo's free address asked, within its limits; what it gave is replaced
as soon as our own copy answers again. WEATHER_FREE=off never asks the free one, which is for
non-commercial use. Everything is in memory: nothing is written to disk.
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
PAUSE = 300              # after a failed ask the free service is left alone
OWN_PAUSE = 60           # and our own copy
# Below the service's free limits (600 a minute, 5000 an hour, 10000 a day, 300000 a month), in windows that roll.
# One ask here is one of its calls (open-meteo.com/en/pricing). Passing the data on is allowed with credit (CC BY 4.0).
PER_MINUTE, PER_HOUR, PER_DAY = 300, 4000, 9000
IP_PER_HOUR = 120        # new areas one address can have fetched
TIMEOUT = 4
OWN_TIMEOUT = 25         # our own copy fetches what it needs at the first ask for a region; later it takes under a second
WARM_EVERY = 600         # our own copy is asked this often, so that no visitor waits for that first ask
MAX_ANSWER = 200_000
MAX_AREAS = 600          # kept at once: about 25 MB of the 128 MB that the service may use
DAYS = 6                 # today and the five days after it: in the evening a resort's card begins with tomorrow
COLUMNS = ("time", "temperature_2m", "cloud_cover_low", "cloud_cover_mid", "snowfall", "rain", "showers")
FREE = "https://api.open-meteo.com"
# One ski region for each weather model that the service picks from in Europe.
WARM = (("47.2000", "12.7000", 1800), ("46.0000", "7.7000", 2600), ("42.7000", "0.9500", 2100), ("48.9500", "19.5900", 1600),
        ("41.7900", "23.4600", 2000), ("63.4000", "13.0800", 900), ("57.1000", "-3.6700", 800))


# Unreachable, refused, or no forecast in the answer.
FAILED = (OSError, http.client.HTTPException, ValueError)


def ask(url: str, timeout: float = TIMEOUT) -> bytes:
    with urllib.request.urlopen(url, timeout=timeout) as r:
        return r.read(MAX_ANSWER)


def _place(query: Mapping[str, str]) -> tuple[str, str, int]:
    try:
        lat, lon, elev = (float(query[k]) for k in ("lat", "lon", "elev"))
    except (KeyError, TypeError, ValueError):
        raise LiveError(400, "bad_request")
    if not (-90 <= lat <= 90 and -180 <= lon <= 180 and -500 <= elev <= 6000):  # false for nan too
        raise LiveError(400, "bad_request")
    return f"{lat:.4f}", f"{lon:.4f}", round(elev)


def _url(place: tuple[str, str, int], base: str = FREE) -> str:
    q = {"latitude": place[0], "longitude": place[1], "elevation": place[2], "hourly": ",".join(COLUMNS[1:]),
         "timezone": "auto", "past_days": 1, "forecast_days": DAYS}
    return base + "/v1/forecast?" + urllib.parse.urlencode(q, safe=",")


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
    def __init__(self, fetch: Callable[[str, float], bytes] = ask, clock: Callable[[], float] = time.monotonic,
                 own: str = "", free: bool = True):
        self.fetch = fetch
        self.clock = clock
        self.own = own.rstrip("/")
        self.free = free
        self.lock = threading.Lock()
        self.areas: dict[tuple, tuple[float, dict, str]] = {}  # when, the hours, and who gave them: "own" or "free"
        self.asking: dict[tuple, threading.Event] = {}
        self.asked: deque[float] = deque()
        self.asked_by: dict[str, deque[float]] = {}
        self.paused_until = -math.inf
        self.own_paused_until = -math.inf
        self.own_ok: bool | None = None  # None until our own copy was asked

    def get(self, query: Mapping[str, str], ip: str) -> dict:
        place = _place(query)
        while True:
            with self.lock:
                now = self.clock()
                kept = self.areas.get(place)
                if kept and now - kept[0] < (OWN_PAUSE if self.own and kept[2] == "free" else AREA_TTL):
                    return self._view(kept, now)
                other = self.asking.get(place)
                if other is None:
                    stands_in = kept is not None and now - kept[0] <= STALE_MAX
                    own = bool(self.own) and now >= self.own_paused_until
                    # With a copy of our own the free service is for when there is nothing else to show.
                    free = not (self.own and stands_in) and self._may_ask_free(now)
                    if not (own or free) or not self._may_ask(ip, now):
                        return self._older(kept, now)
                    done = self.asking[place] = threading.Event()
                    break
            if not other.wait(OWN_TIMEOUT + 2 * TIMEOUT if self.own else 2 * TIMEOUT):
                raise LiveError(503, "no_forecast")
        fresh, source = None, "own"
        try:
            if own:
                fresh = self._ask_own(place, TIMEOUT if stands_in else OWN_TIMEOUT)
            if fresh is None and free:
                fresh, source = self._ask_free(place), "free"
        finally:
            with self.lock:
                now = self.clock()
                if fresh is not None:
                    self.areas.pop(place, None)  # so that the dict stays in the order of asking
                    kept = self.areas[place] = (now, fresh, source)
                    while len(self.areas) > MAX_AREAS:
                        del self.areas[next(iter(self.areas))]
                del self.asking[place]
                done.set()
        return self._view(kept, now) if fresh is not None else self._older(kept, now)

    def _fetch(self, url: str, timeout: float) -> dict | None:
        try:
            return _hourly(self.fetch(url, timeout))
        except FAILED:
            return None

    def _ask_own(self, place: tuple[str, str, int], timeout: float) -> dict | None:
        try:
            fresh = _hourly(self.fetch(_url(place, self.own), timeout))
        except FAILED as e:
            if isinstance(e, TimeoutError) and timeout < OWN_TIMEOUT:
                return None  # only slow: it is not down, and other areas can still ask it
            fresh = None
        with self.lock:
            self.own_ok = fresh is not None
            self.own_paused_until = -math.inf if fresh is not None else self.clock() + OWN_PAUSE
        return fresh

    def _ask_free(self, place: tuple[str, str, int]) -> dict | None:
        with self.lock:
            now = self.clock()
            if not self._may_ask_free(now):  # others may have used up the limit while our own copy was asked
                return None
            self.asked.append(now)
        fresh = self._fetch(_url(place), TIMEOUT)
        if fresh is None:
            with self.lock:
                self.paused_until = self.clock() + PAUSE
        return fresh

    def _may_ask_free(self, now: float) -> bool:
        """The free service is allowed, not resting, and within its limits. Caller holds the lock."""
        if not self.free or now < self.paused_until:
            return False
        while self.asked and now - self.asked[0] >= 86400:
            self.asked.popleft()
        within = lambda n, seconds: len(self.asked) < n or now - self.asked[-n] >= seconds
        return within(PER_MINUTE, 60) and within(PER_HOUR, 3600) and within(PER_DAY, 86400)

    def _may_ask(self, ip: str, now: float) -> bool:
        """Count one new area against `ip`, unless it had its share. Caller holds the lock."""
        mine = self.asked_by.setdefault(ip, deque())
        while mine and now - mine[0] >= 3600:
            mine.popleft()
        if len(mine) >= IP_PER_HOUR:
            return False
        mine.append(now)
        return True

    def warm(self) -> bool:
        """Ask our own copy for one place of each region: it then has what the next visitor needs, and we know it works."""
        for place in WARM:
            fresh = self._ask_own(place, OWN_TIMEOUT)
            if fresh is None:
                return False
            if any(v is None for k in COLUMNS for v in fresh[k]):  # it answers, but a weather model is missing
                with self.lock:
                    self.own_ok = False
                return False
        return True

    def health(self) -> str:
        """For the health address: empty without a copy of our own."""
        if not self.own:
            return ""
        return {None: "weather starting", True: "weather ok", False: "weather down"}[self.own_ok]

    def _older(self, kept: tuple[float, dict, str] | None, now: float) -> dict:
        if kept is None or now - kept[0] > STALE_MAX:
            raise LiveError(503, "no_forecast")
        return self._view(kept, now)

    def _view(self, kept: tuple[float, dict, str], now: float) -> dict:
        view = {"age": max(0, int(now - kept[0])), "hourly": kept[1]}
        # "own" tells the phone to take an older one too, instead of asking the free service itself; "source" says
        # who made this forecast.
        return {**view, "own": True, "source": kept[2]} if self.own else view

    def sweep(self) -> None:
        with self.lock:
            now = self.clock()
            for place in [p for p, (t, *_) in self.areas.items() if now - t > STALE_MAX]:
                del self.areas[place]
            for ip in [i for i, hits in self.asked_by.items() if not hits or now - hits[-1] >= 3600]:
                del self.asked_by[ip]
