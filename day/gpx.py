"""Safe GPX parsing for "add your day".

`parse_gpx(data)` returns segments of `(lat, lon, ele, unix_time)` and never reads a file or
the network: any DOCTYPE or entity is refused before and by the parser (expat handlers, as defusedxml does). Only
`trkpt` `lat`/`lon` and the `ele` and `time` children are read; names, extensions,
waypoints, routes and metadata are ignored.
"""
import math
import re
from calendar import timegm
from datetime import datetime, timezone
from xml.parsers import expat

MAX_BYTES = 5 * 1024 * 1024
MAX_POINTS = 200_000
MAX_SEGMENTS = 50
# A parsed tree costs about 100 bytes per element, whatever the body size: refuse a body with more
# elements than any real 5 MB GPX has (about 0.5 million tags) before the parser builds the tree.
MAX_ELEMENTS = 600_000
MAX_DEPTH = 64  # real GPX nests about 8 deep
# From one "<" to the next: the parser holds a whole tag with all its attributes in memory at once.
LONG_TAG = re.compile(rb"<[^<]{500000}")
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


def _read(data):
    """Stream the document through expat and keep only what is needed: (segment count, point count, raw
    segments of (lat, lon, ele, time), None for an unreadable value). No tree is built, so memory does not
    grow with the number, names, attributes or text of elements; nesting deeper than MAX_DEPTH is
    refused. Like defusedxml, any DOCTYPE, entity declaration or external reference is refused (and the
    caller has refused a byte-level "<!doctype" already)."""
    seg_count = point_count = 0
    raw_segs = []
    st = {"seg": None, "cur": None, "pdepth": 0, "text": None, "key": 0}
    names = []

    def forbidden(*_a):
        raise GpxError("doctype")

    def start(tag, attrs):
        name = _local(tag)
        if not names and name != "gpx":
            raise GpxError("not_gpx")
        names.append(name)
        depth = len(names)
        if depth > MAX_DEPTH:
            raise GpxError("not_gpx")
        st["text"] = None
        cur = st["cur"]
        if cur is not None:
            if depth == st["pdepth"] + 1 and name in ("ele", "time"):
                st["text"], st["key"] = [], (2 if name == "ele" else 3)
            return
        if name == "trkseg":
            nonlocal seg_count
            seg_count += 1
            seg = [] if seg_count <= MAX_SEGMENTS else None
            st["seg"] = seg
            if seg is not None:
                raw_segs.append(seg)
        elif name == "trkpt" and depth >= 2 and names[-2] == "trkseg":
            lat = lon = None
            for i in range(0, len(attrs) - 1, 2):  # ordered_attributes: [name, value, name, value, ...]
                if attrs[i] == "lat" and lat is None:
                    lat = _number(attrs[i + 1])
                elif attrs[i] == "lon" and lon is None:
                    lon = _number(attrs[i + 1])
            st["cur"], st["pdepth"] = [lat, lon, None, None], depth

    def chars(text):
        buf = st["text"]
        if buf is not None:
            buf.append(text)
            if sum(map(len, buf)) > 256:  # no ele or time is this long
                buf[:] = ["x" * 257]

    def end(tag):
        nonlocal point_count
        name = names.pop()
        cur = st["cur"]
        if cur is None:
            return
        buf = st["text"]
        if buf is not None and len(names) == st["pdepth"]:  # an ele or time of this point just ended
            text = "".join(buf)
            if st["key"] == 2 and cur[2] is None:
                cur[2] = _number(text.strip())
            elif st["key"] == 3 and cur[3] is None:
                cur[3] = _parse_time(text)
        st["text"] = None
        if name == "trkpt" and len(names) == st["pdepth"] - 1:
            point_count += 1
            if st["seg"] is not None and point_count <= MAX_POINTS:
                st["seg"].append(tuple(cur))
            st["cur"] = None

    parser = expat.ParserCreate(None, "}")
    parser.ordered_attributes = True
    parser.StartElementHandler, parser.EndElementHandler, parser.CharacterDataHandler = start, end, chars
    parser.StartDoctypeDeclHandler = parser.EntityDeclHandler = parser.UnparsedEntityDeclHandler = forbidden
    parser.ExternalEntityRefHandler = forbidden
    parser.SetParamEntityParsing(expat.XML_PARAM_ENTITY_PARSING_NEVER)
    try:
        for i in range(0, len(data), 65536):
            parser.Parse(data[i:i + 65536], False)
            parser.intern.clear()  # pyexpat keeps every distinct name it has seen; we never need them again
        parser.Parse(b"", True)
    except GpxError:
        raise
    except Exception:  # malformed XML and the like
        raise GpxError("not_gpx") from None
    return seg_count, point_count, raw_segs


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
    if LONG_TAG.search(data):
        raise GpxError("not_gpx")
    seg_count, point_count, raw_segs = _read(data)
    if seg_count > MAX_SEGMENTS:
        raise GpxError("too_many_segments")
    if point_count > MAX_POINTS:
        raise GpxError("too_many_points")

    segments, untimed, no_height = [], False, 0
    for elems in raw_segs:
        points, usable = [], True
        for lat, lon, ele, t in elems:
            if (lat is None or lon is None or not -90.0 <= lat <= 90.0 or not -180.0 <= lon <= 180.0
                    or (ele is not None and not ELE_MIN <= ele <= ELE_MAX)):
                raise GpxError("bad_point")
            if ele is None:  # a watch leaves one out now and then: the point is dropped
                no_height += 1
                continue
            if t is None:
                usable = False
            else:
                points.append((lat, lon, ele, t))
        if not elems:
            continue
        if not usable:
            untimed = True
            continue
        if not points:
            continue
        points.sort(key=lambda p: p[3])  # stable: of equal times the first in file order stays
        kept = []
        for p in points:
            if not kept or p[3] != kept[-1][3]:
                kept.append(p)
        segments.append(kept)
    if no_height * 20 > point_count:  # more than one in twenty: the file has no usable heights
        raise GpxError("bad_point")
    if not segments:
        raise GpxError("no_time" if untimed else "not_gpx")
    return segments


