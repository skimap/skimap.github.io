"""One route file per European ski area, so "plan a route" works where there are no tracks.

    routes/eu/<sha1-16>.json    one area's routes, format 2 (see tools.routes), content-addressed
    routes-eu.json              {"format": 1, "areas": [[areaId, west, south, east, north, hash], ...]}

The runs and lifts come from OpenSkiMap (tools.europe writes them as eu_route_runs.jsonl and
eu_lifts.jsonl). Steepness comes from the heights in OpenSkiMap's own coordinates, along each run
every SAMPLE_M metres; no terrain-model call is made, and every ski edge is marked estimated. Times use
the speed model fitted to the recorded descents, as routes.json does. Areas whose runs the tracked
runs.geojson already holds are skipped: routes.json covers them with measured data.
"""
from __future__ import annotations

import hashlib
import json
import sys
from collections import defaultdict
from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import shapely

from tools.routes import routes_doc, whole_metres
from tools.rungroups import M_PER_DEG, _length_m
from tools.stage_cache import StageCache, digest
from tools.surface.profiles import SAMPLE_M
from tools.upload_r2 import _list, _upload

PREFIX = 'routes/eu/'
KIND = 'eu-routes'  # in the stage cache: one entry per ski area
HASH_HEX = 16
UPHILL_DRAWN_M = 3.0  # a run whose last height is this much above its first is drawn uphill
HEIGHT_NEAR_M = 40.0  # a node takes its height from a slope this close
MIN_STEP_M = 1.0  # a last sample shorter than this repeats the one before


