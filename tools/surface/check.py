"""Quality checks for the segment surfaces: drop-one-pass stability, tilt consistency, verdict
agreement with the signed runs, and the terrain-model rescue.

    python -m tools.surface.check POINTS_CSV [--runs PATH] [--lifts PATH] [--no-divide] [--areas N] [--workers N] [--no-rescue]
                                           [--set NAME=VALUE]... [--seed N]

Drop-one runs on a crop (the dropped pass's bounding box plus CROP_PAD_M) twice, with and without
the pass, and compares every crop segment with enough passes that has a cell within NEAR_M of the
dropped pass. Crops have their own grids, so segments are matched in world metres and each is
mapped to a full-area segment; the figures are per full-area segment, worst case over its drops."""
from __future__ import annotations

import argparse
import json
import multiprocessing as mp
import time
from dataclasses import replace
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree

from tools.surface.area import M_LAT, M_LON, Points, load_points, split_areas, to_lonlat
from tools.surface.colors import grade_of_steepness
from tools.surface.correct import correct_heights
from tools.surface.divide import divide, read_lifts
from tools.surface.grid import fit_surface
from tools.surface.officials import load_runs, match_segments, read_runs
from tools.surface.segments import cut_segments
from tools.surface.shape import streamline
from tools.tilemath import load_config

CROP_PAD_M = 300.0
NEAR_M = 50.0
MAX_PASSES = 15
MIN_SEG_PASSES = 5
STABLE_DELTA = 0.02
TILT_MIN = 0.05
Q_M = 3.0


def chain(a, cfg, dem=None, runs=None, lifts=None):
    """Correction, grid, shape and segments of one area, divided as build_surface does (runs: read_runs
    output, lifts: read_lifts output); matches when runs given."""
    c = correct_heights(a, cfg, dem)
    s = fit_surface(a, c, cfg)
    sh = streamline(s, cfg, None, a)
    rl = load_runs(runs, a) if runs is not None else []
    d = divide(a, c, s, sh, rl, lifts or [], cfg)
    sh = replace(sh, mask=d.mask)
    s.gx = s.gy = s.covered = s.fitted = None
    segs, labels = cut_segments(a, c, s, sh, cfg, rl or None, strip=d.strip)
    s.passes = None
    matches = match_segments(segs, labels, s, rl, cfg) if runs is not None and segs else {}
    return c, s, segs, matches


def _world(lon, lat, ref_lat):
    return np.stack([np.asarray(lon) * M_LON * np.cos(np.radians(ref_lat)),
                     np.asarray(lat) * M_LAT], axis=-1)


def _keys(w):
    q = np.floor(w / Q_M).astype(np.int64)
    return q[:, 0] * (1 << 24) + q[:, 1]


