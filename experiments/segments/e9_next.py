"""E9: a junction is where it is uncertain where skiers go next, or where they came from.

For each 20 m cell (40 m where under 6 passes) the spot every pass is at some way further on (and further back) is
taken. Spots in touching cells are one choice; a choice needs two passes. Two choices with enough entropy is a
junction, placed where the two groups of passes part. A side line of one pass cannot make two, so there E1's answer
is used (one pass enough), but only where that side line lies on an official run.

    python e9_next.py WORK RUNS_GEOJSON OUT_DIR
"""
import sys

import numpy as np
from scipy.cluster.hierarchy import fcluster, linkage
from scipy.spatial import cKDTree

import e1_passset
import score
import streams
from e1_passset import apart
from streams import STEP

CELL = 20.0
FEW = 6
EACH = 2             # passes each way
DEFAULTS = {'reach_m': 60.0, 'link_m': 25.0, 'entropy': .8}
# the five settings tried, the chosen one first
SETTINGS = [DEFAULTS, {'entropy': .5}, {'entropy': .5, 'reach_m': 40.0}, {'entropy': .5, 'reach_m': 100.0},
            {'entropy': .5, 'link_m': 35.0}]


def choices(spots, link):
    """Groups of spots that touch, only those with two passes or more."""
    if len(spots) < 2 * EACH:
        return []
    lab = fcluster(linkage(spots, 'single'), link, 'distance')
    groups = [np.flatnonzero(lab == k) for k in np.unique(lab)]
    return sorted([g for g in groups if len(g) >= EACH], key=len, reverse=True)


def entropy(groups):
    p = np.array([len(g) for g in groups], float)
    p /= p.sum()
    return float(-(p * np.log2(p)).sum())


def find(a, z, mask, x0, y0, cell, cfg=None, runs=None):
    cfg = {**DEFAULTS, **(cfg or {})}
    sm = streams.Samples(a, z)
    starts = np.r_[0, np.flatnonzero(np.diff(sm.w)) + 1, len(sm.w)]
    lo, hi = np.repeat(starts[:-1], np.diff(starts)), np.repeat(starts[1:], np.diff(starts))
    reach = int(cfg['reach_m'] / STEP)
    tree = cKDTree(sm.xy)
    found = []
    for c in np.unique(np.floor((sm.xy - (x0, y0)) / CELL).astype(int), axis=0):
        mid = (x0, y0) + (c + .5) * CELL
        for half in (CELL / 2, CELL):
            s = np.array(tree.query_ball_point(mid, half, p=np.inf), int)
            s = s[np.argsort(np.hypot(*(sm.xy[s] - mid).T), kind='stable')]
            s = s[np.unique(sm.w[s], return_index=True)[1]]      # the nearest sample of every pass
            if len(s) >= FEW:
                break
        if len(s) < 2 * EACH:
            continue
        way = np.arctan2(np.sin(sm.h[s]).sum(), np.cos(sm.h[s]).sum())
        s = s[streams.off(sm.h[s], way) <= np.pi / 2]           # the other way up a two-way link is no choice
        for d in (1, -1):   # where they go, where they came from
            on = s[(s + d * reach >= lo[s]) & (s + d * reach < hi[s])]   # a recording that ends is no choice
            groups = choices(sm.xy[on + d * reach], cfg['link_m'])
            if len(groups) < 2 or entropy(groups) < cfg['entropy']:
                continue
            one, two = on[groups[0]], on[groups[1]]
            for m in range(reach + 1):
                u, v = sm.xy[one + d * m].mean(0), sm.xy[two + d * m].mean(0)
                if np.hypot(*(u - v)) > cfg['link_m']:
                    break
            found.append((entropy(groups) * len(on), *((u + v) / 2)))
    found = apart(found, 60.0)
    if not runs:
        return found
    lone = e1_passset.find(a, z, mask, x0, y0, cell, {'passes': 1}, runs, streams.official_lookup(runs))
    return found + [(x, y) for x, y in lone if all(np.hypot(x - u, y - v) > 60 for u, v in found)]


if __name__ == '__main__':
    score.bench('E9', SETTINGS, find, *sys.argv[1:4])
