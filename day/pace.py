"""How fast a person skis, compared with the times the route planner gives everybody.

A day's runs are laid on the slopes of the published route files (tools/routes.py): for every slope skied from end to
end, the seconds it took and the seconds the planner says. Kept per upload in four bands of steepness, for its own
account only: it is in no export, and the map build never sees it. The app multiplies the times of the slopes with the
four factors (frontend/src/day/pace.ts). Lifts, queues and lunch are in no run, so they do not count.
"""
from __future__ import annotations

import math
import re
import sys
import time
from bisect import bisect_right

BANDS = (15, 25, 40)  # % typical grade between the four bands; the same in frontend/src/day/pace.ts
DAYS_NEEDED = 2  # one day alone made a slow skier's times worse
DAY_MIN_M = 1000  # a day with less on known slopes says nothing
PULL_S = 1800  # the shared speed counts like this many seconds of skiing
FACTOR_MIN, FACTOR_MAX = 0.3, 3.0
KMH_MIN_M = 500  # a speed is shown for a band with at least this much skied

NEAR_M = 30.0  # a slope is skied where the track is this close...
NEAR_SHARE = 0.95  # ...along this share of it, and at both ends
SAMPLE_M, TRACK_STEP_M = 20.0, 10.0
EDGE_MIN_M = 80.0
PAUSE_SPEED, PAUSE_HALF_S, PAUSE_FREE_S = 0.7, 10, 60  # slower than this over 20 s is a pause; it counts for a minute
M_PER_DEG = 6371008.8 * math.pi / 180
SKI = 1

AREA_PAD_M = 500
MAX_ROUTES = 15 * 1024 * 1024  # bytes of one route file; read, it takes ten times this, and the server has 256 MB
TICK_S = 30  # work at most this long at a time: the server answers people meanwhile
LOOK_EVERY = 12  # ticks between two looks at the published speeds while no day waits
AREAS_KEPT = 6  # route files of areas held at once
HASH_RE = re.compile(r"[0-9A-Za-z_-]{4,64}")


def band(grade) -> int:
    return sum(grade is not None and grade >= b for b in BANDS)


