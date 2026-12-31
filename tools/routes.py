"""routes.json, format 2: the official run and lift network for the browser's router.

    {"format": 2, "nodes": [[lon, lat], ...], "runs": [[label | null, grade | null], ...],
     "edges": [[from, to, kind, time_s, typ | null, est 0 | 1, run, geom, lines, ungroomed 0 | 1, steep, steep_from], ...],
     "geoms": [[[lon, lat], ...], ...],
     "z": [metres | null, ...], "lines": ["<first 10 signs of an OpenSkiMap id>", ...]}

kind is 0 for a lift, 1 for a ski edge, 2 for a walk. typ is the edge's typical grade in % (see
tools.edge_grades) and est is 1 when it is not measured by phones. run indexes `runs`: one entry per
run group ([label, grade]), then one per lift ([name, null], and a 1 when it also takes people down, or back over a
valley: its edge goes up, the browser adds the way down); walks use -1 and have no geometry (-1).
z is each node's height, null where it is not known. An edge's lines are indexes into `lines`: every lift or slope of
the map that runs along most of it, so that a report about them can be tied to it; walks have none.
A ski edge along a route that no machine prepares has a tenth entry, 1.
steep is the grade of a ski edge's steepest 100 m in whole %, which typ may hide, and steep_from the metres from the
edge's start to them; the tenth entry is then 0 for a prepared one. A shorter edge, and one whose heights are not known,
has neither.
Ski times come from the speed model fitted to recorded descents; a flat ski edge takes 2 m/s. Every metre
climbed on a ski edge adds 5 s.
"""
import csv
import json
import math
import statistics
import sys
from collections.abc import Callable
from pathlib import Path

import numpy as np
import shapely
from scipy.spatial import cKDTree
from shapely import LineString as ShapelyLine
from shapely import STRtree

from tools.network import Heights, build_network, plane_at
from tools.rungroups import M_PER_DEG, _length_m, group_runs

WALK_M = 150           # nodes this close are joined by walk edges
WALK_SPEED = 1.0       # m/s
BOARDING_S = 60
RISE_S_PER_M = 5.0     # extra seconds per metre climbed on a ski edge
SIMPLIFY_M = 3
FLAT_SKI_SPEED = 2.0   # m/s on a flat ski edge: the walking-flat ski speed
PASS_NEAR_M = 20       # a descent is on a run where it is this close...
PASS_MIN_M = 100       # ...for at least this much track
PASS_STEP_M = 5        # tracks are sampled this finely to measure that
DEFAULT_SPEED = 2.5
LIFT_SPEEDS = {'chair_lift': 2.3, 'gondola': 5.0, 'cable_car': 5.0, 'drag_lift': 2.5, 't-bar': 2.5,
               'j-bar': 2.5, 'platter': 2.5, 'rope_tow': 2.5, 'magic_carpet': 0.8, 'funicular': 6.0}
LINE_ID = 10           # signs of an OpenSkiMap id that name a line, as in tools.status_match
CARRIES_DOWN = ('gondola', 'cable_car', 'funicular')  # these take skiers down too
LIFT, SKI, WALK = 0, 1, 2


def _metres_to(lon: float, lat: float, lons: np.ndarray, lats: np.ndarray) -> np.ndarray:
    """Distances in metres from one point to many (equirectangular at the point's latitude)."""
    dx = (lons - lon) * math.cos(math.radians(lat)) * M_PER_DEG
    dy = (lats - lat) * M_PER_DEG
    return np.hypot(dx, dy)


def _round(coords) -> list[list[float]]:
    """To five decimals (a metre). The source has six, so one point in ten is on the half between two values; the
    first rounding takes off what the arithmetic added, or that would choose the side, anew in every build."""
    return [[round(round(lon, 9), 5), round(round(lat, 9), 5)] for lon, lat in coords]


def whole_metres(heights) -> list[int | None]:
    return [None if math.isnan(h) else round(float(h)) for h in heights]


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
        lifts.append({'id': p.get('id'), 'name': p.get('name') or None, 'type': p.get('liftType'),
                      'back': bool(p.get('back')), 'coords': [[c[0], c[1]] for c in g['coordinates']]})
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


def _read_runs(path: Path) -> list[dict]:
    """The official run pieces: line features with at least two points."""
    feats = json.loads(path.read_text()).get('features', [])
    return [f for f in feats if f.get('geometry') and f['geometry'].get('type') == 'LineString'
            and len(f['geometry'].get('coordinates', [])) >= 2]