def height_profile(coords: list[list[float]]) -> list[float | None]:
    """Grade in % over each SAMPLE_M stretch of the line (climbs 0), from the heights in the third
    coordinate; None for a stretch where either end has no height. Entry i covers [i*10, i*10+10] m
    from the start, the indexing tools.edge_grades.grade_edge reads."""
    dist = [0.0]
    for a, b in zip(coords, coords[1:]):
        dist.append(dist[-1] + _length_m([a[:2], b[:2]]))
    total = dist[-1]
    n = int(total // SAMPLE_M) + 1
    known = [(d, c[2]) for d, c in zip(dist, coords) if len(c) > 2 and c[2] is not None]
    if len(known) < 2 or total <= 0:
        return [None] * n
    kd, kz = np.array([k[0] for k in known]), np.array([k[1] for k in known], float)
    out: list[float | None] = []
    for i in range(n):
        a, b = i * SAMPLE_M, min((i + 1) * SAMPLE_M, total)
        if b - a < MIN_STEP_M:
            out.append(out[-1] if out else None)
        elif a < kd[0] - 1e-6 or b > kd[-1] + 1e-6:
            out.append(None)
        else:
            za, zb = np.interp([a, b], kd, kz)
            out.append(round(max(0.0, float((za - zb) / (b - a) * 100)), 1))
    return out


def _downhill(r: dict) -> dict:
    """The run drawn downhill: without terrain heights the router keeps the drawn direction, so a run
    whose end heights show it drawn uphill is reversed."""
    z0, z1 = r['c'][0][2:3], r['c'][-1][2:3]
    if z0 and z1 and z0[0] is not None and z1[0] is not None and z1[0] - z0[0] > UPHILL_DRAWN_M:
        return {**r, 'c': r['c'][::-1]}
    return r


def _feature(r: dict) -> dict:
    return {'type': 'Feature', 'properties': {'id': r['id'], 'name': r.get('name'), 'ref': r.get('ref'),
                                              'difficulty': r.get('diff'), 'area': r['area'], 'wild': r.get('wild')},
            'geometry': {'type': 'LineString', 'coordinates': [[p[0], p[1]] for p in r['c']]}}


def _areas(runs: list[dict], lifts: list[dict], skip: set[str]) -> Iterator[tuple[str, list[dict], list[dict]]]:
    """(area id, its runs, its lifts) by id: all that an area's route file is made from, beside the speeds."""
    by_area: dict[str, list[dict]] = defaultdict(list)
    for r in runs:  # a run belongs to one area file: europe.keep_run keeps only its first ski area
        if r.get('area') and r['area'] not in skip and len(r['c']) >= 2:
            by_area[r['area']].append(r)
    lifts_by_area: dict[str, list[dict]] = defaultdict(list)
    for lf in lifts:
        if len(lf['c']) < 2:
            continue
        for a in lf.get('areas') or []:
            lifts_by_area[a].append({'id': lf.get('id'), 'name': lf.get('name'), 'type': lf.get('type'), 'coords': lf['c'],
                                     **({'back': True} if lf.get('back') else {})})
    for aid in sorted(by_area):
        yield aid, by_area[aid], lifts_by_area.get(aid, [])


def node_heights(nodes: list[list[float]], runs: list[dict]) -> np.ndarray:
    """The height of each node, from the nearest slope within HEIGHT_NEAR_M; NaN where there is none. (The lifts come
    without heights: their ends that are at no slope have none.)"""
    lines = [r['c'] for r in runs if all(len(p) > 2 and p[2] is not None for p in r['c'])]
    out = np.full(len(nodes), np.nan)
    if not lines or not nodes:
        return out
    at = np.asarray(nodes, float)
    scale = np.array([np.cos(np.radians(at[:, 1].mean())) * M_PER_DEG, M_PER_DEG])
    flat = [shapely.LineString(np.asarray(c, float)[:, :2] * scale) for c in lines]
    points = shapely.points(at * scale)
    ni, li = shapely.STRtree(flat).query_nearest(points, max_distance=HEIGHT_NEAR_M, all_matches=False)
    for n, i in zip(ni, li):
        xy = shapely.get_coordinates(flat[i])
        along = np.concatenate([[0.0], np.cumsum(np.hypot(*np.diff(xy, axis=0).T))])
        out[n] = np.interp(flat[i].project(points[n]), along, [p[2] for p in lines[i]])
    return out


def _area_doc(aid: str, runs: list[dict], lifts: list[dict], speed: Callable) -> dict | None:
    """The area's routes document; None, with a warning, when it cannot be made."""
    area_runs = [_downhill(r) for r in runs]
    profiles = {str(r['id']): height_profile(r['c']) for r in area_runs if r.get('id') is not None}
    try:
        doc = routes_doc([_feature(r) for r in area_runs], lifts, [], profiles, None, estimated=True, speed=speed)
        doc['z'] = whole_metres(node_heights(doc['nodes'], area_runs))
        return doc
    except Exception as e:  # one bad area must not lose the others
        print(f'warning: no route file for area {aid}: {type(e).__name__}: {e}', file=sys.stderr)
        return None


def area_docs(runs: list[dict], lifts: list[dict], speed: Callable[[float | None], float],
              skip: set[str]) -> dict[str, dict]:
    """{area id: routes document} for every area with runs that is not in `skip`. runs and lifts are
    as tools.europe writes them: runs {id, name, ref, diff, area, c}, lifts {id, name, type, areas, c}."""
    docs = {aid: _area_doc(aid, rs, ls, speed) for aid, rs, ls in _areas(runs, lifts, skip)}
    return {aid: doc for aid, doc in docs.items() if doc and doc['edges']}


def _bbox(doc: dict) -> list[float]:
    pts = np.array([p for g in doc['geoms'] for p in g] + doc['nodes'], float)
    (w, s), (e, n) = pts.min(axis=0), pts.max(axis=0)
    return [round(float(v), 5) for v in (w, s, e, n)]


def _read_jsonl(path: Path) -> list[dict]:
    with open(path, encoding='utf-8') as f:
        return [json.loads(line) for line in f if line.strip()]


def _kept(cache: StageCache, key: str) -> tuple[bytes, list[float]] | None:
    """(route file, its box) of an area from the cache; the file is empty for an area without a way."""
    entry = cache.get(KIND, key)
    if entry is None:
        return None
    try:
        box = json.loads((entry / 'box.json').read_text())
        return (entry / 'area.json').read_bytes(), box
    except (OSError, ValueError):
        return None


def _keep(cache: StageCache, key: str, aid: str, data: bytes, box: list[float]) -> None:
    def fill(folder: Path):
        (folder / 'area.json').write_bytes(data)
        (folder / 'box.json').write_text(json.dumps(box))
    cache.keep(KIND, key, fill, aid)


def build_eu_routes(runs_jsonl: Path, lifts_jsonl: Path, speed: Callable[[float | None], float], skip: set[str],
                    out_dir: Path, cache: StageCache | None = None, made_by: str = '') -> tuple[Path, dict[str, Path]]:
    """Writes the area files (out_dir/areas/<hash>.json) and out_dir/routes-eu.json. Returns the index
    path and {hash: file}. The same input gives the same bytes. With a cache only the areas whose runs or lifts
    changed are made; made_by: the fingerprint of the code and of the speeds."""
    out_dir = Path(out_dir)
    areas_dir = out_dir / 'areas'
    areas_dir.mkdir(parents=True, exist_ok=True)
    rows, files = [], {}
    n = hits = 0
    for aid, runs, lifts in _areas(_read_jsonl(runs_jsonl), _read_jsonl(lifts_jsonl), skip):
        n += 1
        key = digest(made_by, aid, runs, lifts) if cache else ''
        found = _kept(cache, key) if cache else None
        if found:
            hits += 1
        else:
            doc = _area_doc(aid, runs, lifts, speed)
            if doc is None:
                continue
            found = (json.dumps(doc, separators=(',', ':')).encode(), _bbox(doc)) if doc['edges'] else (b'', [])
            if cache:
                _keep(cache, key, aid, *found)
        data, box = found
        if not data:
            continue
        h = hashlib.sha1(data).hexdigest()[:HASH_HEX]
        if h not in files:
            files[h] = areas_dir / f'{h}.json'
            files[h].write_bytes(data)
        rows.append([aid, *box, h])
    if cache:
        cache.finished(KIND)
        print(f'eu routes: {n} areas, {hits} from the cache', flush=True)
    index = out_dir / 'routes-eu.json'
    index.write_text(json.dumps({'format': 1, 'areas': rows}, separators=(',', ':')))
    return index, files


def tracked_areas(runs_geojson: Path) -> set[str]:
    """OpenSkiMap area ids in the tracked runs.geojson (properties.area): routes.json covers them."""
    feats = json.loads(Path(runs_geojson).read_text()).get('features', [])
    return {a for f in feats if (a := (f.get('properties') or {}).get('area'))}


def index_hashes(index: dict) -> set[str]:
    return {row[5] for row in index.get('areas', [])}


def upload_area_routes(client, bucket: str, files: dict[str, Path], workers: int = 8) -> int:
    """Upload the area files the bucket does not have yet (one listing of the prefix); returns how many."""
    have = set(_list(client, bucket, PREFIX))
    todo = [(h, p) for h, p in sorted(files.items()) if f'{PREFIX}{h}.json' not in have]
    with ThreadPoolExecutor(workers) as pool:
        list(pool.map(lambda hp: _upload(client, bucket, hp[1], f'{PREFIX}{hp[0]}.json', quiet=True), todo))
    return len(todo)


def prune_area_routes(client, bucket: str, keep_hashes: set[str]) -> list[str]:
    """Delete every key under routes/eu/ whose hash is not in keep_hashes; returns the deleted keys."""
    keep = {f'{PREFIX}{h}.json' for h in keep_hashes}
    doomed = [k for k in _list(client, bucket, PREFIX) if k not in keep]
    for i in range(0, len(doomed), 1000):
        client.delete_objects(Bucket=bucket, Delete={'Objects': [{'Key': k} for k in doomed[i:i + 1000]]})
    return doomed
