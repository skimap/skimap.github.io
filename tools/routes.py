"""routes.json: a compact graph of lift edges and recorded-descent edges for the browser's router.

    {"format": 1, "nodes": [[lon, lat], ...], "ids": ["L0b", "L0t", ..., "N0", ...],
     "edges": [[from, to, kind, time_s, max, avg, n, name, geom, typ], ...], "geoms": [[[lon, lat], ...], ...]}

typ is the edge's typical grade (see typical_grade), which the blue and red route modes judge by;
max is the steepest stretch, which GPS noise often inflates. kind is 0 for a lift, 1 for a recorded ski descent, 2 for a walk. Nodes are every lift's bottom
(L<i>b) and top (L<i>t), plus clusters (N<k>) of descent ends that are not near a lift.
"""
import csv
import json
import math
import statistics
from pathlib import Path

import numpy as np
from shapely import LineString as ShapelyLine

SNAP_M = 150           # a descent end this close to a lift end snaps to it
CLUSTER_M = 150        # other descent ends within this of a cluster join it
WALK_M = 150           # nodes this close are joined by walk edges
WALK_SPEED = 1.0       # m/s
BOARDING_S = 60
SIMPLIFY_M = 10
DEFAULT_SPEED = 2.5
LIFT_SPEEDS = {'chair_lift': 2.3, 'gondola': 5.0, 'cable_car': 5.0, 'drag_lift': 2.5, 't-bar': 2.5,
               'j-bar': 2.5, 'platter': 2.5, 'rope_tow': 2.5, 'magic_carpet': 0.8, 'funicular': 6.0}
LIFT, SKI, WALK = 0, 1, 2
M_PER_DEG = 6371000 * math.pi / 180


def _metres_to(lon: float, lat: float, lons: np.ndarray, lats: np.ndarray) -> np.ndarray:
    """Distances in metres from one point to many (equirectangular at the point's latitude)."""
    dx = (lons - lon) * math.cos(math.radians(lat)) * M_PER_DEG
    dy = (lats - lat) * M_PER_DEG
    return np.hypot(dx, dy)


def _length_m(coords: list[list[float]]) -> float:
    total = 0.0
    for (lon1, lat1), (lon2, lat2) in zip(coords, coords[1:]):
        total += math.hypot((lon2 - lon1) * math.cos(math.radians((lat1 + lat2) / 2)) * M_PER_DEG,
                            (lat2 - lat1) * M_PER_DEG)
    return total


def _round(coords) -> list[list[float]]:
    return [[round(lon, 5), round(lat, 5)] for lon, lat in coords]


def _simplify(coords: list[tuple[float, float]]) -> list[list[float]]:
    lat0 = sum(c[1] for c in coords) / len(coords)
    k = math.cos(math.radians(lat0))
    line = ShapelyLine([(lon * k * M_PER_DEG, lat * M_PER_DEG) for lon, lat in coords])
    kept = ShapelyLine(line.simplify(SIMPLIFY_M, preserve_topology=False).coords)
    return _round([(x / M_PER_DEG / k, y / M_PER_DEG) for x, y in kept.coords])


def _read_lifts(path: Path) -> list[dict]:
    lifts = []
    for f in json.loads(path.read_text()).get('features', []):
        g = f.get('geometry')
        if not g or g.get('type') != 'LineString' or len(g.get('coordinates', [])) < 2:
            continue
        p = f.get('properties') or {}
        lifts.append({'name': p.get('name') or None, 'type': p.get('liftType'),
                      'coords': [[c[0], c[1]] for c in g['coordinates']]})
    return lifts


def _read_descents(points_csv: Path, descents_json: Path) -> list[dict]:
    """Descents with a duration and at least two points, in file order: stats and the track."""
    meta = {str(d['id']): d for d in json.loads(descents_json.read_text()) if d.get('dur')}
    tracks: dict[str, list[tuple[float, float]]] = {}
    with open(points_csv, newline='') as f:
        rows = csv.reader(f)
        head = next(rows, None)
        if head is None:
            return []
        i_d, i_lon, i_lat = head.index('d'), head.index('lon'), head.index('lat')
        for row in rows:
            if row[i_d] in meta:
                tracks.setdefault(row[i_d], []).append((float(row[i_lon]), float(row[i_lat])))
    return [{**meta[d], 'track': t} for d, t in tracks.items() if len(t) >= 2]


def _median(values: list) -> float | None:
    values = [v for v in values if v is not None]
    return round(statistics.median(values), 1) if values else None


TYPICAL_WINDOW_M = 50   # grades are measured over this much of the run
TYPICAL_SHARE = 0.8     # the typical grade is the one this share of the run's length stays within


