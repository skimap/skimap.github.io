"""Load recorded descents for the E0 drafts, as passes in local metres.

A pass is {'d': descent id, 'xy': (n, 2) metres every STEP metres, 'h': heading in degrees}. The heading is
the chord over 60 m, so ski turns and GPS wobble do not look like a change of direction. Archive passes
come from the build's points.csv; Hochkar's days are uploads, so they come from the public map tiles.
"""
import csv
import json
import math
import subprocess
from collections import defaultdict

import numpy as np

STEP = 5.0
M = 111_320.0


class Frame:
    """Local metres around a point: x east, y north."""

    def __init__(self, lat, lon):
        self.lat, self.lon, self.k = lat, lon, math.cos(math.radians(lat)) * M

    def xy(self, lonlat):
        a = np.asarray(lonlat, float)
        return np.column_stack([(a[:, 0] - self.lon) * self.k, (a[:, 1] - self.lat) * M])

    def lonlat(self, x, y):
        return self.lon + x / self.k, self.lat + y / M


def resample(xy, step=STEP):
    xy = np.asarray(xy, float)
    d = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(xy, axis=0).T))])
    keep = np.concatenate([[True], np.diff(d) > 1e-6])
    xy, d = xy[keep], d[keep]
    if len(d) < 2:
        return xy
    at = np.arange(0, d[-1], step)
    return np.column_stack([np.interp(at, d, xy[:, 0]), np.interp(at, d, xy[:, 1])])


def headings(xy, half=30.0, step=STEP):
    n, k = len(xy), int(half / step)
    i = np.arange(n)
    a, b = np.maximum(i - k, 0), np.minimum(i + k, n - 1)
    v = xy[b] - xy[a]
    return np.degrees(np.arctan2(v[:, 0], v[:, 1])) % 360


def turn(a, b):
    """Unsigned angle between headings, 0 to 180."""
    return np.abs((np.asarray(a) - np.asarray(b) + 180) % 360 - 180)


def make_pass(d, xy):
    xy = resample(xy)
    return {'d': d, 'xy': xy, 'h': headings(xy)} if len(xy) >= 20 else None


def archive_passes(points_csv, frame, radius_m):
    raw = defaultdict(list)
    with open(points_csv, newline='') as f:
        for r in csv.DictReader(f):
            raw[int(r['d'])].append((float(r['lon']), float(r['lat'])))
    out = []
    for d, ll in raw.items():
        xy = frame.xy(ll)
        if np.hypot(*xy.mean(axis=0)) <= radius_m:
            out.append(make_pass(d, xy))
    return [p for p in out if p]


def _tile_box(z, x, y):
    def lon(v): return v / 2 ** z * 360 - 180
    def lat(v): return math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * v / 2 ** z))))
    return lon(x), lat(y + 1), lon(x + 1), lat(y)


def tile_passes(pmtiles, frame, radius_m, z=15):
    """Passes stitched back from the `descents` layer of a published tracks.pmtiles."""
    from shapely import box, line_merge, set_precision, union_all
    from shapely.geometry import shape
    n = 2 ** z
    dlon, dlat = radius_m / frame.k, radius_m / M
    fx = lambda lon: int((lon + 180) / 360 * n)
    fy = lambda lat: int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)
    parts = defaultdict(list)
    for x in range(fx(frame.lon - dlon), fx(frame.lon + dlon) + 1):
        for y in range(fy(frame.lat + dlat), fy(frame.lat - dlat) + 1):
            got = subprocess.run(['tippecanoe-decode', '-l', 'descents', str(pmtiles), str(z), str(x), str(y)],
                                 capture_output=True, text=True)
            if got.returncode or not got.stdout.strip():
                continue
            cut = box(*_tile_box(z, x, y))

            def walk(o):
                if o.get('type') == 'FeatureCollection':
                    for f in o['features']:
                        walk(f)
                elif o.get('type') == 'Feature':
                    g = shape(o['geometry']).intersection(cut)
                    p = o['properties']
                    parts[p.get('d', p.get('id', o.get('id')))] += [
                        list(q.coords) for q in getattr(g, 'geoms', [g]) if q.geom_type == 'LineString']
            walk(json.loads(got.stdout))
    out = []
    for d, lines in parts.items():
        segs = [frame.xy(c) for c in lines if len(c) > 1]
        while len(segs) > 1:  # join each end to the nearest start
            best = min(((np.hypot(*(a[-1] - b[0])), i, j) for i, a in enumerate(segs) for j, b in enumerate(segs) if i != j))
            if best[0] > 15:
                break
            _, i, j = best
            joined = np.vstack([segs[i], segs[j]])
            segs = [s for k, s in enumerate(segs) if k not in (i, j)] + [joined]
        out += [make_pass(d, s) for s in segs]
    return [p for p in out if p]
