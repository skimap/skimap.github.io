"""Names for the ski areas that have none on OpenStreetMap: what people suggest, and what an owner approved.

A mixin of DayStore. A suggestion waits in `name_ideas` with its account until an owner decides or the account goes.
A rejected one is deleted, and the log does not hold its text. An approved name is in `area_names`, without who
suggested it; the export carries it and the map build fills it in where OpenStreetMap still has none.
"""
import math
import re
import unicodedata

from .consts import AREA_ID
from .errors import StoreError

NAMES_PER_ACCOUNT = 5
NAMES_PER_IP = 10
NAMES_WAITING = 200  # on the whole site
NAME_MIN, NAME_MAX = 2, 80
NEAR_MAX = 120
NAME_KEYS = ("name", "lat", "lon", "near")
# control, format (text direction too), private and unassigned characters, line and paragraph separators
BAD_CHARS = {"Cc", "Cf", "Co", "Cn", "Cs", "Zl", "Zp"}


def _line(value, least, most, code):
    """One line of text with single spaces, `least` to `most` characters, or 400 `code`."""
    if not isinstance(value, str) or len(value) > 4 * NEAR_MAX:
        raise StoreError(400, code)
    text = re.sub(r"\s+", " ", unicodedata.normalize("NFC", value)).strip()
    if not least <= len(text) <= most or any(unicodedata.category(c) in BAD_CHARS for c in text):
        raise StoreError(400, code)
    return text


def clean_name(value):
    name = _line(value, NAME_MIN, NAME_MAX, "bad_name")
    if not any(c.isalpha() for c in name):
        raise StoreError(400, "bad_name")
    return name


def _degrees(value, most):
    if type(value) not in (int, float) or not -most <= value <= most or not math.isfinite(value):
        raise StoreError(400, "bad_place")
    return round(float(value), 5)


class NamesMixin:
    # -- an approved name's fields (for _act and Undo) --

    def _read_area_name(self, area, keys):
        row = self._db.execute("select name, lat, lon, near from area_names where area=?", (area,)).fetchone()
        full = dict(zip(NAME_KEYS, row or (None,) * len(NAME_KEYS)))
        return {k: full[k] for k in keys}

    def _write_area_name(self, area, fields):
        """All of NAME_KEYS; a name of None takes the row out."""
        if fields["name"] is None:
            self._db.execute("delete from area_names where area=?", (area,))
        else:
            self._db.execute("insert or replace into area_names(area, name, lat, lon, near) values(?,?,?,?,?)",
                             (area, *(fields[k] for k in NAME_KEYS)))

    # -- people --

    def suggest_name(self, account, body, ip=""):
        """Store a suggestion. A second one of this account for the same place takes the place of the first."""
        if not isinstance(body, dict):
            raise StoreError(400, "bad_request")
        area = body.get("area")
        if not isinstance(area, str) or not AREA_ID.fullmatch(area):
            raise StoreError(400, "bad_place")
        lat, lon = _degrees(body.get("lat"), 90), _degrees(body.get("lon"), 180)
        near = _line(body.get("near"), 1, NEAR_MAX, "bad_place")
        name = clean_name(body.get("name"))
        with self._lock:
            if self._db.execute("select 1 from area_names where area=?", (area,)).fetchone():
                raise StoreError(409, "already_named")
            ip_key = self._hmac(b"ip:", ip)
            limited = not self.role_of(account)
            if limited and (self._count("name_account", account) >= NAMES_PER_ACCOUNT
                            or self._count("name_ip", ip_key) >= NAMES_PER_IP):
                raise StoreError(429, "name_limit")
            (others,) = self._db.execute("select count(*) from name_ideas where not (account=? and area=?)",
                                         (account, area)).fetchone()
            if others >= NAMES_WAITING:
                raise StoreError(503, "names_full")
            with self._db:
                self._purge_old_limits()
                self._db.execute("insert or replace into name_ideas(account, area, name, lat, lon, near, added) "
                                 "values(?,?,?,?,?,?,?)", (account, area, name, lat, lon, near, self._today()))
                if limited:
                    self._bump("name_account", account)
                    self._bump("name_ip", ip_key)

    # -- the owner --

    def names_view(self):
        """`names`: what waits, the oldest first. `named`: what was approved, the newest first."""
        with self._lock:
            return {
                "names": [dict(zip(("id", "area", *NAME_KEYS, "added"), r)) for r in self._db.execute(
                    "select id, area, name, lat, lon, near, added from name_ideas order by id")],
                "named": [dict(zip(("area", *NAME_KEYS), r)) for r in self._db.execute(
                    "select area, name, lat, lon, near from area_names order by rowid desc")]}

    def approve_name(self, account, idea, name=None):
        """The suggestion, or the owner's own wording of it, becomes the place's name. The others for it go."""
        with self._lock:
            row = self._idea(idea)
            area, fields = row[0], dict(zip(NAME_KEYS, row[1:]))
            if name is not None:
                fields["name"] = clean_name(name)

            def apply():
                self._write_area_name(area, fields)
                self._db.execute("delete from name_ideas where area=?", (area,))
            self._act(account, "name", "area_name", area, NAME_KEYS, apply)

    def reject_name(self, account, idea):
        with self._lock:
            area = self._idea(idea)[0]
            with self._db:
                self._db.execute("delete from name_ideas where id=?", (idea,))
            self.log_note(account, "reject_name", "area_name", area)

    def take_back_name(self, account, area):
        with self._lock:
            if not isinstance(area, str) or self._read_area_name(area, ("name",))["name"] is None:
                raise StoreError(404, "not_found")
            blank = dict.fromkeys(NAME_KEYS)
            self._act(account, "unname", "area_name", area, NAME_KEYS, lambda: self._write_area_name(area, blank))

    def _idea(self, idea):
        row = self._db.execute("select area, name, lat, lon, near from name_ideas where id=?",
                               (idea,)).fetchone() if type(idea) is int else None
        if row is None:
            raise StoreError(404, "not_found")
        return row

    # -- the map build --

    def _export_names(self):
        with self._lock:
            return [dict(zip(("area", "name", "lat", "lon"), r)) for r in self._db.execute(
                "select area, name, lat, lon from area_names order by area")]
