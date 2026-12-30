"""The ski areas somebody has recorded a descent in, worked out from the GPX the build draws.

A run belongs to one ski area only: the smallest of its areas, the one with the fewest operating
downhill runs in the whole feed (ties: the lower id). So a pass such as Dolomiti Superski counts
only through the runs that have no smaller area, and one descent does not pull in the whole pass.

fetch_runs.py puts every official run through an AreaTracker and writes build/tracked_areas.json:

    {"areas": {area id: {"name", "bbox": [w, s, e, n]}},   the tracked areas
     "runs":  {area id: n},                                 run count of every area in the feed
     "own":   {run id: area id}}                            the smallest area of every run kept

It and fetch_lifts.py then keep the tracked areas' runs and lifts, wherever in Europe they are.
"""
from __future__ import annotations

import math
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
AREAS_FILE = Path('build') / 'tracked_areas.json'  # under the repository root
MIN_DROP_M = 50    # a descent drops at least this much
CLIMB_M = 10       # and may climb back this much on the way
NEAR_M = 30        # a run this close to a descent point was skied there
MIN_M = 200        # this much skied line, summed over its runs, makes an area tracked
PAD_M = 500        # runs and lifts without a ski area count this far outside a tracked area's box
STEP_M = 5         # a run's line is measured in pieces of at most this
DEG_M = 111_320    # metres in a degree of latitude
COARSE = 0.01      # degrees: the cells that rule out runs nowhere near any point


def _stretches(heights):
    """(first, last) index of every downhill stretch: from a high point to the lowest point reached
    before climbing more than CLIMB_M again or getting back above the start."""
    start = low = 0
    for i in range(1, len(heights) + 1):
        end = i == len(heights)
        if not end and heights[i] < heights[low]:
            low = i
        elif end or heights[i] >= heights[start] or heights[i] - heights[low] > CLIMB_M:
            if heights[start] - heights[low] >= MIN_DROP_M:
                yield start, low
            start = low = i


def _segments(path):
    """Each track segment of a GPX file as [(lon, lat, height)]; points without all three are left out."""
    seg = []
    for _, el in ET.iterparse(path):
        tag = el.tag.rsplit('}', 1)[-1]
        if tag == 'trkpt':
            ele = next((c.text for c in el if c.tag.rsplit('}', 1)[-1] == 'ele'), None)
            try:
                p = (float(el.get('lon')), float(el.get('lat')), float(ele))
            except (TypeError, ValueError):
                p = None
            if p and all(map(math.isfinite, p)):
                seg.append(p)
            el.clear()
        elif tag == 'trkseg':
            yield seg
            seg = []


def descent_points(gpx_dir: Path):
    """(n, 2) array of lon, lat: the points inside downhill stretches, across all *.gpx in gpx_dir."""
    import numpy as np  # not at the top: fetch_lifts needs only `wanted`

    points, skipped = [], 0
    for path in sorted(Path(gpx_dir).glob('*.gpx')):
        try:
            found = []
            for seg in _segments(path):
                for a, b in _stretches([p[2] for p in seg]):
                    found.extend(p[:2] for p in seg[a:b + 1])
            points.extend(found)
        except (ET.ParseError, OSError, ValueError):
            skipped += 1
    if skipped:
        print(f'warning: tracked areas: skipped {skipped} unreadable GPX file(s)', file=sys.stderr)
    return np.array(points, dtype=float).reshape(-1, 2)


def operating_downhill(feature) -> bool:
    """True for an operating downhill run drawn as a line."""
    g = feature.get('geometry') or {}
    p = feature.get('properties') or {}
    return (g.get('type') == 'LineString' and p.get('status') in (None, 'operating')
            and 'downhill' in (p.get('uses') or []))


def ungroomed(props) -> bool:
    """True for a ski route that no machine prepares (a run of a resort may be one: "Pipe Line")."""
    return props.get('grooming') == 'backcountry' or props.get('difficulty') in ('freeride', 'extreme')


def ski_area_ids(props) -> list:
    ids = ((a.get('properties') or {}).get('id') for a in props.get('skiAreas') or [])
    return [i for i in ids if i]


def smallest(ids, runs):
    """The area a run or lift belongs to: the one of `ids` with the fewest runs, of those that have any
    (a lift can name an area without one), ties by the lower id."""
    return min(ids, key=lambda i: (not runs.get(i), runs.get(i, 0), i))


def _inside(coords, bbox) -> bool:
    w, s, e, n = bbox
    dy = PAD_M / DEG_M
    dx = dy / math.cos(math.radians((s + n) / 2))
    return all(w - dx <= x <= e + dx and s - dy <= y <= n + dy for x, y, *_ in coords)


def wanted(props, coords, areas, runs) -> bool:
    """True for a run or lift whose smallest area is tracked, or one without a ski area lying in a tracked
    area's box. `areas` and `runs` are the two parts of tracked_areas.json."""
    ids = ski_area_ids(props)
    if ids:
        return smallest(ids, runs) in areas
    return bool(coords) and any(_inside(coords, a['bbox']) for a in areas.values())


