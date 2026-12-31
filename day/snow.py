"""What skiers say about the snow of a slope, and how the snow model (day/snowmodel.py) learns from it.

A mixin of DayStore. `snow_answers` says nothing about a person: the slope, its place, the minute, what the card showed,
the answer, and the numbers the model saw. For a day it also holds a keyed hash of a random text made on the phone, only
so that a changed answer takes the place of the first one; the text itself is never kept.

A model is trained at night and waits as a candidate until enough answers have come that neither it nor the one in use
has seen. The better one on those stays.
"""
import json
import re
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

from .errors import StoreError
from .names import _degrees
from .resorts import guess_resort
from .snowmodel import LAYOUT, POINTS, inputs, learned, loss, predict, train
from .snowweather import SnowWeather

PEOPLE_S = 3 * 3600  # how long an answer counts on the card
PEOPLE_M = 300  # and how much higher or lower on a long run
ENOUGH = 2  # skiers who agree on another point change the headline
OLDEST_S = 48 * 3600  # an answer that waited longer without signal is not taken
SNOW_PER_IP = 100  # a day; many phones can be behind one address of their network
NEW_ANSWERS = 20  # before a new model is trained, and again before it is compared
LEARN_FROM = 8000  # the latest answers: a few seconds of work
YES_WEIGHT = 0.5  # people tend to agree with what they see, so a yes says less than a correction
WEEKS = 8  # in the owner's view
RESORTS = 30
MODELS_KEPT = 10
HOURS_BEFORE = 24  # the sun view begins at midnight there
LEARN_HOUR = 1  # UTC, before the nightly map build
RUN = re.compile(r"[A-Za-z0-9_-]{1,64}")
PHONE = re.compile(r"[A-Za-z0-9_-]{16,64}")
START_FILE = Path(__file__).with_name("snow_start.json")

SNOW_SCHEMA = """
create table if not exists snow_answers(
  id integer primary key autoincrement, at integer not null, day text not null, run text not null,
  lat real not null, lon real not null, elev integer not null, aspect integer, slope integer, resort text,
  shown integer not null, by_people integer not null, point integer not null,
  x text not null, layout integer not null, version integer not null, phone text);
create index if not exists snow_answers_run on snow_answers(run, at);
create table if not exists snow_models(
  id integer primary key autoincrement, made text not null, upto integer not null, answers integer not null,
  state text not null, layout integer not null, data text not null);
"""


def read_place(lat, lon, run, aspect, slope):
    """The slope that a phone asks about, checked: `aspect` is where it falls to (degrees), `slope` its percent."""
    if not isinstance(run, str) or not RUN.fullmatch(run):
        raise StoreError(400, "bad_place")
    place = {"lat": round(_degrees(lat, 85), 4), "lon": round(_degrees(lon, 180), 4), "run": run}
    for name, value, most in (("aspect", aspect, 360), ("slope", slope, 200)):
        place[name] = None if value is None else round(_degrees(value, most))
        if (place[name] or 0) < 0:
            raise StoreError(400, "bad_place")
    return place


def has_season(at, lat):
    """No word about snow in summer: June to September north of the equator, November to May south of it."""
    month = datetime.fromtimestamp(at, timezone.utc).month
    return not 6 <= month <= 9 if lat >= 0 else 6 <= month <= 10


def see(weather, at, place):
    return inputs(weather, at, place["lat"], place["lon"], place["aspect"], place["slope"])


def _point(value):
    if type(value) is not int or not 0 <= value < POINTS:
        raise StoreError(400, "bad_point")
    return value