class Slopes:
    """The ski edges of one route file, findable by place."""

    CELL = 0.01  # degrees

    def __init__(self, doc):
        """Raises (ValueError, TypeError, KeyError, IndexError) for anything but a format 2 route file."""
        if doc["format"] != 2:
            raise ValueError("format")
        self.edges, self.cells = [], {}
        for e in doc["edges"]:
            if e[2] != SKI or e[7] < 0 or not e[3] > 0:
                continue
            line = doc["geoms"][e[7]]
            k = math.cos(math.radians(line[0][1]))
            length = sum(math.hypot((b[0] - a[0]) * k, b[1] - a[1]) for a, b in zip(line, line[1:])) * M_PER_DEG
            if length < EDGE_MIN_M:
                continue
            cell = (int(line[0][0] // self.CELL), int(line[0][1] // self.CELL))
            self.cells.setdefault(cell, []).append(len(self.edges))
            self.edges.append((line, length, float(e[3]), band(e[4])))

    def starting_in(self, west, south, east, north):
        c = self.CELL
        for x in range(int(west // c), int(east // c) + 1):
            for y in range(int(south // c), int(north // c) + 1):
                for i in self.cells.get((x, y), ()):
                    yield self.edges[i]


def _spaced(xs, ys, step):
    """Points every `step` metres along a line, its two ends included."""
    cum = [0.0]
    for i in range(1, len(xs)):
        cum.append(cum[-1] + math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]))
    total, n = cum[-1], max(2, int(cum[-1] // step))
    out, i = [], 1
    for j in range(n + 1):
        d = total * j / n
        while i < len(cum) - 1 and cum[i] < d:
            i += 1
        span = cum[i] - cum[i - 1]
        u = min(1.0, (d - cum[i - 1]) / span) if span > 0 else 0.0
        out.append((xs[i - 1] + u * (xs[i] - xs[i - 1]), ys[i - 1] + u * (ys[i] - ys[i - 1]), d, i, u))
    return out


def _pauses(ts, cum):
    """[(from, to)] in seconds where the skier stood."""
    def upto(t):
        i = min(max(bisect_right(ts, t), 1), len(ts) - 1)
        span = ts[i] - ts[i - 1]
        return cum[i - 1] + (min(1.0, max(0.0, (t - ts[i - 1]) / span)) if span > 0 else 1.0) * (cum[i] - cum[i - 1])

    times = [ts[0]]
    for t in ts[1:]:  # a recorder may sleep while its owner stands still
        n = max(1, int((t - times[-1]) // PAUSE_HALF_S))
        times += [times[-1] + (t - times[-1]) * i / n for i in range(1, n)] + [t]
    out = []
    for t in times:
        a, b = max(ts[0], t - PAUSE_HALF_S), min(ts[-1], t + PAUSE_HALF_S)
        still = b > a and (upto(b) - upto(a)) / (b - a) < PAUSE_SPEED
        if still and out and out[-1][2]:
            out[-1][1] = t
        elif still:
            out.append([t, t, True])
        elif out:
            out[-1][2] = False
    return [(a, b) for a, b, _ in out]


def compare(points, slopes) -> list[list[float]]:
    """[[seconds taken, the planner's seconds, metres], ...] by band for one run ([lat, lon, height, seconds], ...)."""
    out = [[0.0, 0.0, 0.0] for _ in range(len(BANDS) + 1)]
    if len(points) < 2:
        return out
    k = math.cos(math.radians(points[0][0]))
    xs, ys, ts = [p[1] * M_PER_DEG * k for p in points], [p[0] * M_PER_DEG for p in points], [p[3] for p in points]
    track = _spaced(xs, ys, TRACK_STEP_M)
    cum = [0.0]
    for i in range(1, len(xs)):
        cum.append(cum[-1] + math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]))
    when = [ts[i - 1] + u * (ts[i] - ts[i - 1]) for _, _, _, i, u in track]
    pauses = [(a, b) for a, b in _pauses(ts, cum) if b - a > PAUSE_FREE_S]
    grid = {}
    for j, (x, y, *_) in enumerate(track):
        grid.setdefault((int(x // NEAR_M), int(y // NEAR_M)), []).append(j)

    def nearest(x, y):
        """The nearest point of the track within NEAR_M, else None."""
        best, found = NEAR_M * NEAR_M, None
        cx, cy = int(x // NEAR_M), int(y // NEAR_M)
        for gx in (cx - 1, cx, cx + 1):
            for gy in (cy - 1, cy, cy + 1):
                for j in grid.get((gx, gy), ()):
                    d = (track[j][0] - x) ** 2 + (track[j][1] - y) ** 2
                    if d < best:
                        best, found = d, j
        return found

    hits, pad = [], NEAR_M / M_PER_DEG
    lons, lats = [p[1] for p in points], [p[0] for p in points]
    for line, length, planned, b in slopes.starting_in(min(lons) - pad / k, min(lats) - pad, max(lons) + pad / k, max(lats) + pad):
        ex, ey = [c[0] * M_PER_DEG * k for c in line], [c[1] * M_PER_DEG for c in line]
        first = nearest(ex[0], ey[0])
        last = nearest(ex[-1], ey[-1]) if first is not None else None
        if last is None or last <= first:
            continue
        skied = track[last][2] - track[first][2]
        if not 0.85 * length - 20 <= skied <= 1.3 * length + 20:  # another way between the same two ends
            continue
        samples = _spaced(ex, ey, SAMPLE_M)
        if sum(nearest(x, y) is not None for x, y, *_ in samples) < NEAR_SHARE * len(samples):
            continue
        t0, t1 = when[first], when[last]
        stood = sum(max(0.0, min(z, t1) - max(a, t0) - PAUSE_FREE_S) for a, z in pauses)
        if t1 - t0 - stood > 0:
            hits.append((last, first, t1 - t0 - stood, planned, length, b))
    # slopes that share a stretch are counted once: the chain of those that end first
    end = -1
    for last, first, took, planned, length, b in sorted(hits):
        if first >= end - 2:
            end = last
            out[b][0] += took
            out[b][1] += planned
            out[b][2] += length
    return out


def add(sums, more) -> None:
    for a, b in zip(sums, more):
        for i in range(3):
            a[i] += b[i]


def profile(days) -> dict:
    """What a person's `days` ([sums by band, ...]) say: {"days", "factors", "kmh"}; the last two None below DAYS_NEEDED."""
    days = [d for d in days if sum(b[2] for b in d) >= DAY_MIN_M]
    if len(days) < DAYS_NEEDED:
        return {"days": len(days), "factors": None, "kmh": None}
    sums = [[0.0, 0.0, 0.0] for _ in range(len(BANDS) + 1)]
    for d in days:
        add(sums, d)
    whole = (sum(s[0] for s in sums) + PULL_S) / (sum(s[1] for s in sums) + PULL_S)
    factors = [(took + PULL_S * whole) / (planned + PULL_S) for took, planned, _ in sums]
    return {"days": len(days), "factors": [round(min(FACTOR_MAX, max(FACTOR_MIN, f)), 3) for f in factors],
            "kmh": [round(m / took * 3.6, 1) if m >= KMH_MIN_M and took > 0 else None for took, _, m in sums]}


class PaceWatch:
    """Compares the days that wait with the published map, and all of them again when the shared speeds changed.
    `manifest()` gives latest.json, `routes(path)` a route file; both None on failure."""

    def __init__(self, store, manifest, routes, clock=time.monotonic):
        self.store, self.manifest, self.routes, self.clock = store, manifest, routes, clock
        self.ticks = 0

    def tick(self) -> int:
        """How many days it compared. Never raises; what failed waits for the next tick."""
        try:
            look = self.ticks % LOOK_EVERY == 0
            self.ticks += 1
            if not (look or self.store.pace_waits()):
                return 0
            manifest = self.manifest() or {}
            key = manifest.get("speed")
            if not isinstance(key, str):
                return 0
            waiting = self.store.pace_due(key)
            return self.work(waiting, key, manifest) if waiting else 0
        except Exception as e:
            print("pace", type(e).__name__, file=sys.stderr, flush=True)
            return 0

    def slopes(self, path) -> Slopes:
        doc = self.routes(path)
        if doc is None:
            raise OSError("routes")
        return Slopes(doc)

    def work(self, waiting, key, manifest) -> int:
        until = self.clock() + TICK_S
        tracked = self.slopes(manifest["routes"]) if manifest.get("routes") else None
        areas = []
        if manifest.get("routeseu"):
            index = self.routes(manifest["routeseu"])
            if index is None:
                raise OSError("routes")
            areas = [a for a in index["areas"] if HASH_RE.fullmatch(a[5])]
        kept: dict[str, Slopes] = {}
        done = 0
        for uid in waiting:
            texts, runs = self.store.pace_points(uid)
            sums = [[0.0, 0.0, 0.0] for _ in range(len(BANDS) + 1)]
            try:
                for run in runs:
                    found = [tracked] if tracked else []
                    name = area_at(areas, run[0][0], run[0][1]) if run else None
                    if name:
                        if name not in kept:
                            while len(kept) >= AREAS_KEPT:
                                del kept[next(iter(kept))]
                            kept[name] = self.slopes(f"routes/eu/{name}.json")
                        found.append(kept[name])
                    # the two hold different resorts: the one that knows the run
                    add(sums, max((compare(run, s) for s in found), key=lambda c: sum(b[2] for b in c), default=[]))
            except (OSError, ValueError, TypeError, KeyError, IndexError):
                continue  # one area's file cannot be read: that day waits, the others do not
            self.store.set_pace(uid, texts, key, [[round(took), round(planned), round(m)] for took, planned, m in sums])
            done += 1
            if self.clock() > until:
                break
        return done


def area_at(areas, lat, lon):
    """The route file of the smallest area around a place, as the app picks it (areasAt in areaRoutes.ts), or None."""
    dlat = AREA_PAD_M / M_PER_DEG
    dlon = dlat / max(0.01, math.cos(math.radians(lat)))
    inside = [a for a in areas if a[2] - dlat <= lat <= a[4] + dlat and a[1] - dlon <= lon <= a[3] + dlon]
    return min(inside, key=lambda a: (a[3] - a[1]) * (a[4] - a[2]))[5] if inside else None