class AreaTracker:
    """Feed it every run; it says which ski areas the descent points lie along."""

    def __init__(self, points, near_m=NEAR_M, min_m=MIN_M):
        import numpy as np

        self._np = np
        self.near_m, self.min_m = near_m, min_m
        # cells near_m tall and three times that wide in degrees: at least near_m wide up to 70 degrees,
        # so a point within near_m is always in one of the 3 x 3 cells around
        self._dy = near_m / DEG_M
        self._dx = 3 * self._dy
        points = np.asarray(points, dtype=float).reshape(-1, 2)
        cells = {}
        for key, p in zip(map(tuple, np.floor(points / (self._dx, self._dy)).astype(int).tolist()), points.tolist()):
            cells.setdefault(key, []).append(p)
        self._cells = {k: np.array(v) for k, v in cells.items()}
        self._coarse = {(i + di, j + dj) for i, j in np.unique(np.floor(points / COARSE).astype(int), axis=0).tolist()
                        for di in (-1, 0, 1) for dj in (-1, 0, 1)}
        # which area a run belongs to is known only once every run is counted, so what the runs add is
        # kept per set of areas until then
        self._names = {}  # area id -> name
        self._runs = {}   # area id -> runs
        self._sets = {}   # frozenset of area ids -> [w, s, e, n, metres near a point]

    def _covered(self, coords) -> float:
        """Metres of the line within near_m of a descent point."""
        np = self._np
        c = np.array([p[:2] for p in coords], dtype=float)
        lo, hi = np.floor(c.min(axis=0) / COARSE).astype(int), np.floor(c.max(axis=0) / COARSE).astype(int)
        if not any((i, j) in self._coarse
                   for i in range(lo[0], hi[0] + 1) for j in range(lo[1], hi[1] + 1)):
            return 0.0
        k = math.cos(math.radians(float(c[0, 1])))
        mids, lengths = [], []
        for a, b in zip(c, c[1:]):
            length = math.hypot((b[0] - a[0]) * k, b[1] - a[1]) * DEG_M
            n = max(1, math.ceil(length / STEP_M))
            mids.append(a + (b - a) * ((np.arange(n) + 0.5) / n)[:, None])
            lengths.append(np.full(n, length / n))
        if not mids:
            return 0.0
        mids, lengths = np.concatenate(mids), np.concatenate(lengths)
        total = 0.0
        for at in range(0, len(mids), 64):
            m = mids[at:at + 64]
            keys = {(i + di, j + dj) for i, j in np.floor(m / (self._dx, self._dy)).astype(int).tolist()
                    for di in (-1, 0, 1) for dj in (-1, 0, 1)}
            found = [self._cells[key] for key in keys if key in self._cells]
            if not found:
                continue
            d = (m[:, None, :] - np.concatenate(found)[None, :, :]) * (k * DEG_M, DEG_M)
            total += float(lengths[at:at + 64][((d * d).sum(axis=2) <= self.near_m ** 2).any(axis=1)].sum())
        return total

    def add(self, feature) -> bool:
        """Count one OpenSkiData run; True when some of it is near a descent point."""
        g = feature.get('geometry') or {}
        p = feature.get('properties') or {}
        coords = g.get('coordinates') or []
        if not (operating_downhill(feature) and coords):
            return False
        covered = self._covered(coords)
        ids = frozenset(ski_area_ids(p))
        if ids:
            for area in p['skiAreas']:
                props = area.get('properties') or {}
                if props.get('id'):
                    self._names[props['id']] = props.get('name')
            for aid in ids:
                self._runs[aid] = self._runs.get(aid, 0) + 1
            xs, ys = [c[0] for c in coords], [c[1] for c in coords]
            a = self._sets.get(ids, [math.inf, math.inf, -math.inf, -math.inf, 0.0])
            self._sets[ids] = [min(a[0], min(xs)), min(a[1], min(ys)), max(a[2], max(xs)), max(a[3], max(ys)),
                               a[4] + covered]
        return covered > 0

    def run_counts(self) -> dict[str, int]:
        """{area id: how many runs fed to add() name it}."""
        return dict(sorted(self._runs.items()))

    def areas(self) -> dict[str, dict]:
        """The tracked areas: {id: {"name", "bbox": [w, s, e, n] of all the runs that belong to it}}."""
        own = {}  # smallest area -> [w, s, e, n, metres]
        for ids, (w, s, e, n, metres) in self._sets.items():
            aid = smallest(ids, self._runs)
            a = own.get(aid, [w, s, e, n, 0.0])
            own[aid] = [min(a[0], w), min(a[1], s), max(a[2], e), max(a[3], n), a[4] + metres]
        return {aid: {'name': self._names[aid], 'bbox': [round(v, 6) for v in (w, s, e, n)]}
                for aid, (w, s, e, n, metres) in sorted(own.items()) if metres >= self.min_m}
