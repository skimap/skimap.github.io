"""E2: lay the passes out in x, y and heading, and find the areas of each heading layer.

12 layers, 30 degrees apart, each 60 degrees wide, so neighbours overlap by half. An area is separate with 60 m of
ground of its own; areas of nearly the same passes are one line (a bend). A junction is where two separate lines
share ground, at the tip where their own ground begins.

    python e2_layers.py WORK RUNS_GEOJSON OUT_DIR
"""
import sys

import numpy as np
from scipy import ndimage

import score
import streams

LAYERS = 12
HALF_WIDTH = np.radians(30)
GRID = 5.0
REACH = 8.0          # a pass covers the ground this close to it
OWN_M = 60.0
N8 = np.ones((3, 3), int)
DEFAULTS = {'same_share': .8, 'layer_passes': 2}   # pass-set Jaccard that makes one line; passes that make ground
# the five settings tried, the chosen one first
SETTINGS = [DEFAULTS, {'same_share': .6}, {'same_share': .4}, {'same_share': .6, 'layer_passes': 1},
            {'same_share': .6, 'layer_passes': 3}]


def extent(cells, shape):
    """Longest side, in metres, of the largest connected piece of a set of flat cell indices."""
    if not len(cells):
        return 0.0
    j, i = np.unravel_index(cells, shape)
    g = np.zeros((np.ptp(j) + 1, np.ptp(i) + 1), bool)
    g[j - j.min(), i - i.min()] = True
    lab, _ = ndimage.label(g, N8)
    return GRID * max(max(a.stop - a.start, b.stop - b.start) for a, b in ndimage.find_objects(lab))


def own_ground(one, two, shape):
    """The cells of `one` outside `two` that make pieces 60 m long, as a picture."""
    g = np.zeros(shape, bool)
    g.ravel()[np.setdiff1d(one, two)] = True
    lab, _ = ndimage.label(g, N8)
    for k, box in enumerate(ndimage.find_objects(lab), start=1):
        if GRID * max(x.stop - x.start for x in box) < OWN_M:
            g[box] &= lab[box] != k
    return g


def near(a, b):
    """Layers apart, round the circle."""
    return min((a - b) % LAYERS, (b - a) % LAYERS)


def layer_areas(sm, cfg):
    """(layer, cells, passes) of every connected area of every heading layer, on a 5 m grid; and the grid."""
    lo = sm.xy.min(0) - 2 * REACH
    nx, ny = ((sm.xy.max(0) + 2 * REACH - lo) / GRID).astype(int) + 1
    r = int(np.ceil(REACH / GRID))
    steps = [(di, dj) for di in range(-r, r + 1) for dj in range(-r, r + 1) if np.hypot(di, dj) * GRID <= REACH]
    ij = ((sm.xy - lo) / GRID).astype(int)
    nw = int(sm.w.max()) + 1
    out = []
    for layer in range(LAYERS):
        m = streams.off(sm.h, layer * 2 * np.pi / LAYERS) <= HALF_WIDTH
        if not m.any():
            continue
        key = np.unique(np.concatenate([((ij[m, 1] + dj) * nx + ij[m, 0] + di) * nw + sm.w[m] for di, dj in steps]))
        cell, who = key // nw, key % nw
        ground = np.bincount(cell, minlength=nx * ny).reshape(ny, nx) >= cfg['layer_passes']
        lab, n = ndimage.label(ground, N8)
        of = lab.ravel()[cell]
        for k in range(1, n + 1):
            cells = np.unique(cell[of == k])
            if extent(cells, (ny, nx)) >= OWN_M:
                out.append((layer, cells, np.unique(who[of == k])))
    return out, (ny, nx), lo


def lines(areas, shape, cfg):
    """Drop the areas with no ground of their own, then join those that carry the same passes."""
    kept = sorted(range(len(areas)), key=lambda k: len(areas[k][1]))
    for k in list(kept):
        layer, cells, _ = areas[k]
        others = [areas[o][1] for o in kept if o != k and near(areas[o][0], layer) <= 1]
        if others and extent(np.setdiff1d(cells, np.concatenate(others)), shape) < OWN_M:
            kept.remove(k)
    line = {k: k for k in kept}

    def top(k):
        while line[k] != k:
            k = line[k]
        return k
    for n, p in enumerate(kept):
        for q in kept[n + 1:]:
            a, b = areas[p], areas[q]
            if near(a[0], b[0]) <= 2 and len(np.intersect1d(a[1], b[1])):
                shared = len(np.intersect1d(a[2], b[2]))
                if shared / (len(a[2]) + len(b[2]) - shared) >= cfg['same_share']:
                    line[top(p)] = top(q)
    return kept, {k: top(k) for k in kept}


def find(a, z, mask, x0, y0, cell, cfg=None, runs=None):
    cfg = {**DEFAULTS, **(cfg or {})}
    areas, shape, lo = layer_areas(streams.Samples(a, z), cfg)
    kept, line = lines(areas, shape, cfg)
    ground = {}
    for k in kept:
        ground.setdefault(line[k], []).append(areas[k][1])
    ground = {k: np.unique(np.concatenate(v)) for k, v in ground.items()}
    found = []
    for n, p in enumerate(kept):
        for q in kept[n + 1:]:
            # opposite headings are two ways along one place, not a junction
            if line[p] == line[q] or near(areas[p][0], areas[q][0]) > 4:
                continue
            both = np.intersect1d(areas[p][1], areas[q][1])
            if not len(both):
                continue
            one, two = ground[line[p]], ground[line[q]]
            own = own_ground(one, two, shape), own_ground(two, one, shape)
            if not (own[0].any() and own[1].any()):
                continue
            # where both lines' own ground begins: the crotch of a join or a split, not the whole shared strip
            tip = ndimage.binary_dilation(own[0], N8, 3) & ndimage.binary_dilation(own[1], N8, 3)
            at_tip = both[tip.ravel()[both]]
            j, i = np.unravel_index(at_tip if len(at_tip) else both, shape)
            found.append((len(both), lo[0] + (i.mean() + .5) * GRID, lo[1] + (j.mean() + .5) * GRID))
    kept_points = []
    for _, x, y in sorted(found, reverse=True):
        if all(np.hypot(x - u, y - v) > 60 for u, v in kept_points):
            kept_points.append((x, y))
    return kept_points


if __name__ == '__main__':
    score.bench('E2', SETTINGS, find, *sys.argv[1:4])
