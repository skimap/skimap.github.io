"""Cuts that follow the official runs: label every mask cell with the run group it lies on, find the
strip where two groups meet, and keep only the cuts that leave no crumbs."""
from __future__ import annotations

import numpy as np
from scipy import ndimage
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import dijkstra
from scipy.spatial import cKDTree
from skimage.morphology import skeletonize

from .officials import OfficialRun, _densify, group_key, pick_group

N8 = np.ones((3, 3), int)
NEIGH = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]


def run_labels(mask, x0, y0, cell, runs: list[OfficialRun], reach_m):
    """An int32 grid: -1 for no run, else an index into the returned list of group keys. A mask cell
    takes the group with most run points within reach_m of its centre; groups within RUN_TIE_SHARE of
    the best tie and the bigger run wins (the same rule as match_segments)."""
    mask = np.asarray(mask, bool)
    labels = np.full(mask.shape, -1, np.int32)
    members: dict = {}
    for r in sorted(runs, key=lambda r: r.id):
        members.setdefault(group_key(r), []).append(r)
    keys = list(members)
    rr, cc = np.nonzero(mask)
    if not len(keys) or not len(rr):
        return labels, keys
    pts = np.stack([x0 + (cc + 0.5) * cell, y0 + (rr + 0.5) * cell], axis=1)
    cand: list[list] = [[] for _ in range(len(rr))]  # per cell: (count, size, id, run, group index)
    for gi, key in enumerate(keys):
        pieces = [(r, _densify(r.xy)) for r in members[key]]
        near = np.zeros(len(rr), bool)
        for r, d in pieces:
            dist, _ = cKDTree(d).query(pts, distance_upper_bound=reach_m)
            near |= np.isfinite(dist)
        idx = np.nonzero(near)[0]
        if not len(idx):
            continue
        cnt = np.zeros(len(idx), int)
        top = [None] * len(idx)
        topn = np.zeros(len(idx), int)
        for r, d in pieces:
            n = cKDTree(d).query_ball_point(pts[idx], reach_m, return_length=True)
            cnt += n
            better = n > topn
            for j in np.nonzero(better)[0]:
                top[j] = r
            topn = np.maximum(topn, n)
        for j, i in enumerate(idx):
            cand[i].append((int(cnt[j]), top[j].size, top[j].id, top[j], gi))
    for i, found in enumerate(cand):
        if found:
            win = pick_group([f[:4] for f in found])
            labels[rr[i], cc[i]] = next(f[4] for f in found if f[3] is win[3])
    return labels, keys


def between_runs(mask, labels):
    """The strip where different labels meet: mask cells with a different run label (not -1) among
    their 8 neighbours. Both sides count, so it is about 2 cells wide."""
    mask = np.asarray(mask, bool)
    labels = np.asarray(labels)
    hit = np.zeros(mask.shape, bool)
    h, w = mask.shape
    for dr, dc in NEIGH:
        a = labels[max(dr, 0):h + min(dr, 0), max(dc, 0):w + min(dc, 0)]
        b = labels[max(-dr, 0):h + min(-dr, 0), max(-dc, 0):w + min(-dc, 0)]
        diff = (a >= 0) & (b >= 0) & (a != b)
        hit[max(-dr, 0):h + min(-dr, 0), max(-dc, 0):w + min(-dc, 0)] |= diff
    return hit & mask & (labels >= 0)


def longest_path_m(piece, cell):
    """Length of the longest path through the skeleton of one piece, in metres (a piece with one
    skeleton pixel counts one cell)."""
    sk = skeletonize(piece)
    pix = np.argwhere(sk)
    n = len(pix)
    if n == 0:
        return 0.0
    if n == 1:
        return cell
    lut = {(int(r), int(c)): i for i, (r, c) in enumerate(pix)}
    rows, cols, wts = [], [], []
    for i, (r, c) in enumerate(pix):
        for dr, dc in NEIGH:
            j = lut.get((int(r) + dr, int(c) + dc))
            if j is not None:
                rows.append(i)
                cols.append(j)
                wts.append(float(np.hypot(dr, dc)))
    g = csr_matrix((wts, (rows, cols)), shape=(n, n))
    d0 = dijkstra(g, indices=0)
    d0[~np.isfinite(d0)] = -1
    d = dijkstra(g, indices=int(np.argmax(d0)))
    d = d[np.isfinite(d)]
    return (float(d.max()) + 1.0) * cell


def keep_long_cuts(mask, strip, cell, min_len_m):
    """The strip reduced to the cuts that leave every piece at least min_len_m long (longest skeleton
    path). A cut is one connected piece of strip; it is made only if it splits its mask component and
    every piece beside it is long enough. Cuts are tried in turn, each on what the earlier ones left."""
    mask = np.asarray(mask, bool)
    strip = np.asarray(strip, bool) & mask
    out = np.zeros(mask.shape, bool)
    if not strip.any():
        return out
    comp, _ = ndimage.label(mask, N8)
    scomp, ns = ndimage.label(strip, N8)
    boxes = ndimage.find_objects(comp)
    by_comp: dict = {}
    for k in range(1, ns + 1):
        by_comp.setdefault(int(comp[scomp == k][0]), []).append(k)
    for ck, ks in by_comp.items():
        b = boxes[ck - 1]
        sl = (slice(max(b[0].start - 1, 0), b[0].stop + 1), slice(max(b[1].start - 1, 0), b[1].stop + 1))
        cur = comp[sl] == ck
        for k in ks:
            cut = (scomp[sl] == k) & cur
            rest = cur & ~cut
            lab, _ = ndimage.label(rest, N8)
            touch = np.unique(lab[ndimage.binary_dilation(cut, N8) & rest])
            if len(touch) < 2:
                continue
            if all(longest_path_m(lab == t, cell) >= min_len_m for t in touch):
                cur = rest
                out[sl] |= cut
    return out