def first_day(segments):
    """The UTC day (YYYY-MM-DD) of the earliest time in `parse_gpx`'s segments; as firstDate in the app."""
    return datetime.fromtimestamp(min(p[3] for seg in segments for p in seg), timezone.utc).strftime("%Y-%m-%d")


PLAIN_HEAD = b'<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="siterkep.hu" xmlns="http://www.topografix.com/GPX/1/1"><trk>'


def _short(v):
    text = repr(v)
    return text[:-2] if text.endswith(".0") else text


def _time_text(t):
    """ISO 8601 that `_parse_time` reads back as exactly `t`."""
    whole = math.floor(t)
    text = datetime.fromtimestamp(whole, timezone.utc).strftime("%Y-%m-%dT%H:%M:%S")
    if t != whole:
        tries = (f"{t - whole:.{n}f}"[1:] for n in (1, 2, 3, 6, 9))  # the last one is all the digits it has
        text += next((f for f in tries if whole + float(f) == t), f"{t - whole:.52f}"[1:].rstrip("0"))
    return text + "Z"


def plain_gpx(segments):
    """What `parse_gpx` read, as a GPX file with nothing else in it: no name, note, author, pulse or device.
    `parse_gpx` reads the same segments from it."""
    out = [PLAIN_HEAD]
    for seg in segments:
        out.append(b"<trkseg>")
        out.extend(f'<trkpt lat="{_short(lat)}" lon="{_short(lon)}"><ele>{_short(ele)}</ele><time>{_time_text(t)}</time></trkpt>'.encode()
                   for lat, lon, ele, t in seg)
        out.append(b"</trkseg>")
    out.append(b"</trk></gpx>\n")
    return b"".join(out)


def parse_points(data):
    """The lenient reader for archive files: segments of `(lat, lon, ele or None, time or None)` in document
    order, nothing sorted or de-duplicated, so a point's index is its place in the file. A point without a
    usable lat/lon is skipped; a missing or out-of-range `ele` or an unreadable `time` becomes None. Same
    size, DOCTYPE and element limits as `parse_gpx`. GpxError(not_gpx) when no point can be read."""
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
    if LONG_TAG.search(data):
        raise GpxError("not_gpx")
    seg_count, point_count, raw_segs = _read(data)
    if seg_count > MAX_SEGMENTS:
        raise GpxError("too_many_segments")
    if point_count > MAX_POINTS:
        raise GpxError("too_many_points")
    segments = []
    for elems in raw_segs:
        seg = []
        for lat, lon, ele, t in elems:
            if lat is None or lon is None or not -90.0 <= lat <= 90.0 or not -180.0 <= lon <= 180.0:
                continue
            if ele is not None and not ELE_MIN <= ele <= ELE_MAX:
                ele = None
            seg.append((lat, lon, ele, t))
        if seg:
            segments.append(seg)
    if not segments:
        raise GpxError("not_gpx")
    return segments