def count_passes(features: list[dict], piece_groups: dict[str, list[int]], n_groups: int,
                 descents: list[dict]) -> list[int]:
    """Per run group, how many recorded descents have at least PASS_MIN_M of track within PASS_NEAR_M
    of one of its pieces. Tracks are sampled every PASS_STEP_M and matched through a spatial index."""
    passes = [0] * n_groups
    if not features or not descents:
        return passes
    origin, per_degree = plane_at([c[:2] for f in features for c in f['geometry']['coordinates']])

    def project(ll):
        return (np.asarray(ll, dtype=float)[:, :2] - origin) * per_degree

    tree = STRtree([ShapelyLine(project(f['geometry']['coordinates'])) for f in features])
    pids = [(f.get('properties') or {}).get('id') or f'_{n}' for n, f in enumerate(features)]
    flat = [g for pid in pids for g in piece_groups[pid]]
    count = np.array([len(piece_groups[pid]) for pid in pids])
    start = np.concatenate([[0], np.cumsum(count)])[:-1]
    flat = np.asarray(flat, dtype=np.int64)

    def sample(track):
        xy = project(track)
        cum = np.concatenate([[0.0], np.cumsum(np.hypot(*np.diff(xy, axis=0).T))])
        d = np.arange(0.0, cum[-1] + 1e-9, PASS_STEP_M)
        return np.column_stack((np.interp(d, cum, xy[:, 0]), np.interp(d, cum, xy[:, 1])))

    def flush(chunk_xy, chunk_desc):
        if not chunk_xy:
            return
        xy, desc = np.vstack(chunk_xy), np.concatenate(chunk_desc)
        pt, tr = tree.query(shapely.points(xy), predicate='dwithin', distance=PASS_NEAR_M)
        if not len(pt):
            return
        reps = count[tr]
        total = int(reps.sum())
        within = np.arange(total) - np.repeat(np.cumsum(reps) - reps, reps)
        grp = flat[np.repeat(start[tr], reps) + within]
        key = np.unique(np.repeat(pt, reps).astype(np.int64) * n_groups + grp)  # a point counts once per group
        pairs = desc[key // n_groups].astype(np.int64) * n_groups + key % n_groups
        keys, n = np.unique(pairs, return_counts=True)
        for g in (keys % n_groups)[n * PASS_STEP_M >= PASS_MIN_M]:
            passes[int(g)] += 1

    chunk_xy, chunk_desc, size = [], [], 0
    for d in descents:
        pts = sample(d['track'])
        chunk_desc.append(np.full(len(pts), len(chunk_desc)))  # index within this chunk
        chunk_xy.append(pts)
        size += len(pts)
        if size >= 200_000:
            flush(chunk_xy, chunk_desc)
            chunk_xy, chunk_desc, size = [], [], 0
    flush(chunk_xy, chunk_desc)
    return passes


class _SafeHeights:
    """Terrain-model heights that never raise: a failing batch comes back NaN, which the grading
    treats as unknown (sign floors) and the network as no direction information."""

    def __init__(self, heights: Heights):
        self.heights, self.failed_batches, self.failed_samples = heights, 0, 0

    def __call__(self, lon, lat):
        try:
            return np.asarray(self.heights(lon, lat), dtype=float)
        except Exception:
            self.failed_batches += 1
            self.failed_samples += int(np.size(lon))
            return np.full(np.shape(lon), np.nan)


def _walk_edges(nodes: list[list[float]], ski_pairs: set[tuple[int, int]],
                node_runs: dict[int, set[int]]) -> list[list]:
    """Walks between nodes within WALK_M, except pairs a ski edge joins and pairs on one run group."""
    if len(nodes) < 2:
        return []
    ll = np.asarray(nodes, dtype=float)
    origin, per_degree = plane_at(ll)
    xy = (ll - origin) * per_degree
    out = []
    for i, j in sorted(cKDTree(xy).query_pairs(WALK_M)):
        if (i, j) in ski_pairs or (j, i) in ski_pairs or node_runs.get(i, set()) & node_runs.get(j, set()):
            continue
        t = round(float(np.hypot(*(xy[i] - xy[j]))) / WALK_SPEED)
        out += [[i, j, WALK, t, None, 0, -1, -1], [j, i, WALK, t, None, 0, -1, -1]]
    return out


def routes_doc(features: list[dict], lifts: list[dict], descents: list[dict],
               profiles: dict[str, list[float | None]], heights: Heights | None, estimated: bool = False,
               speed: Callable[[float | None], float] | None = None) -> dict:
    """The routes.json document for these runs and lifts. `estimated` marks every ski edge as not
    measured by phones; `speed` (grade % -> m/s) replaces the model fitted to `descents`."""
    # imported here: edge_grades imports typical_grade from this module
    from tools.edge_grades import climb_edge, grade_edge, speed_model, steepest_part

    difficulty = {(f.get('properties') or {}).get('id') or f'_{n}': (f.get('properties') or {}).get('difficulty')
                  for n, f in enumerate(features)}
    wild = {(f.get('properties') or {}).get('id') or f'_{n}' for n, f in enumerate(features) if (f.get('properties') or {}).get('wild')}
    named = {i for f in features if (i := (f.get('properties') or {}).get('id'))} | {i for lf in lifts if (i := lf.get('id'))}
    safe = _SafeHeights(heights) if heights is not None else None

    groups, piece_groups = group_runs(features)
    for g, n in zip(groups, count_passes(features, piece_groups, len(groups), descents)):
        g.passes = n
    network = build_network(features, groups, piece_groups, lifts, safe)
    speed = speed or speed_model(descents)

    runs = [[g.label, g.grade] for g in groups] + [[lf['name'], None, *([1] if lf['type'] in CARRIES_DOWN or lf.get('back') else [])] for lf in lifts]
    edges: list[list] = []
    geoms: list[list[list[float]]] = []
    lines: dict[str, int] = {}  # shortened OpenSkiMap id -> its place in `lines`
    ski_pairs: set[tuple[int, int]] = set()
    node_runs: dict[int, set[int]] = {}  # ski run groups each node is an endpoint of
    for e in network.edges:
        length = _length_m(e.coords)
        if e.kind == 0:
            lf = lifts[e.run]
            t = BOARDING_S + length / LIFT_SPEEDS.get(lf['type'], DEFAULT_SPEED)
            typ, est, run = None, 0, len(groups) + e.run
        else:
            typ, est = grade_edge(e, profiles, difficulty, safe)
            t = length / (FLAT_SKI_SPEED if e.flat else speed(typ)) + RISE_S_PER_M * climb_edge(e, profiles)
            est, run = int(est or estimated), e.run
            ski_pairs.add((e.a, e.b))
            node_runs.setdefault(e.a, set()).add(e.run)
            node_runs.setdefault(e.b, set()).add(e.run)
        ids = [lf.get('id')] if e.kind == 0 else [s.piece for s in e.spans]
        its = list(dict.fromkeys(lines.setdefault(str(i)[:LINE_ID], len(lines)) for i in ids if i in named))
        unprepared = int(e.kind == 1 and any(s.piece in wild for s in e.spans))
        steep = steepest_part(e, profiles, safe) if e.kind == 1 else None
        edges.append([e.a, e.b, e.kind, round(t), typ, est, run, len(geoms), its,
                      *((unprepared, *steep) if steep else (1,) if unprepared else ())])
        geoms.append(_simplify(e.coords))
    edges += _walk_edges(network.nodes, ski_pairs, node_runs)

    if safe is not None and safe.failed_batches:
        print(f'warning: terrain model failed for {safe.failed_batches} batches ({safe.failed_samples} samples); '
              f'steepness there falls back to the run signs', file=sys.stderr)
    return {'format': 2, 'nodes': _round(network.nodes), 'runs': runs, 'edges': edges, 'geoms': geoms,
            'z': whole_metres(network.heights if network.heights is not None else [math.nan] * len(network.nodes)),
            'lines': list(lines)}


def build_routes(points_csv: Path, descents_json: Path, lifts_geojson: Path, runs_geojson: Path,
                 profiles_json: Path | None, out: Path, heights: Heights | None = None,
                 speed: Callable[[float | None], float] | None = None) -> Path:
    profiles = json.loads(profiles_json.read_text()) if profiles_json and profiles_json.exists() else {}
    doc = routes_doc(_read_runs(runs_geojson), _read_lifts(lifts_geojson), _read_descents(points_csv, descents_json),
                     profiles, heights, speed=speed)
    out.write_text(json.dumps(doc, separators=(',', ':')))
    return out