class SnowMixin:
    _snow = None  # the model in use, read once

    def snow_model(self):
        """The model in use: what snowmodel.py needs, and `version` (0: the start), `made`, `answers`."""
        with self._lock:
            if self._snow is None:
                row = self._db.execute("select id, made, answers, data from snow_models where state='used' and layout=? "
                                       "order by id desc limit 1", (LAYOUT,)).fetchone()
                self._snow = {**json.loads(row[3]), "version": row[0], "made": row[1], "answers": row[2]} if row else {
                    **json.loads(START_FILE.read_text(encoding="utf-8")), "version": 0, "made": None, "answers": 0}
            return self._snow

    def snow_card(self, place, elev, x):
        """What the slope's card shows now. `point`: the model's; `people`: the point that enough skiers agree on instead;
        `last`: the latest answer."""
        with self._lock:
            model = self.snow_model()
            point = predict(model, x, self._snow_resort(place))
            rows = self._db.execute(
                "select point, at from snow_answers where run=? and at>? and abs(elev-?)<=? order by at desc, id desc",
                (place["run"], self._now() - PEOPLE_S, round(elev), PEOPLE_M)).fetchall()
        said = {}
        for p, at in rows:
            n, newest = said.get(p, (0, at))
            said[p] = (n + 1, newest)
        most = max(said, key=lambda p: said[p]) if said else None
        people = most is not None and most != point and said[most][0] >= ENOUGH
        return {"point": point, "elev": round(elev), "version": model["version"],
                "people": {"point": most, "n": said[most][0], "at": said[most][1]} if people else None,
                "last": {"point": rows[0][0], "at": rows[0][1]} if rows else None}

    def snow_hours(self, place, weather, now):
        """The model's word for every hour that the sun view can show, from a day ago to the end of the forecast: `start` is
        the time of the first one, and an hour that the weather says too little about is null. No skier's word is in it."""
        model, resort = self.snow_model(), self._snow_resort(place)
        first = max(0, int((now - weather.start) // 3600) - HOURS_BEFORE)
        seen = [see(weather, weather.start + h * 3600 + 1800, place) for h in range(first, len(weather.hours["temperature_2m"]))]
        return {"start": weather.start + first * 3600, "elev": round(weather.elev), "version": model["version"],
                "points": [None if x is None else predict(model, x, resort) for x in seen]}

    def _snow_resort(self, place):
        return guess_resort([(place["lat"], place["lon"])], self._resorts)

    def check_snow(self, body, ip):
        """An answer as the phone sends it, checked: (place, answer). `ago`: how many seconds it waited there."""
        place = read_place(*(body.get(k) for k in ("lat", "lon", "run", "aspect", "slope")))
        ago, phone = body.get("ago", 0), body.get("phone")
        if type(ago) is not int or ago < 0 or body.get("by") not in ("model", "people") \
                or not isinstance(phone, str) or not PHONE.fullmatch(phone):
            raise StoreError(400, "bad_request")
        if ago > OLDEST_S:
            raise StoreError(410, "too_old")
        with self._lock:
            if self._count("snow_ip", self._hmac(b"ip:", ip)) >= SNOW_PER_IP:
                raise StoreError(429, "snow_limit")
        return place, {"shown": _point(body.get("shown")), "point": _point(body.get("point")), "by_people": body["by"] == "people",
                       "at": self._now() - ago, "phone": self._hmac(b"snow:", f"{phone} {place['run']}")}

    def add_snow(self, place, answer, elev, x, ip):
        """Keep an answer. The same phone's one of the last hours for this slope is replaced."""
        at = answer["at"]
        day = datetime.fromtimestamp(at + place["lon"] * 240, timezone.utc).strftime("%Y-%m-%d")  # the sun's own date there
        with self._lock:
            row = (at - at % 60, day, place["run"], place["lat"], place["lon"], round(elev), place["aspect"], place["slope"],
                   self._snow_resort(place), answer["shown"], int(answer["by_people"]), answer["point"], json.dumps(x),
                   LAYOUT, self.snow_model()["version"], answer["phone"])
            with self._db:
                self._db.execute("delete from snow_answers where phone=? and abs(at-?)<?", (answer["phone"], at, PEOPLE_S))
                self._db.execute("insert into snow_answers(at, day, run, lat, lon, elev, aspect, slope, resort, shown, by_people, "
                                 "point, x, layout, version, phone) values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", row)
                self._purge_old_limits()
                self._bump("snow_ip", self._hmac(b"ip:", ip))

    def _forget_snow_phones(self):
        """Part of sweep(): after a day nothing ties two answers together."""
        self._db.execute("update snow_answers set phone=null where phone is not null and at < ?", (self._now() - 86400,))

    # -- learning --

    def _snow_answers(self, after=0):
        rows = self._db.execute("select id, x, point, shown, resort, day from snow_answers where layout=? and id>? "
                                "order by id desc limit ?", (LAYOUT, after, LEARN_FROM)).fetchall()
        return [(json.loads(x), point, YES_WEIGHT if point == shown else 1.0, resort, day)
                for _, x, point, shown, resort, day in reversed(rows)]

    def learn_snow(self):
        """One night's step: judge the candidate when enough answers came that it has not seen, then train the next one.
        Says what it did: "waits", "used", "dropped", "trained" or None."""
        with self._lock:
            waiting = self._db.execute("select id, upto, data from snow_models where state='candidate' and layout=?",
                                       (LAYOUT,)).fetchone()
            now = self.snow_model()
            fresh = self._snow_answers(waiting[1]) if waiting else []
        did = None
        if waiting:
            if len(fresh) < NEW_ANSWERS:
                return "waits"
            did = "used" if loss(json.loads(waiting[2]), fresh) <= loss(now, fresh) else "dropped"
            with self._lock, self._db:
                if did == "used":
                    self._db.execute("update snow_models set state='old' where state='used'")
                self._db.execute("update snow_models set state=? where id=?", (did, waiting[0]))
                self._snow = None
        with self._lock:
            (seen,) = self._db.execute("select coalesce(max(upto), 0) from snow_models where layout=?", (LAYOUT,)).fetchone()
            top, new = self._db.execute("select coalesce(max(id), 0), count(*) from snow_answers where layout=? and id>?",
                                        (LAYOUT, seen)).fetchone()
            if new < NEW_ANSWERS:
                return did
            answers = self._snow_answers()
        # Always from the start: the kept answers hold everything that was learned.
        model = train(answers, json.loads(START_FILE.read_text(encoding="utf-8")))
        with self._lock, self._db:
            self._db.execute("insert into snow_models(made, upto, answers, state, layout, data) values(?,?,?,'candidate',?,?)",
                             (self._today(), top, len(answers), LAYOUT, json.dumps(model)))
            self._db.execute("delete from snow_models where state in ('old', 'dropped') and id not in "
                             "(select id from snow_models order by id desc limit ?)", (MODELS_KEPT,))
        return did or "trained"

    # -- the owner --

    def snow_view(self):
        """How the model does. `right` and `weeks` count only answers to its own prediction, not to other skiers' word."""
        with self._lock:
            model = self.snow_model()
            rows = self._db.execute("select day, shown, point from snow_answers where by_people=0").fetchall()
            total, days = self._db.execute("select count(*), count(distinct day) from snow_answers").fetchone()
            waiting = self._db.execute("select upto from snow_models where state='candidate' and layout=?", (LAYOUT,)).fetchone()
            new = self._db.execute("select count(*) from snow_answers where layout=? and id>?",
                                   (LAYOUT, waiting[0])).fetchone()[0] if waiting else 0
        weeks, misses = {}, {}
        for day, shown, point in rows:
            monday = datetime.strptime(day, "%Y-%m-%d")
            monday = (monday - timedelta(days=monday.weekday())).strftime("%Y-%m-%d")
            of = weeks.setdefault(monday, [0, 0])
            of[0] += shown == point
            of[1] += 1
            if shown != point:
                misses[shown, point] = misses.get((shown, point), 0) + 1
        most = max(misses, key=lambda k: (misses[k], k)) if misses else None
        shifts = sorted(model["shifts"].items(), key=lambda r: (-r[1][1], r[0]))[:RESORTS]
        return {
            "answers": total, "days": days,
            "right": {"yes": sum(y for y, _ in weeks.values()), "of": len(rows)},
            "weeks": [{"week": w, "yes": weeks[w][0], "of": weeks[w][1]} for w in sorted(weeks)[-WEEKS:]],
            "missed": {"one": sum(n for (a, b), n in misses.items() if abs(a - b) == 1),
                       "more": sum(n for (a, b), n in misses.items() if abs(a - b) > 1), "most": list(most) if most else None},
            "resorts": [{"name": name, "shift": shift, "days": n} for name, (shift, n) in shifts],
            "learned": learned(model),
            "version": {"id": model["version"], "made": model["made"], "answers": model["answers"]},
            "next": {"seen": min(new, NEW_ANSWERS), "of": NEW_ANSWERS} if waiting else None}


def make_weather(value):
    """DAY_WEATHER: the address of our own weather copy; empty: where weather.sh puts it; "off": no snow predictions."""
    value = value.strip()
    return None if value.lower() == "off" else SnowWeather(value) if value else SnowWeather()


class SnowNight:
    """Runs learn_snow once a night."""

    def __init__(self, store, clock=time.time):
        self.store, self.clock = store, clock

    def tick(self):
        now = datetime.fromtimestamp(self.clock(), timezone.utc)
        night = now.date().isoformat()
        if now.hour < LEARN_HOUR or self.store.get_meta("snow_night") == night:
            return
        self.store.set_meta("snow_night", night)  # first: a step that fails is not tried again all day
        did = self.store.learn_snow()
        if did:
            print("snow model:", did, file=sys.stderr, flush=True)