def typical_grade(prof) -> float | None:
    """How steep a run mostly is: the grade, over 50 m stretches, that 80 % of its length is no
    steeper than. One short steep pitch or a GPS spike does not move it; a run that is steep for a
    fifth of its length or more does. Climbs count as flat. prof is [[dist m, ele m, class], ...]."""
    if not prof or len(prof) < 2:
        return None
    d = np.array([p[0] for p in prof], np.float64)
    ele = np.array([p[1] for p in prof], np.float64)
    total = d[-1] - d[0]
    if total <= 0:
        return None
    w = min(TYPICAL_WINDOW_M, total)
    mid = (d[:-1] + d[1:]) / 2
    a = np.clip(mid - w / 2, d[0], d[-1] - w)
    b = a + w
    grade = np.maximum(0.0, (np.interp(a, d, ele) - np.interp(b, d, ele)) / w * 100)
    weight = np.diff(d)
    order = np.argsort(grade, kind='stable')
    cum = np.cumsum(weight[order])
    k = int(np.searchsorted(cum, TYPICAL_SHARE * cum[-1] - 1e-9))
    return round(float(grade[order][k]), 1)


def build_routes(points_csv: Path, descents_json: Path, lifts_geojson: Path, out: Path) -> Path:
    lifts = _read_lifts(lifts_geojson)
    nodes: list[list[float]] = []
    ids: list[str] = []
    for i, lf in enumerate(lifts):
        for suffix, c in (('b', lf['coords'][0]), ('t', lf['coords'][-1])):
            nodes.append(c)
            ids.append(f'L{i}{suffix}')
    n_lift_nodes = len(nodes)
    bottoms = np.array([lf['coords'][0] for lf in lifts]).reshape(-1, 2)
    tops = np.array([lf['coords'][-1] for lf in lifts]).reshape(-1, 2)

    # Snap each descent's start to a lift top and its end to a lift bottom; the rest cluster.
    clusters: list[list[float]] = []  # [lon, lat, count]

    def snap(pt: tuple[float, float], ends: np.ndarray, offset: int) -> int | tuple[int]:
        if len(ends):
            d = _metres_to(pt[0], pt[1], ends[:, 0], ends[:, 1])
            j = int(np.argmin(d))
            if d[j] <= SNAP_M:
                return 2 * j + offset
        if clusters:
            c = np.array(clusters)
            d = _metres_to(pt[0], pt[1], c[:, 0], c[:, 1])
            j = int(np.argmin(d))
            if d[j] <= CLUSTER_M:
                n = clusters[j][2]
                clusters[j][:2] = [(clusters[j][0] * n + pt[0]) / (n + 1), (clusters[j][1] * n + pt[1]) / (n + 1)]
                clusters[j][2] = n + 1
                return (j,)
        clusters.append([pt[0], pt[1], 1])
        return (len(clusters) - 1,)

    pairs: dict[tuple, list[dict]] = {}
    for d in _read_descents(points_csv, descents_json):
        a = snap(d['track'][0], tops, 1)
        b = snap(d['track'][-1], bottoms, 0)
        pairs.setdefault((a, b), []).append(d)
    for k, (lon, lat, _) in enumerate(clusters):
        nodes.append([lon, lat])
        ids.append(f'N{k}')

    def node(ref) -> int:
        return n_lift_nodes + ref[0] if isinstance(ref, tuple) else ref

    edges: list[list] = []
    geoms: list[list[list[float]]] = []
    for i, lf in enumerate(lifts):
        speed = LIFT_SPEEDS.get(lf['type'], DEFAULT_SPEED)
        edges.append([2 * i, 2 * i + 1, LIFT, round(BOARDING_S + _length_m(lf['coords']) / speed),
                      None, None, 0, lf['name'], len(geoms), None])
        geoms.append(_round(lf['coords']))

    ski = []
    for (a, b), ds in pairs.items():
        a, b = node(a), node(b)
        if a == b:
            continue
        by_dur = sorted(ds, key=lambda d: d['dur'])
        typical = by_dur[(len(by_dur) - 1) // 2]
        ski.append((a, b, [a, b, SKI, round(statistics.median(d['dur'] for d in ds)),
                           _median([d.get('max') for d in ds]), _median([d.get('avg') for d in ds]),
                           len(ds), None, typical['track'],
                           _median([typical_grade(d.get('prof')) for d in ds])]))
    for *_, edge in sorted(ski, key=lambda s: s[:2]):
        edge[8], track = len(geoms), edge[8]
        geoms.append(_simplify(track))
        edges.append(edge)

    xy = np.array(nodes).reshape(-1, 2)
    for i in range(len(nodes)):
        d = _metres_to(nodes[i][0], nodes[i][1], xy[:, 0], xy[:, 1])
        for j in np.nonzero(d <= WALK_M)[0]:
            if int(j) != i:
                edges.append([i, int(j), WALK, round(float(d[j]) / WALK_SPEED), None, None, 0, None, -1, None])

    out.write_text(json.dumps({'format': 1, 'nodes': _round(nodes), 'ids': ids, 'edges': edges,
                               'geoms': geoms}, separators=(',', ':')))
    return out
