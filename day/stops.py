"""The stops of a ski day: waits for a lift, hut visits, waits for others. Only for the person whose day it is.

A stop is a place not left by more than STAY_M for a minute, in the whole recording (the day server keeps it with its
times). What it was is told from the place, the length and what follows:

- hut: from HUT_S on within AT_HUT_M of a hut or bar, from LONG_S on within FAR_HUT_M of one (its terrace, the skis
  left beside the slope). Beyond AT_HUT_M a long queue is not one: at a station nearer than the hut, the ride right
  after it, and the phone wrote points for most of it. Within AT_HUT_M the two cannot be told apart: a hut.
  A shorter stop, down to SHORT_S, within AT_HUT_M of a hut, bar or toilet that is nearer than any lift station: a
  coffee or the toilet;
- lift: at a lift station, and within RISE_S the ride has begun;
- wait (for others): up to WAIT_S, on a slope or at a lift;
- other: the rest.

The person can say what a stop was (`corrected`): that is kept beside the estimate, which stays known.

The numbers come from 52 stops one person judged (experiments/stays/README.md); the short hut visit from one of them.
"""
import bisect
import gzip
import json
import math
from pathlib import Path
from statistics import median

from .clean import _dist, _remove_jumps
from .gpx import parse_gpx
from .slopes import M_PER_DEG, SLOPES_FILE, UNIT, _numbers, cell_of, in_cell

VERSION = 3  # raise it when a rule changes: a stored answer of another version is worked out again
KINDS = ("lift", "hut", "toilet", "wait", "other")
STAY_M, STAY_S = 35, 60
JOIN_S, JOIN_M = 60, 80  # a queue moves on: two stays this near are one
SAME_HUT_S = 300  # from the terrace to the skis and back: one visit
HOLE_S, HOLE_M = 300, 250  # a hole in the recording that ends elsewhere cuts the day; one that ends here is a stay
STEP = 15
AT_STATION_M, RISE_M, RISE_S = 70, 20, 150
AT_HUT_M, FAR_HUT_M = 50, 150
SHORT_S, HUT_S, LONG_S = 240, 600, 900
ASLEEP = .5  # one hole this much of a stop: where the person was meanwhile is not known
WAIT_S = 600
END_S = 300  # after the last lift: still the ski day, not the way home
MAX_S = 5 * 3600  # longer is a night, or a recording left on
HUTS_FILE = Path(__file__).with_name("huts.tsv.gz")  # the same file as tools/huts.tsv.gz, which is not on the server


class Places:
    """The lift stations, slopes and huts around one day."""

    def __init__(self, points):
        lat = [p[0] for p in points]
        lon = [p[1] for p in points]
        south, north, west, east = min(lat) - .01, max(lat) + .01, min(lon) - .02, max(lon) + .02
        self.huts, self.toilets = [], []  # (lat, lon, name)
        with gzip.open(HUTS_FILE, "rt", encoding="utf-8") as f:
            for line in f:
                y, x, kind, name = line.rstrip("\n").split("\t")
                y, x = float(y), float(x)
                if south <= y <= north and west <= x <= east:
                    (self.toilets if kind == "t" else self.huts).append((y, x, name))
        head, _, self._body = SLOPES_FILE.read_bytes().partition(b"\n")
        self._cells, self._stations = json.loads(head)["cells"], {}

    def _cell(self, p):
        at, size = self._cells.get(cell_of(p[0], p[1]), (0, 0))
        return self._body[at:at + size]

    def stations(self, p):
        cell = cell_of(p[0], p[1])
        if cell not in self._stations:
            data, out, last = self._cell(p), [], [0, 0]
            numbers = _numbers(data)
            for _ in range(next(numbers, 0)):
                for k in (0, 1):
                    d = next(numbers)
                    last[k] += d >> 1 if d & 1 == 0 else -(d + 1 >> 1)
                out.append((last[0] * UNIT, last[1] * UNIT))
            self._stations[cell] = out
        return self._stations[cell]

    def on_slope(self, p):
        data = self._cell(p)
        return bool(data) and in_cell(data, p[0], p[1])

    @staticmethod
    def nearest(p, places):
        """(metres, place) of the nearest one."""
        k = math.cos(math.radians(p[0]))
        return min(((math.hypot(q[0] - p[0], (q[1] - p[1]) * k) * M_PER_DEG, q) for q in places),
                   key=lambda f: f[0], default=(math.inf, None))


def _pieces(segments):
    """The day's points in order of time, cut at holes that end somewhere else."""
    pts = sorted((p for s in segments if s for q in _remove_jumps(s)[0] for p in q), key=lambda p: p[3])
    out = [[]]
    for p in pts:
        last = out[-1][-1] if out[-1] else None
        if last and p[3] <= last[3]:
            continue
        if last and p[3] - last[3] > HOLE_S and _dist(last, p) > HOLE_M:
            out.append([])
        out[-1].append(p)
    return [p for p in out if len(p) > 1]