def _seg_dicts(a, s, segs, ref_lat):
    out = []
    nx = s.shape[1]
    for sg in segs:
        cells = np.asarray(sg.cells, np.int64)
        x = s.x0 + (cells % nx + 0.5) * s.cell
        y = s.y0 + (cells // nx + 0.5) * s.cell
        out.append({'avg': sg.avg, 'tilt': sg.tilt, 'passes': sg.passes,
                    'w': _world(*to_lonlat(a, x, y), ref_lat)})
    return out


def _segments(p: Points, cfg, dem, ref_lat, runs=None, lifts=None):
    """Every segment of every area in p: dict(avg, tilt, passes, w=world cell centres)."""
    out = []
    for a in split_areas(p, cfg):
        _, s, segs, _ = chain(a, cfg, dem, runs, lifts)
        out += _seg_dicts(a, s, segs, ref_lat)
    return out


def _lookup(segs):
    """Sorted world-cell keys of the segments and the segment each belongs to."""
    if not segs:
        return np.zeros(0, np.int64), np.zeros(0, np.int64)
    k = np.concatenate([_keys(g['w']) for g in segs])
    i = np.concatenate([np.full(len(g['w']), n) for n, g in enumerate(segs)])
    o = np.argsort(k, kind='stable')
    return k[o], i[o]


def _best_match(seg, lookup_keys, lookup_seg):
    """Index of the segment in the lookup with most cells in common with seg, or None."""
    if len(lookup_keys) == 0:
        return None
    k = _keys(seg['w'])
    pos = np.searchsorted(lookup_keys, k)
    pos[pos == len(lookup_keys)] = 0
    hit = lookup_keys[pos] == k
    if not hit.any():
        return None
    return int(np.bincount(lookup_seg[pos[hit]]).argmax())


def tilt_flips(base, after) -> bool:
    """A sign change of the cross tilt; a segment that lost its tilt counts as no flip."""
    return after is not None and base is not None and base * after < 0


def _compare(base, after, dropped_w, cfg, full_keys, full_seg):
    """Rows (full segment, |d avg| or inf, crop baseline tilt, tilt flipped) for every baseline-crop
    segment with enough passes and a cell within NEAR_M of the dropped pass. Baseline and drop share
    one crop, so crop-edge effects cancel."""
    if len(dropped_w) == 0:
        return []
    tree = cKDTree(dropped_w)
    ak, aseg = _lookup(after)
    rows = []
    for sg in base:
        if sg['passes'] < MIN_SEG_PASSES:
            continue
        if not np.isfinite(tree.query(sg['w'], distance_upper_bound=NEAR_M)[0]).any():
            continue
        fi = _best_match(sg, full_keys, full_seg)
        if fi is None:
            continue
        m = _best_match(sg, ak, aseg)
        if m is None:
            rows.append((fi, float('inf'), sg['tilt'], False))
        else:
            rows.append((fi, abs(after[m]['avg'] - sg['avg']), sg['tilt'], tilt_flips(sg['tilt'], after[m]['tilt'])))
    return rows


def aggregate(rows, full) -> list[dict]:
    """One record per full-area segment that got any comparison: the largest |d avg| over its drops
    (inf if it vanished in one), and whether its tilt sign ever flipped (None when the full-area
    |tilt| is under TILT_MIN)."""
    by = {}
    for fi, delta, _, flip in rows:
        r = by.setdefault(fi, [0.0, False])
        r[0] = max(r[0], delta)
        r[1] = r[1] or bool(flip)
    out = []
    for fi in sorted(by):
        t = full[fi]['tilt']
        out.append({'delta': by[fi][0], 'tilt_base': t,
                    'flip': by[fi][1] if t is not None and abs(t) >= TILT_MIN else None,
                    'lost': by[fi][0] == float('inf')})
    return out


_FULL = None  # (keys, seg index) of the full-area segments; set before the pool forks


def _drop_case(args):
    pts, drop, cfg, dem, ref_lat, runs, lifts = args
    base = _segments(pts, cfg, dem, ref_lat, runs, lifts)
    if not base:
        return []
    keep = pts.d != drop
    rest = Points(pts.d[keep], pts.lon[keep], pts.lat[keep], pts.ele[keep], pts.t[keep])
    after = _segments(rest, cfg, dem, ref_lat, runs, lifts)
    dp = pts.d == drop
    return _compare(base, after, _world(pts.lon[dp], pts.lat[dp], ref_lat), cfg, *_FULL)


def _crop_tasks(a, cfg, dem, max_passes, seed, runs=None, lifts=None):
    lon, lat = to_lonlat(a, a.xy[:, 0], a.xy[:, 1])
    ref_lat = float(a.lat0)
    w = _world(lon, lat, ref_lat)
    ids = np.unique(a.pass_id)
    rng = np.random.default_rng(seed)
    chosen = np.sort(rng.choice(ids, size=min(max_passes, len(ids)), replace=False))
    tasks = []
    for d in chosen:
        pw = w[a.pass_id == d]
        lo, hi = pw.min(axis=0) - CROP_PAD_M, pw.max(axis=0) + CROP_PAD_M
        m = ((w >= lo) & (w <= hi)).all(axis=1)
        pts = Points(a.pass_id[m].astype(np.int64), lon[m], lat[m], a.z[m], a.t[m])
        tasks.append((pts, int(d), cfg, dem, ref_lat, runs, lifts))
    return tasks


def area_cases(a, cfg, dem=None, max_passes=MAX_PASSES, seed=0, workers=1, fsegs=None, runs=None,
               lifts=None) -> list[dict]:
    """drop_one for one area; fsegs are the area's full segment dicts when the caller has them."""
    global _FULL
    if fsegs is None:
        fsegs = _segments(points_of(a), cfg, dem, float(a.lat0), runs, lifts)
    _FULL = _lookup(fsegs)
    tasks = _crop_tasks(a, cfg, dem, max_passes, seed, runs, lifts)
    if workers > 1 and len(tasks) > 1:
        with mp.get_context('fork').Pool(workers) as pool:
            res = pool.map(_drop_case, tasks, chunksize=1)
    else:
        res = [_drop_case(t) for t in tasks]
    return aggregate([r for rs in res for r in rs], fsegs)


def drop_one(points: Points, cfg, area_key=None, dem=None, **kw) -> list[dict]:
    """One record per full-area segment that a sampled drop touched: delta (largest |avg change|
    over its drops, inf when it vanished), tilt_base, flip (None unless |tilt_base| >= TILT_MIN),
    lost."""
    out = []
    for a in split_areas(points, cfg):
        if area_key is None or a.key == area_key:
            out += area_cases(a, cfg, dem, **kw)
    return out


def points_of(a) -> Points:
    return Points(a.pass_id.astype(np.int64), *to_lonlat(a, a.xy[:, 0], a.xy[:, 1]), a.z, a.t)


def stability(points: Points, cfg, area_key=None, dem=None, **kw) -> list[float]:
    return [c['delta'] for c in drop_one(points, cfg, area_key, dem, **kw)]


def share(flags) -> float | None:
    flags = list(flags)
    return sum(flags) / len(flags) if flags else None


def largest_areas(points: Points, cfg, n: int):
    areas = split_areas(points, cfg)
    areas.sort(key=lambda a: -len(np.unique(a.pass_id)))
    return areas[:n]


def full_check(points: Points, runs, cfg, n_areas, dem=None, workers=1, lifts=None, seed=0):
    """Stability, tilt, verdict agreement and rescue counts over the n largest areas."""
    out = {'delta': [], 'flip': [], 'agree': [], 'unreliable': 0, 'rescued': 0, 'passes': 0, 'lost': 0}
    for a in largest_areas(points, cfg, n_areas):
        t0 = time.time()
        c, s, segs, matches = chain(a, cfg, dem, runs, lifts)
        ids = np.unique(a.pass_id)
        out['passes'] += len(ids)
        out['rescued'] += len(c.rescued)
        out['unreliable'] += len({int(p) for p in a.pass_id[~c.reliable]}) + len(c.rescued)
        by_run = {}
        for sg in segs:
            m = matches.get(sg.id)
            if m is not None and m.run is not None and m.run.grade is not None:
                by_run.setdefault(m.run.id, (m.run, []))[1].append(sg)
        for run, group in by_run.values():
            top = max(g.steepest for g in group if np.isfinite(g.steepest)) if any(
                np.isfinite(g.steepest) for g in group) else 0.0
            out['agree'].append(grade_of_steepness(top) == run.grade)
        cases = area_cases(a, cfg, dem, workers=workers, fsegs=_seg_dicts(a, s, segs, float(a.lat0)),
                           runs=runs, lifts=lifts, seed=seed)
        out['delta'] += [x['delta'] for x in cases]
        out['flip'] += [x['flip'] for x in cases if x['flip'] is not None]
        out['lost'] += sum(x['lost'] for x in cases)
        print(f'check: area {a.key} passes={len(ids)} segments={len(segs)} cases={len(cases)} '
              f'rescued={len(c.rescued)} {time.time() - t0:.0f}s', flush=True)
    return out


def summary(r: dict) -> dict:
    d = np.array(r['delta'])
    flips = r['flip']
    return {'stability': share(d < STABLE_DELTA) if len(d) else None, 'cases': len(d), 'lost': r['lost'],
            'tilt': None if not flips else 1 - sum(flips) / len(flips), 'tilt_cases': len(flips),
            'verdict': share(r['agree']), 'verdict_runs': len(r['agree']),
            'rescued': r['rescued'], 'unreliable': r['unreliable'], 'passes': r['passes']}


def override(cfg: dict, items) -> dict:
    """cfg with NAME=VALUE items applied (VALUE is JSON); ValueError for a name cfg has not."""
    out = dict(cfg)
    for item in items:
        name, eq, value = item.partition('=')
        if not eq or name not in cfg:
            raise ValueError(f'{item}: not NAME=VALUE with a surface setting')
        out[name] = json.loads(value)
    return out


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('points')
    ap.add_argument('--runs', type=Path)
    ap.add_argument('--lifts', type=Path, help='lifts.geojson: surface lifts cut segments when lift_splits or divide is on')
    ap.add_argument('--no-divide', action='store_true', help='cfg divide and lift_splits off: the segments as they were')
    ap.add_argument('--areas', type=int, default=10)
    ap.add_argument('--workers', type=int, default=1)
    ap.add_argument('--no-rescue', action='store_true', help='skip the run with the terrain-model rescue on')
    ap.add_argument('--set', action='append', default=[], metavar='NAME=VALUE', help='change a surface setting')
    ap.add_argument('--seed', type=int, default=0, help='picks the passes that are dropped')
    args = ap.parse_args(argv)
    cfg = load_config()['surface']
    if args.no_divide:
        cfg = dict(cfg, divide=False, lift_splits=False)
    try:
        cfg = override(cfg, args.set)
    except ValueError as e:
        ap.error(str(e))
    if any(item.startswith('dem_rescue=') for item in args.set):
        ap.error('dem_rescue is set by the check itself: see --no-rescue')
    points = load_points(Path(args.points))
    runs = read_runs(args.runs) if args.runs else None
    lifts = read_lifts(args.lifts) if args.lifts else None
    modes = [('rescue off', dict(cfg, dem_rescue=False), None)]
    if not args.no_rescue:
        from tools.build_hillshade import dem_heights
        modes.append(('rescue on', dict(cfg, dem_rescue=True), dem_heights))
    for name, c, dem in modes:
        t0 = time.time()
        r = summary(full_check(points, runs, c, args.areas, dem, args.workers, lifts, args.seed))
        pct = lambda v: 'n/a' if v is None else f'{100 * v:.1f}%'  # noqa: E731
        print(f'{name}: stability {pct(r["stability"])} of {r["cases"]} segment cases '
              f'(vanished {r["lost"]}); tilt consistency {pct(r["tilt"])} of {r["tilt_cases"]}; '
              f'verdict agreement {pct(r["verdict"])} of {r["verdict_runs"]} runs; '
              f'rescued {r["rescued"]} of {r["unreliable"]} unreliable passes ({r["passes"]} passes); '
              f'{time.time() - t0:.0f}s')


if __name__ == '__main__':
    main()
