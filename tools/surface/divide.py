"""Cuts that follow the official runs: label every mask cell with the run group it lies on, find the
strip where two groups meet, and keep only the cuts that leave no crumbs."""
from __future__ import annotations

import numpy as np
from scipy import ndimage
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import dijkstra
from skimage.morphology import skeletonize

from .shape import THIN_SIGMA, _nsmooth
from .officials import RUN_TIE_SHARE, OfficialRun, _densify, group_key, pick_group

N8 = np.ones((3, 3), int)
NEIGH = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]


def _points_in_reach(d, x0, y0, cell, reach_m, cellid):
    """For one run's points d (n, 2): the mask cells (indices into cellid's cells) with at least one
    point within reach_m of their centre, and for each the number of such points."""
    h, w = cellid.shape
    k = int(np.ceil(reach_m / cell)) + 1
    off = np.arange(-k, k + 1)
    dr, dc = np.meshgrid(off, off, indexing='ij')
    dr, dc = dr.ravel(), dc.ravel()
    col0 = np.floor((d[:, 0] - x0) / cell).astype(np.int64)
    row0 = np.floor((d[:, 1] - y0) / cell).astype(np.int64)
    flat = []
    step = max(1, 2_000_000 // len(dr))
    for s in range(0, len(d), step):
        c = col0[s:s + step, None] + dc
        r = row0[s:s + step, None] + dr
        ex = x0 + (c + 0.5) * cell - d[s:s + step, 0, None]
        ey = y0 + (r + 0.5) * cell - d[s:s + step, 1, None]
        ok = (ex * ex + ey * ey <= reach_m * reach_m) & (c >= 0) & (c < w) & (r >= 0) & (r < h)
        flat.append(r[ok] * w + c[ok])
    flat = np.concatenate(flat) if flat else np.zeros(0, np.int64)
    ids = cellid.ravel()[flat]
    ids = ids[ids >= 0]
    cells, n = np.unique(ids, return_counts=True)
    return cells, n


def run_labels(mask, x0, y0, cell, runs: list[OfficialRun], reach_m):
    """An int32 grid: -1 for no run, else an index into the returned list of group keys. A mask cell
    takes the group with most run points within reach_m of its centre; groups within RUN_TIE_SHARE of
    the best tie and the bigger run wins (the same rule as match_segments, see pick_group).
    The pieces of one group sum their point counts. match_segments counts a cell once however many
    pieces reach it; for the tie that makes no practical difference."""
    mask = np.asarray(mask, bool)
    labels = np.full(mask.shape, -1, np.int32)
    members: dict = {}
    for r in sorted(runs, key=lambda r: r.id):
        members.setdefault(group_key(r), []).append(r)
    keys = list(members)
    rr, cc = np.nonzero(mask)  # row-major, so rows are sorted
    if not len(keys) or not len(rr):
        return labels, keys
    cellid = np.full(mask.shape, -1, np.int64)
    cellid[rr, cc] = np.arange(len(rr))
    size_rank = {s: i for i, s in enumerate(sorted({r.size for r in runs}))}
    id_rank = {s: i for i, s in enumerate(sorted({r.id for r in runs}))}
    near = []  # per group: (cell indices, count, size rank of the top piece, id rank of the top piece)
    best = np.zeros(len(rr), np.int64)
    for key in keys:
        idx_all, cnt_all, top_n, top_r = None, None, None, None
        for r in members[key]:
            d = _densify(r.xy)
            sub, n = _points_in_reach(d, x0, y0, cell, reach_m, cellid)
            if not len(sub):
                continue
            if idx_all is None:
                idx_all, cnt_all = sub, n.astype(np.int64)
                top_n = n.astype(np.int64)
                top_s, top_i = (np.full(len(sub), size_rank[r.size]), np.full(len(sub), id_rank[r.id]))
                continue
            # merge this piece into the group's cells
            allidx = np.union1d(idx_all, sub)
            m = len(allidx)
            cnt = np.zeros(m, np.int64)
            tn = np.zeros(m, np.int64)
            ts = np.zeros(m, np.int64)
            ti = np.zeros(m, np.int64)
            pos = np.searchsorted(allidx, idx_all)
            cnt[pos], tn[pos], ts[pos], ti[pos] = cnt_all, top_n, top_s, top_i
            pos = np.searchsorted(allidx, sub)
            cnt[pos] += n
            better = n > tn[pos]
            tn[pos[better]] = n[better]
            ts[pos[better]] = size_rank[r.size]
            ti[pos[better]] = id_rank[r.id]
            idx_all, cnt_all, top_n, top_s, top_i = allidx, cnt, tn, ts, ti
        if idx_all is None:
            near.append(None)
            continue
        near.append((idx_all, cnt_all, top_s, top_i))
        best[idx_all] = np.maximum(best[idx_all], cnt_all)
    # the tie rule, lexicographic min over (size, -count, id) among groups within RUN_TIE_SHARE of the best
    win = np.full(len(rr), -1, np.int32)
    ws = np.zeros(len(rr), np.int64)
    wc = np.zeros(len(rr), np.int64)
    wi = np.zeros(len(rr), np.int64)
    for gi, g in enumerate(near):
        if g is None:
            continue
        idx, cnt, ts, ti = g
        ok = cnt >= RUN_TIE_SHARE * best[idx]
        idx, cnt, ts, ti = idx[ok], cnt[ok], ts[ok], ti[ok]
        cur = win[idx]
        less = ((ts < ws[idx]) | ((ts == ws[idx]) & ((cnt > wc[idx]) | ((cnt == wc[idx]) & (ti < wi[idx]))))) | (cur < 0)
        idx = idx[less]
        win[idx], ws[idx], wc[idx], wi[idx] = gi, ts[less], cnt[less], ti[less]
    labels[rr, cc] = win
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
    n = int(sk.sum())
    if n == 0:
        return 0.0
    if n == 1:
        return cell
    ids = np.full(sk.shape, -1, np.int64)
    ids[sk] = np.arange(n)
    h, w = sk.shape
    rows, cols, wts = [], [], []
    for dr, dc in NEIGH:
        a = ids[max(-dr, 0):h - max(dr, 0), max(-dc, 0):w - max(dc, 0)]
        b = ids[max(dr, 0):h - max(-dr, 0), max(dc, 0):w - max(-dc, 0)]
        ok = (a >= 0) & (b >= 0)
        rows.append(a[ok])
        cols.append(b[ok])
        wts.append(np.full(int(ok.sum()), float(np.hypot(dr, dc))))
    g = csr_matrix((np.concatenate(wts), (np.concatenate(rows), np.concatenate(cols))), shape=(n, n))
    d0 = dijkstra(g, indices=0)
    d0[~np.isfinite(d0)] = -1
    d = dijkstra(g, indices=int(np.argmax(d0)))
    d = d[np.isfinite(d)]
    return (float(d.max()) + 1.0) * cell


def _piece_lengths(rest, cell, need):
    """{piece label: longest skeleton path in m} for the labelled pieces in need."""
    lab, n = ndimage.label(rest, N8)
    out = {}
    area = np.bincount(lab.ravel(), minlength=n + 1)
    for k, box in enumerate(ndimage.find_objects(lab), start=1):
        if k not in need:
            continue
        if area[k] * cell * 1.5 < need[k]:  # a diagonal step is 1.41 cells, so the path is under 1.5 * cells
            out[k] = area[k] * cell
            continue
        sl = (slice(max(box[0].start - 1, 0), box[0].stop + 1), slice(max(box[1].start - 1, 0), box[1].stop + 1))
        out[k] = longest_path_m(lab[sl] == k, cell)
    return lab, out


def keep_long_cuts(mask, strip, cell, min_len_m):
    """The strip reduced to the cuts that leave every piece at least min_len_m long (longest skeleton
    path). A cut is one connected piece of strip. It is kept only if it separates the mask (it touches
    at least two pieces) and every piece it touches is long enough. Cuts that fail are dropped, their
    cells rejoin the mask, and the rest are checked again against the merged pieces, until none fails."""
    mask = np.asarray(mask, bool)
    strip = np.asarray(strip, bool) & mask
    if not strip.any():
        return np.zeros(mask.shape, bool)
    scomp, ns = ndimage.label(strip, N8)
    alive = np.ones(ns + 1, bool)
    alive[0] = False
    h, w = mask.shape
    while True:
        cuts = alive[scomp]
        lab, _ = ndimage.label(mask & ~cuts, N8)
        pairs = []  # (cut, piece) for cells of a cut next to a piece
        for dr, dc in NEIGH:
            a = scomp[max(-dr, 0):h - max(dr, 0), max(-dc, 0):w - max(dc, 0)]
            b = lab[max(dr, 0):h - max(-dr, 0), max(dc, 0):w - max(-dc, 0)]
            ok = (a > 0) & alive[a] & (b > 0)
            pairs.append(a[ok].astype(np.int64) * (lab.max() + 1) + b[ok])
        pairs = np.unique(np.concatenate(pairs)) if pairs else np.zeros(0, np.int64)
        m = int(lab.max()) + 1
        cut_of, piece_of = pairs // m, pairs % m
        need = {int(p): min_len_m for p in np.unique(piece_of)}
        _, length = _piece_lengths(mask & ~cuts, cell, need)
        short = sorted(p for p, v in length.items() if v < min_len_m)
        npieces = np.bincount(cut_of, minlength=ns + 1)
        bad = (npieces < 2) & alive
        # one cut per short piece: the one with the fewest strip cells (ties: lowest id), so the
        # boundary between the runs on either side of a short piece survives
        size = np.bincount(scomp.ravel(), minlength=ns + 1)
        for p in short:
            mine = np.unique(cut_of[piece_of == p])
            if bad[mine].any():
                continue
            bad[min(mine, key=lambda c: (size[c], c))] = True
        if not bad.any():
            return alive[scomp]
        alive &= ~bad
        if not alive.any():
            return np.zeros(mask.shape, bool)




def _touching(piece, other_ids, npieces):
    """Per piece (labels 1..npieces of the grid piece): how many distinct ids (> 0 in other_ids) of
    cells in other_ids lie 8-next to one of its cells."""
    h, w = piece.shape
    pairs = []
    for dr, dc in NEIGH:
        a = piece[max(-dr, 0):h - max(dr, 0), max(-dc, 0):w - max(dc, 0)]
        b = other_ids[max(dr, 0):h - max(-dr, 0), max(dc, 0):w - max(-dc, 0)]
        ok = (a > 0) & (b > 0)
        pairs.append(a[ok].astype(np.int64) * (int(other_ids.max()) + 1) + b[ok])
    pairs = np.unique(np.concatenate(pairs)) if pairs else np.zeros(0, np.int64)
    return np.bincount(pairs // (int(other_ids.max()) + 1), minlength=npieces + 1)


def trim_fringe(mask, passes, labels, cfg):
    """(kept mask, removed cells): drop thin fringes of stray tracks beside a well-skied band.
    Smoothed pass counts p (_nsmooth, THIN_SIGMA, as streamline does for thin). A candidate band cell
    has p >= thin_passes (or, where a component never reaches that, 0.8 of its own peak, so small samples
    still have a band). The reference is the mean p of candidates within fringe_m (a disk convolution, not
    a median: a median filter is too slow on millions of cells). Core: p >= fringe_ratio * reference.
    A piece of non-core mask is removed when at least fringe_share of it lies within fringe_m of the core,
    unless it touches two separate core areas or the cores of two run groups (a link). A mask component
    with no core is left alone. Distance to the core is not limited to the piece's own component."""
    mask = np.asarray(mask, bool)
    cell = float(cfg['cell_m'])
    if not mask.any():
        return mask.copy(), np.zeros(mask.shape, bool)
    p, _ = _nsmooth(np.asarray(passes, np.float32), mask.astype(np.float32), THIN_SIGMA)
    p = np.where(mask, p, np.float32(0))
    comp, nc = ndimage.label(mask, N8)
    peak = np.zeros(nc + 1, np.float32)
    peak[1:] = ndimage.maximum(p, comp, np.arange(1, nc + 1))
    cand = mask & (p >= np.minimum(np.float32(cfg['thin_passes']), np.float32(0.8) * peak[comp]))
    r = int(np.ceil(cfg['fringe_m'] / cell))
    yy, xx = np.ogrid[-r:r + 1, -r:r + 1]
    disk = ((yy * yy + xx * xx) * cell * cell <= cfg['fringe_m'] ** 2).astype(np.float32)
    num = ndimage.convolve(np.where(cand, p, np.float32(0)), disk, mode='constant')
    den = ndimage.convolve(cand.astype(np.float32), disk, mode='constant')
    ref = np.where(den > 0.5, num / np.maximum(den, 1), np.float32(np.nan))
    core = mask & (p >= cfg['fringe_ratio'] * ref)  # nan reference: not core
    has_core = np.zeros(nc + 1, bool)
    has_core[1:] = ndimage.maximum(core, comp, np.arange(1, nc + 1)) > 0
    nonc = mask & ~core & has_core[comp]
    if not nonc.any() or not core.any():
        return mask.copy(), np.zeros(mask.shape, bool)
    piece, npc = ndimage.label(nonc, N8)
    near = ndimage.distance_transform_edt(~core) * cell <= cfg['fringe_m']
    cnt = np.bincount(piece.ravel(), minlength=npc + 1)
    inn = np.bincount(piece.ravel(), weights=near.ravel(), minlength=npc + 1)
    fringe = inn >= cfg['fringe_share'] * np.maximum(cnt, 1)
    # links: touching two core areas, or the cores of two run groups
    core_id, ncore = ndimage.label(core, N8)
    link = _touching(piece, core_id, npc) >= 2
    lab = np.asarray(labels)
    grp = np.where(core & (lab >= 0), lab + 1, 0).astype(np.int64)
    link |= _touching(piece, grp, npc) >= 2
    drop = fringe & ~link
    drop[0] = False
    removed = drop[piece] & nonc
    return mask & ~removed, removed