def _stays(a):
    """[(first, last)] point numbers of the places not left for a minute."""
    out, i = [], 0
    while i < len(a):
        y, x, n, j = a[i][0], a[i][1], 1, i
        while j + 1 < len(a) and _dist((y / n, x / n), a[j + 1]) <= STAY_M:
            j += 1
            y, x, n = y + a[j][0], x + a[j][1], n + 1
        if a[j][3] - a[i][3] < STAY_S:
            i += 1
            continue
        here = (y / n, x / n)
        if out and a[i][3] - a[out[-1][1]][3] <= JOIN_S and _dist(out[-1][2], here) <= JOIN_M:
            out[-1] = (out[-1][0], j, here)
        else:
            out.append((i, j, here))
        i = j + 1
    return [(i, j) for i, j, _ in out]


def _at(a, times, t):
    """Where the person was at time t, on the straight line between two points."""
    j = min(max(bisect.bisect_right(times, t), 1), len(a) - 1)
    p, q = a[j - 1], a[j]
    f = min(1.0, max(0.0, (t - p[3]) / (q[3] - p[3])))
    return p[0] + f * (q[0] - p[0]), p[1] + f * (q[1] - p[1])


def _kind(here, seconds, rises, asleep, places):
    """(kind, name of the hut near it, whatever the kind)"""
    hut, h = places.nearest(here, places.huts)
    name = h[2] if hut <= FAR_HUT_M else ""
    station = places.nearest(here, places.stations(here))[0]
    queue = rises and not asleep and station <= AT_STATION_M and station < hut
    if hut <= AT_HUT_M and seconds >= HUT_S or hut <= FAR_HUT_M and seconds >= LONG_S and not queue:
        return "hut", name
    toilet = places.nearest(here, places.toilets)[0]
    if SHORT_S <= seconds < LONG_S and min(hut, toilet) <= AT_HUT_M and min(hut, toilet) < station:
        return "hut" if hut <= AT_HUT_M else "toilet", name
    if rises and station <= AT_STATION_M:
        return "lift", name
    return "wait" if seconds <= WAIT_S and places.on_slope(here) else "other", name


def timed_stops(segments):
    """[[kind, name, start, end, (lat, lon)]] in order; segments as parse_gpx gives them."""
    pieces = _pieces(segments)
    if not pieces:
        return []
    places = Places([p for piece in pieces for p in piece])
    found, passed = [], []
    for a in pieces:
        times = [p[3] for p in a]
        for t in range(int(times[0]), int(times[-1]) + 1, STEP):
            p = _at(a, times, t)
            if places.nearest(p, places.stations(p))[0] <= AT_STATION_M:
                passed.append(t)
        for i, j in _stays(a):
            start, end = times[i], times[j]
            if end - start > MAX_S:
                continue
            # the middle of its time, not of its points: a phone writes none during a lunch
            track = [_at(a, times, start + k) for k in range(0, int(end - start) + 1, STEP)]
            here = median(p[0] for p in track), median(p[1] for p in track)
            later = min(bisect.bisect_left(times, end + RISE_S), len(a) - 1)
            asleep = max(times[k + 1] - times[k] for k in range(i, j)) >= ASLEEP * (end - start)
            kind, name = _kind(here, end - start, a[later][2] - a[j][2] >= RISE_M, asleep, places)
            found.append([kind, name, start, end, here])
    if not passed:
        return []
    out = []
    for kind, name, start, end, here in found:
        if end < passed[0] - END_S or start > passed[-1] + END_S:
            continue  # the way there or home
        if out and kind == "hut" and out[-1][:2] == [kind, name] and start - out[-1][3] <= SAME_HUT_S:
            if end - start > longest:
                out[-1][4], longest = here, end - start
            out[-1][3] = end
        else:
            out.append([kind, name, start, end, here])
            longest = end - start
    return out


def stops_of(gpx):
    """[{"kind": one of KINDS, "s": seconds, "at": its start in seconds since 1970, "p": [lat, lon], "name": of the hut near
    it, when known}] in order."""
    return [{"kind": kind, "s": round(end - start), "at": round(start), "p": [round(here[0], 5), round(here[1], 5)],
             **({"name": name} if name else {})}
            for kind, name, start, end, here in timed_stops(parse_gpx(gpx))]


def overlap(stop, fix):
    """How many seconds of the stop the correction [start, end, kind] was made for."""
    return max(0, min(fix[1], stop["at"] + stop["s"]) - max(fix[0], stop["at"]))


def corrected(stops, fixes):
    """The stops as the person corrected them, `was` the estimate's kind. Newer rules may see a stop begin or end elsewhere,
    or as two: a correction holds for what it covers at least half of."""
    out = []
    for stop in stops:
        fix = max(fixes, key=lambda f: overlap(stop, f), default=None)
        if fix and 2 * overlap(stop, fix) >= stop["s"] and fix[2] != stop["kind"]:
            stop = {**stop, "kind": fix[2], "was": stop["kind"]}
        out.append(stop)
    return out
