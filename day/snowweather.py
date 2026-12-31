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

URL = "http://127.0.0.1:8789"
VARIABLES = ("temperature_2m", "relative_humidity_2m", "visibility", "cloud_cover_low", "cloud_cover_mid", "snowfall", "rain",
             "showers", "wind_speed_10m", "direct_normal_irradiance", "diffuse_radiation")
DAYS = 4  # the sun view shows today and two more days, and today begins before midnight GMT in the east
PAST_DAYS = 6  # an answer may be two days old, and the model looks three days back from it
KEEP_S = 3600
FAILED_S = 60  # after a failure nobody asks again for this long
PLACES = 200  # kept in memory, about 100 KB each
AT_ONCE = 3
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


class SnowWeather:
    def __init__(self, url=URL, opener=urllib.request.urlopen, clock=time.time):
        self.url, self._open, self._clock = url.rstrip("/"), opener, clock
        self._lock = threading.Lock()
        self._slots = threading.Semaphore(AT_ONCE)
        self._kept = OrderedDict()  # place: (when, Weather)
        self._failed = -math.inf

    def _known(self, place):
        with self._lock:
            when, weather = self._kept.get(place, (0, None))
            if weather and 0 <= self._clock() - when < KEEP_S:
                self._kept.move_to_end(place)
                return weather
        return None

    def at(self, lat, lon):
        """The Weather there, to about 100 m, or None when there is none now."""
        place = (round(lat, 3), round(lon, 3))
        known = self._known(place)
        if known or self._clock() - self._failed < FAILED_S:
            return known
        if not self._slots.acquire(timeout=TIMEOUT_S):
            return None
        try:
            known = self._known(place)  # somebody may have asked for it while we waited
            if known:
                return known
            url = (f"{self.url}/v1/forecast?latitude={place[0]}&longitude={place[1]}&hourly={','.join(VARIABLES)}"
                   f"&past_days={PAST_DAYS}&forecast_days={DAYS}&timezone=GMT")
            with self._open(url, timeout=TIMEOUT_S) as r:
                weather = read_weather(json.loads(r.read(MAX_BYTES)))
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
