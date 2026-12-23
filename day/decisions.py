"""Slope section decisions: what an editor says about a drawn section of the map (accept it, hide it,
name its run, sign it, grade it). The nightly build applies them; the day server only stores them.

A mixin of DayStore. A decision with no verdict left stays stored with `active = 0` so Undo and the
log keep working; `decisions_list` and the export carry active ones only.
"""
import json
import re
import secrets
import unicodedata

from .consts import SEGMENT_TARGET, clean_text
from .errors import StoreError

SHAPE_TYPES = ("Polygon", "MultiPolygon")
SHAPE_POSITIONS_MAX = 2000
RUN_MAX = 80
VERSION = re.compile(r"[A-Za-z0-9_-]{1,40}")
LEVELS = (0, 1, 2)
HIDDEN_VERSIONS = 20  # phones still on an older map need the ids of theirs
KEEP = ("shape", "resort", "seg", "version")  # an update that omits them keeps the stored value
LOG_KEYS = ("shape", "resort", "seg", "version", "accept", "hide", "run", "signed", "grade", "active")
COLS = "id, shape, resort, seg, version, accept, hide, run, signed, grade, active, changed"


def _bad():
    return StoreError(400, "bad_decision")


def _position(p):
    if not isinstance(p, (list, tuple)) or len(p) < 2:
        raise _bad()
    lon, lat = p[0], p[1]
    if type(lon) not in (int, float) or type(lat) not in (int, float):
        raise _bad()
    if not (-180 <= lon <= 180 and -90 <= lat <= 90):  # also false for nan; ints of any size compare fine
        raise _bad()


def _ring(ring, room):
    """Validate one ring that may have at most `room` positions; -> its length."""
    if not isinstance(ring, list) or not 4 <= len(ring) <= room:
        raise _bad()
    for p in ring:
        _position(p)
    if list(ring[0][:2]) != list(ring[-1][:2]):
        raise _bad()
    return len(ring)


def _shape(shape):
    """The geometry as given when it is a closed polygon or multipolygon within bounds, else 400."""
    if not isinstance(shape, dict) or shape.get("type") not in SHAPE_TYPES:
        raise _bad()
    coords = shape.get("coordinates")
    if not isinstance(coords, list):
        raise _bad()
    polygons = [coords] if shape["type"] == "Polygon" else coords
    if shape["type"] == "MultiPolygon" and not polygons:
        raise _bad()
    total = 0
    for poly in polygons:
        if not isinstance(poly, list) or not poly:
            raise _bad()
        for ring in poly:
            total += _ring(ring, SHAPE_POSITIONS_MAX - total)
    return {"type": shape["type"], "coordinates": coords}


def _optional(value, check):
    return None if value is None else check(value)


def _resort(value):
    try:
        return clean_text(value)
    except StoreError:
        raise _bad() from None


def _seg(value):
    if not isinstance(value, str) or not SEGMENT_TARGET.fullmatch(value):
        raise _bad()
    return value


def _version(value):
    if not isinstance(value, str) or not VERSION.fullmatch(value):
        raise _bad()
    return value


def _run(value):
    if (not isinstance(value, str) or not 1 <= len(value) <= RUN_MAX
            or any(unicodedata.category(c) == "Cc" for c in value)):
        raise _bad()
    return value


def _level(value):
    if value is not None and (type(value) is not int or value not in LEVELS):
        raise _bad()
    return value


def _flag(value):
    if type(value) is not bool:
        raise _bad()
    return value


