"""E1: a junction is where the set of passes along a slope changes.

Along each stream of the baseline rules, 20 m slices are compared: the Jaccard overlap of the passes through them.
A pass counts as joining or leaving only with 60 m of its own track outside the stream's ground just before or
after, so a recording that starts or stops mid-slope changes nothing.

    python e1_passset.py WORK RUNS_GEOJSON OUT_DIR
"""
import sys

import numpy as np

import score
import streams
from streams import STEP, headings, off

SLICE = 20.0
OWN = int(60 / STEP)
ALIGNED = np.radians(45)
DEFAULTS = {'change': .2, 'passes': 2}   # 1 - Jaccard of the slices either side; passes that change
SETTINGS = [DEFAULTS, {'change': .1, 'passes': 2}, {'change': .35, 'passes': 2}, {'change': .2, 'passes': 3},
            {'change': .2, 'passes': 1}]


def stretches(sm, arm, cell_of):
    """Every pass's ways along one stream: (pass, first slice, last slice, joined at, left at)."""
    at = np.full(max(cell_of.max(), arm.cells.max()) + 1, -1.0)
    at[arm.cells] = arm.at
    s_at = at[cell_of]
    ph = headings(arm.path)
    starts = np.r_[0, np.flatnonzero(np.diff(sm.w)) + 1, len(sm.w)]
    for lo, hi in zip(starts[:-1], starts[1:]):
        on = lo + np.flatnonzero(s_at[lo:hi] >= 0)
        if not len(on):
            continue
        # under 60 m outside is not leaving
        for run in np.split(on, np.flatnonzero(np.diff(on) > OWN) + 1):
            along = s_at[run]
            turn = off(sm.h[run], ph[np.minimum((along / STEP).astype(int), len(ph) - 1)])
            if len(run) < 4 or np.median(turn) > ALIGNED:
                continue
            i, j = run[turn <= ALIGNED][[0, -1]]
            yield (int(sm.w[lo]), int(s_at[i] // SLICE), int(s_at[j] // SLICE),
                   sm.xy[i] if i - lo >= OWN else None, sm.xy[j] if hi - 1 - j >= OWN else None)


def changes(got, cfg):
    """(strength, x, y) where enough of a stream's passes join or leave, the strongest first."""
    if not got:
        return []
    out = []
    for k in range(1, max(g[2] for g in got) + 1):
        near = range(k - 1, k + 2)          # 60 m: passes do not all turn off at one spot
        moved = {w: xy for w, a, b, xy, _ in got if xy is not None and a in near}
        moved.update({w: xy for w, a, b, _, xy in got if xy is not None and b in near})
        if len(moved) < cfg['passes']:
            continue
        stay = {w for w, a, b, *_ in got if a <= k - 1 and b >= k} - set(moved)
        change = len(moved) / (len(moved) + len(stay))
        if change >= cfg['change']:
            out.append((change * len(moved), *np.mean(list(moved.values()), axis=0)))
    return sorted(out, reverse=True)


def apart(found, gap):
    """The strongest points, none within gap of a stronger one."""
    kept = []
    for _, x, y in sorted(found, reverse=True):
        if all(np.hypot(x - a, y - b) > gap for a, b in kept):
            kept.append((x, y))
    return kept


def find(a, z, mask, x0, y0, cell, cfg=None, runs=None):
    cfg = {**DEFAULTS, **(cfg or {})}
    arms, _ = streams.find(a, z, mask, x0, y0, cell, None, runs)
    sm = streams.Samples(a, z)
    ny, nx = mask.shape
    i = np.floor((sm.xy[:, 0] - x0) / cell).astype(int)
    j = np.floor((sm.xy[:, 1] - y0) / cell).astype(int)
    cell_of = np.where((i >= 0) & (i < nx) & (j >= 0) & (j < ny), j * nx + i, mask.size)
    found = []
    for arm in arms:
        if arm.kind != 'run' or not len(arm.cells) or len(arm.path) < 2:
            continue
        found += changes(list(stretches(sm, arm, cell_of)), cfg)
    return apart(found, 60.0)


if __name__ == '__main__':
    score.bench('E1', SETTINGS, find, *sys.argv[1:4])
