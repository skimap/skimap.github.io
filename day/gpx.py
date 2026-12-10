"""Safe GPX parsing for "add your day".

`parse_gpx(data)` returns segments of `(lat, lon, ele, unix_time)` and never reads a file or
the network: any DOCTYPE or entity is refused before and by the parser (defusedxml). Only
`trkpt` `lat`/`lon` and the `ele` and `time` children are read; names, extensions,
waypoints, routes and metadata are ignored.
"""
import math
import re
from calendar import timegm
from datetime import datetime

import defusedxml.ElementTree as DET
from defusedxml import DefusedXmlException

MAX_BYTES = 5 * 1024 * 1024
MAX_POINTS = 200_000
MAX_SEGMENTS = 50
# A parsed tree costs about 100 bytes per element, whatever the body size: refuse a body with more
# elements than any real 5 MB GPX has (about 0.5 million tags) before the parser builds the tree.
MAX_ELEMENTS = 600_000
MIN_YEAR, MAX_YEAR = 1990, 2100
MAX_OFFSET_H = 14
ELE_MIN, ELE_MAX = -500.0, 9000.0

_TIME = re.compile(r"^(\d{4})-(\d{2})-(\d{2})[Tt ](\d{2}):(\d{2}):(\d{2})(\.\d+)?([Zz]|[+-]\d{2}:?\d{2})?$", re.ASCII)


_YEAR_MIN_T = float(timegm((MIN_YEAR, 1, 1, 0, 0, 0)))
_YEAR_MAX_T = float(timegm((MAX_YEAR + 1, 1, 1, 0, 0, 0)))


class GpxError(Exception):
    """code: too_large | not_gpx | doctype | too_many_points | too_many_segments | bad_point | no_time"""

    def __init__(self, code):
        super().__init__(code)
        self.code = code


def _local(tag):
    if not isinstance(tag, str):  # comments and processing instructions
        return ""
    return tag.rsplit("}", 1)[-1]


def _parse_time(text):
    """ISO 8601 with Z, an offset or none (taken as UTC), optional fraction. None when invalid."""
    m = _TIME.match((text or "").strip())
    if not m:
        return None
    y, mo, d, h, mi, s = (int(m.group(i)) for i in range(1, 7))
    if not MIN_YEAR - 1 <= y <= MAX_YEAR + 1:
        return None
    try:
        datetime(y, mo, d, h, mi, s)
    except ValueError:
        return None
    t = float(timegm((y, mo, d, h, mi, s)))
    if m.group(7):
        t += float(m.group(7))
    zone = m.group(8)
    if zone and zone not in ("Z", "z"):
        sign = 1 if zone[0] == "+" else -1
        digits = zone[1:].replace(":", "")
        oh, om = int(digits[:2]), int(digits[2:])
        if oh > MAX_OFFSET_H or om > 59:
            return None
        t -= sign * (oh * 3600 + om * 60)
    if not _YEAR_MIN_T <= t < _YEAR_MAX_T:  # the UTC year, after the offset
        return None
    return t


def _number(text):
    if not isinstance(text, str) or not text.isascii():
        return None
    try:
        v = float(text)
    except (TypeError, ValueError):
        return None
    return v if math.isfinite(v) else None


def parse_gpx(data):
    if len(data) > MAX_BYTES:
        raise GpxError("too_large")
    try:
        data.decode("utf-8")
    except UnicodeDecodeError:
        raise GpxError("not_gpx") from None
    if data.count(b"<") > MAX_ELEMENTS:
        raise GpxError("too_many_points")
    if re.search(rb"<!doctype", data, re.IGNORECASE):
        raise GpxError("doctype")
    try:
        root = DET.fromstring(data, forbid_dtd=True, forbid_entities=True, forbid_external=True)
    except DefusedXmlException:
        raise GpxError("doctype") from None
    except Exception:  # malformed XML, RecursionError and the like
        raise GpxError("not_gpx") from None
    if _local(root.tag) != "gpx":
        raise GpxError("not_gpx")

    seg_elems = [e for e in root.iter() if _local(e.tag) == "trkseg"]
    if len(seg_elems) > MAX_SEGMENTS:
        raise GpxError("too_many_segments")
    pt_lists = [[c for c in seg if _local(c.tag) == "trkpt"] for seg in seg_elems]
    if sum(len(p) for p in pt_lists) > MAX_POINTS:
        raise GpxError("too_many_points")

    segments, untimed = [], False
    for elems in pt_lists:
        points, usable = [], True
        for e in elems:
            lat, lon = _number(e.get("lat")), _number(e.get("lon"))
            ele = None
            t = None
            for c in e:
                name = _local(c.tag)
                if name == "ele" and ele is None:
                    ele = _number((c.text or "").strip())
                elif name == "time" and t is None:
                    t = _parse_time(c.text)
            if (lat is None or lon is None or ele is None or not -90.0 <= lat <= 90.0
                    or not -180.0 <= lon <= 180.0 or not ELE_MIN <= ele <= ELE_MAX):
                raise GpxError("bad_point")
            if t is None:
                usable = False
            else:
                points.append((lat, lon, ele, t))
        if not elems:
            continue
        if not usable:
            untimed = True
            continue
        points.sort(key=lambda p: p[3])  # stable: of equal times the first in file order stays
        kept = []
        for p in points:
            if not kept or p[3] != kept[-1][3]:
                kept.append(p)
        segments.append(kept)
    if not segments:
        raise GpxError("no_time" if untimed else "not_gpx")
    return segments