class DecisionsMixin:
    # -- reading and writing fields (for _act and Undo) --

    def _read_decision(self, target, keys):
        """The fields of a decision; an id not stored yet reads as an inactive blank, so undoing a
        creation deactivates it."""
        row = self._db.execute(f"select {COLS} from decisions where id=?", (target,)).fetchone() \
            if isinstance(target, str) else None
        if row is None:
            return {k: (False if k in ("accept", "hide", "active") else None) for k in keys}
        full = self._decision_of(row)
        return {k: full[k] for k in keys}

    def _write_decision(self, target, fields):
        """Put fields back. A shape of None (the blank before a creation) leaves the stored one: the
        column is not null."""
        cols = {k: v for k, v in fields.items() if k in LOG_KEYS and not (k == "shape" and v is None)}
        if not cols:
            return
        args = []
        for k, v in cols.items():
            args.append(json.dumps(v, separators=(",", ":")) if k == "shape"
                        else int(v) if k in ("accept", "hide", "active") else v)
        self._db.execute("update decisions set " + ", ".join(f"{k}=?" for k in cols) + ", changed=? where id=?",
                         args + [self._now(), target])

    @staticmethod
    def _decision_of(r):
        (did, shape, resort, seg, version, accept, hide, run, signed, grade, active, changed) = r
        return {"id": did, "shape": json.loads(shape), "resort": resort, "seg": seg, "version": version,
                "accept": bool(accept), "hide": bool(hide), "run": run, "signed": signed, "grade": grade,
                "active": bool(active), "changed": changed}

    # -- the API --

    def decisions_list(self):
        with self._lock:
            return [self._decision_of(r) for r in self._db.execute(
                f"select {COLS} from decisions where active=1 order by rowid")]

    def hidden_segments(self):
        """For the public hidden list: {map version: segment ids} of the active hides, the newest versions
        only (a version starts with its build time). Ids differ between builds, hence by version; nothing
        else about a decision is public."""
        with self._lock:
            rows = self._db.execute("select distinct version, seg from decisions where active=1 and hide=1 "
                                    "and seg is not null and version is not null "
                                    "order by version desc, seg").fetchall()
        out = {}
        for version, seg in rows:
            if version in out or len(out) < HIDDEN_VERSIONS:
                out.setdefault(version, []).append(seg)
        return out

    def decide(self, account, body):
        """Create a decision, or replace the verdict of an existing one (`id`). The verdict (accept,
        hide, run, signed, grade) is taken as sent, omitted meaning off; shape, resort, seg and version
        keep their stored values when omitted. -> the decision row."""
        if not isinstance(body, dict):
            raise _bad()
        did = body.get("id")
        if did is not None and not isinstance(did, str):
            raise _bad()
        with self._lock:
            stored = None
            if did is not None:
                row = self._db.execute(f"select {COLS} from decisions where id=?", (did,)).fetchone()
                if row is None:
                    raise StoreError(404, "not_found")
                stored = self._decision_of(row)
            elif "shape" not in body:
                raise _bad()
            new = {}
            for k, check in (("shape", _shape), ("resort", lambda v: _optional(v, _resort)),
                             ("seg", lambda v: _optional(v, _seg)), ("version", lambda v: _optional(v, _version))):
                if k in body:
                    new[k] = check(body[k])
                else:
                    new[k] = stored[k] if stored else None
            accept, hide = _flag(body.get("accept", False)), _flag(body.get("hide", False))
            run = _optional(body.get("run"), _run)
            signed, grade = _level(body.get("signed")), _level(body.get("grade"))
            if accept and hide or (signed is not None and run is None):
                raise _bad()
            new.update(accept=accept, hide=hide, run=run, signed=signed, grade=grade,
                       active=bool(accept or hide or run is not None or signed is not None or grade is not None))
            if did is None:
                did = "d-" + secrets.token_urlsafe(12)

                def apply():
                    self._db.execute(
                        "insert into decisions(id, shape, added) values(?,?,?)",
                        (did, json.dumps(new["shape"], separators=(",", ":")), self._today()))
                    self._write_decision(did, new)
            else:
                def apply():
                    self._write_decision(did, new)
            log = self._act(account, "decide", "decision", did, LOG_KEYS, apply)
            row = self._decision_of(self._db.execute(f"select {COLS} from decisions where id=?", (did,)).fetchone())
            return {**row, "log": log}
