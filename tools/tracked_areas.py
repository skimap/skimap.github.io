"""The ski areas somebody has recorded a descent in, worked out from the GPX the build draws.

fetch_runs.py puts every official run through an AreaTracker and writes the tracked areas to
build/tracked_areas.json ({area id: {"name", "bbox": [w, s, e, n]}}); it and fetch_lifts.py then
keep those areas' runs and lifts, wherever in Europe they are.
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


def ski_area_ids(props) -> list:
    ids = ((a.get('properties') or {}).get('id') for a in props.get('skiAreas') or [])
    return [i for i in ids if i]


def _inside(coords, bbox) -> bool:
    w, s, e, n = bbox
    dy = PAD_M / DEG_M
    dx = dy / math.cos(math.radians((s + n) / 2))
    return all(w - dx <= x <= e + dx and s - dy <= y <= n + dy for x, y, *_ in coords)


def wanted(props, coords, areas) -> bool:
    """True for a run or lift of a tracked area, or one without a ski area lying in a tracked area's box."""
    ids = ski_area_ids(props)
    if ids:
        return any(i in areas for i in ids)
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
        self._areas = {}  # id -> [name, w, s, e, n, metres near a point]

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
        if (g.get('type') != 'LineString' or p.get('status') not in (None, 'operating')
                or 'downhill' not in (p.get('uses') or []) or not coords):
            return False
        covered = self._covered(coords)
        xs, ys = [c[0] for c in coords], [c[1] for c in coords]
        for area in p.get('skiAreas') or []:
            props = area.get('properties') or {}
            aid = props.get('id')
            if not aid:
                continue
            a = self._areas.setdefault(aid, [props.get('name'), min(xs), min(ys), max(xs), max(ys), 0.0])
            a[1:] = [min(a[1], min(xs)), min(a[2], min(ys)), max(a[3], max(xs)), max(a[4], max(ys)), a[5] + covered]
        return covered > 0

    def areas(self) -> dict[str, dict]:
        """The tracked areas: {id: {"name", "bbox": [w, s, e, n] of all its downhill runs}}."""
        return {aid: {'name': name, 'bbox': [round(v, 6) for v in (w, s, e, n)]}
                for aid, (name, w, s, e, n, metres) in sorted(self._areas.items()) if metres >= self.min_m}
