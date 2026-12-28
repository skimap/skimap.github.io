"""How well the segments follow the official runs, before and after the divide step.

    python -m tools.surface.runs_report POINTS_CSV --runs PATH [--lifts PATH] [--off]

Prints the segments, the share lying on two or more run groups (at least SHARE_MIN of a segment's own
cells each within REACH_M of two groups, a cell belonging to its nearest group), median and 90th
percentile width, the divide counts and the time the divide step took. --off sets cfg divide false:
the "before" figures, measured by the same code."""
from __future__ import annotations

import argparse
import time
from dataclasses import replace
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree

from tools.surface.area import load_points, split_areas
from tools.surface.correct import correct_heights
from tools.surface.divide import ZERO_STATS, divide, read_lifts
from tools.surface.grid import fit_surface
from tools.surface.officials import _densify, group_key, load_runs, read_runs
from tools.surface.segments import cut_segments
from tools.surface.shape import streamline
from tools.tilemath import load_config

REACH_M = 40.0
SHARE_MIN = 0.2


def on_runs(segs, s, runs) -> list[int]:
    """Per segment: the number of run groups with at least SHARE_MIN of the segment's own cells within
    REACH_M (each cell counted for the group of its nearest run point)."""
    groups: dict = {}
    for r in runs:
        groups.setdefault(group_key(r), []).append(_densify(r.xy))
    if not groups:
        return [0] * len(segs)
    pts = np.concatenate([np.concatenate(v) for v in groups.values()])
    gid = np.concatenate([np.full(sum(len(x) for x in v), i) for i, v in enumerate(groups.values())])
    tree = cKDTree(pts)
    nx = s.shape[1]
    out = []
    for sg in segs:
        cells = np.asarray(sg.cells)
        r, c = cells // nx, cells % nx
        xy = np.stack([s.x0 + (c + 0.5) * s.cell, s.y0 + (r + 0.5) * s.cell], axis=1)
        d, i = tree.query(xy, distance_upper_bound=REACH_M)
        ok = np.isfinite(d)
        cnt = np.bincount(gid[i[ok]], minlength=len(groups)) / len(cells) if ok.any() else np.zeros(1)
        out.append(int((cnt >= SHARE_MIN).sum()))
    return out


def report(points_csv, runs_path, lifts_path, cfg, label=''):
    cfg = dict(cfg)
    areas = split_areas(load_points(Path(points_csv)), cfg)
    runs = read_runs(runs_path)
    lifts = read_lifts(lifts_path) if lifts_path and (cfg.get('divide') or cfg.get('lift_splits')) else []
    tot = {k: 0 for k in ZERO_STATS}
    n_seg, multi, widths, t_div = 0, 0, [], 0.0
    for a in areas:
        c = correct_heights(a, cfg, None)
        s = fit_surface(a, c, cfg)
        sh = streamline(s, cfg, None, a)
        rl = load_runs(runs, a)
        t0 = time.time()
        d = divide(a, c, s, sh, rl, lifts, cfg)
        t_div += time.time() - t0
        for k in tot:
            tot[k] += d.stats[k]
        sh = replace(sh, mask=d.mask)
        s.gx = s.gy = s.fitted = s.covered = None
        segs, _ = cut_segments(a, c, s, sh, cfg, strip=d.strip)
        n_seg += len(segs)
        widths += [sg.width_m for sg in segs]
        multi += sum(1 for n in on_runs(segs, s, rl) if n >= 2)
    w = np.asarray(widths) if widths else np.zeros(1)
    res = {'areas': len(areas), 'segments': n_seg, 'multi': multi, 'share': multi / max(n_seg, 1),
           'median_m': float(np.median(w)), 'p90_m': float(np.percentile(w, 90)), 'divide_s': t_div, **tot}
    print(f'{label}areas={res["areas"]} segments={n_seg} on>=2 runs={multi} ({100 * res["share"]:.0f}%) '
          f'width median={res["median_m"]:.0f} m p90={res["p90_m"]:.0f} m | run_cuts={tot["run_cuts"]} '
          f'lift_cuts={tot["lift_cuts"]} lift_parts_crossed={tot["lift_parts_crossed"]} '
          f'trimmed_cells={tot["trimmed_cells"]} | divide step {t_div:.1f}s')
    return res


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('points')
    ap.add_argument('--runs', type=Path, required=True)
    ap.add_argument('--lifts', type=Path)
    ap.add_argument('--off', action='store_true', help='divide off: the "before" figures')
    args = ap.parse_args(argv)
    cfg = load_config()['surface']
    if args.off:
        cfg = dict(cfg, divide=False)
    report(args.points, args.runs, args.lifts, cfg, 'off: ' if args.off else 'on: ')


if __name__ == '__main__':
    main()
