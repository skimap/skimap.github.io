"""The hourly weather around a place, from our own Open-Meteo copy (live/deploy/weather.sh). Never from the free service.

The place goes in without a height: the answer says how high the ground is there, which is the height of the slope.
"""
import calendar
import json
import math
import sys
import threading
import time
import urllib.request
from collections import OrderedDict, namedtuple
from concurrent.futures import ThreadPoolExecutor

URL = "http://127.0.0.1:8789"
VARIABLES = ("temperature_2m", "relative_humidity_2m", "visibility", "cloud_cover_low", "cloud_cover_mid", "snowfall", "rain",
             "showers", "wind_speed_10m", "direct_normal_irradiance", "diffuse_radiation")
DAYS = 4  # the sun view shows today and two more days, and today begins before midnight GMT in the east
PAST_DAYS = 6  # an answer may be two days old, and the model looks three days back from it
KEEP_S = 3600
LATE_S = 3 * 3600  # until then an older one is shown at once, and a new one fetched for the next look
FAILED_S = 60  # after a failure nobody asks again for this long
PLACES = 200  # kept in memory, about 100 KB each
AT_ONCE = 3
AHEAD = 2  # of these, for areas that were only looked at
TIMEOUT_S = 32  # a new area takes a few seconds, the very first after a restart up to half a minute
MAX_BYTES = 1024 * 1024

Weather = namedtuple("Weather", "elev start hours")


def read_weather(data):
    """Open-Meteo's answer (times in GMT) as Weather; ValueError when it is not one."""
    try:
        times, hours = data["hourly"]["time"], {name: data["hourly"][name] for name in VARIABLES}
        elev = float(data["elevation"])
        start = time.strptime(times[0], "%Y-%m-%dT%H:%M")
    except (KeyError, IndexError, TypeError, ValueError):
        raise ValueError("not a forecast") from None
    if not math.isfinite(elev) or any(len(v) != len(times) for v in hours.values()):
        raise ValueError("not a forecast")
    return Weather(elev, calendar.timegm(start), hours)


def join(answers):
    """The answers to one question for each of VARIABLES, as Weather; ValueError when they do not belong together."""
    try:
        hourly = {"time": answers[0]["hourly"]["time"]}
        for name, data in zip(VARIABLES, answers):
            if data["hourly"]["time"] != hourly["time"]:
                raise ValueError("other hours")
            hourly[name] = data["hourly"][name]
        return read_weather({"elevation": answers[0]["elevation"], "hourly": hourly})
    except (KeyError, TypeError):
        raise ValueError("not a forecast") from None


def in_background(job):
    threading.Thread(target=job, daemon=True).start()


class SnowWeather:
    def __init__(self, url=URL, opener=urllib.request.urlopen, clock=time.time, later=in_background):
        self.url, self._open, self._clock, self._later = url.rstrip("/"), opener, clock, later
        self._lock = threading.Lock()
        self._slots = threading.Semaphore(AT_ONCE)
        self._kept = OrderedDict()  # place: (when, Weather)
        self._renewing = set()  # places
        self._failed = -math.inf

    def _known(self, place, most=KEEP_S):
        with self._lock:
            when, weather = self._kept.get(place, (0, None))
            if weather and 0 <= self._clock() - when < most:
                self._kept.move_to_end(place)
                return weather
        return None

    def _rests(self):
        return self._clock() - self._failed < FAILED_S

    def at(self, lat, lon):
        """The Weather there, to about 100 m, or None when there is none now."""
        place = (round(lat, 3), round(lon, 3))
        known = self._known(place)
        if known:
            return known
        late = self._known(place, LATE_S)
        if late:
            self._renew(place)
            return late
        return None if self._rests() else self._fetch(place)

    def ahead(self, lat, lon):
        """Loads the area around, to about 10 km, in the background: a slope tapped there then needs almost nothing more.
        Left out while others are loading."""
        place = (round(lat, 1), round(lon, 1))
        if not self._known(place):
            self._renew(place, AHEAD)

    def _renew(self, place, room=PLACES):
        with self._lock:
            if place in self._renewing or len(self._renewing) >= room or self._rests():
                return
            self._renewing.add(place)

        def job():
            try:
                self._fetch(place)
            finally:
                with self._lock:
                    self._renewing.discard(place)
        self._later(job)

    def _fetch(self, place):
        if not self._slots.acquire(timeout=TIMEOUT_S):
            return None
        try:
            known = self._known(place)  # somebody may have asked for it while we waited
            if known:
                return known
            weather = self._ask(place)
        except Exception as e:  # said without the place
            print("snow weather", type(e).__name__, file=sys.stderr, flush=True)
            self._failed = self._clock()
            return None
        finally:
            self._slots.release()
        with self._lock:
            self._kept[place] = (self._clock(), weather)
            while len(self._kept) > PLACES:
                self._kept.popitem(last=False)
        return weather

    def _ask(self, place):
        """One question for each value, all at once: in a new area the copy fetches some 100 small pieces from far away,
        and within one question it does so one after the other."""
        def one(name):
            url = (f"{self.url}/v1/forecast?latitude={place[0]}&longitude={place[1]}&hourly={name}"
                   f"&past_days={PAST_DAYS}&forecast_days={DAYS}&timezone=GMT")
            with self._open(url, timeout=TIMEOUT_S) as r:
                return json.loads(r.read(MAX_BYTES))

        with ThreadPoolExecutor(len(VARIABLES)) as pool:
            return join(list(pool.map(one, VARIABLES)))
