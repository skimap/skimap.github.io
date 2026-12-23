"""Cuts that follow the official runs: label every mask cell with the run group it lies on, find the
strip where two groups meet, and keep only the cuts that leave no crumbs."""
from __future__ import annotations

import json
from dataclasses import dataclass, field
from functools import partial
from pathlib import Path

import numpy as np
from scipy import ndimage
from scipy.spatial import cKDTree
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import dijkstra
from skimage.morphology import skeletonize

from .area import to_xy
from .colors import RISE_BELOW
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


def keep_long_cuts(mask, strip, cell, min_len_m, fails=None):
    """The strip reduced to the cuts that leave every piece at least min_len_m long (longest skeleton
    path). A cut is one connected piece of strip. It is kept only if it separates the mask (it touches
    at least two pieces) and every piece it touches is long enough. Cuts that fail are dropped, their
    cells rejoin the mask, and the rest are checked again against the merged pieces, until none fails.
    fails(piece grid, labels next to a cut): more pieces to treat as too short."""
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
        short = {p for p, v in length.items() if v < min_len_m}
        if fails is not None:
            short |= set(fails(lab, sorted(need)))
        short = sorted(short)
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
    """Per piece label 1..npieces of the grid `piece`: the number of distinct positive ids of the grid
    `other_ids` found 8-next to a cell of that piece (index 0 of the result is unused)."""
    h, w = piece.shape
    m = int(other_ids.max()) + 1
    pairs = []
    for dr, dc in NEIGH:
        a = piece[max(-dr, 0):h - max(dr, 0), max(-dc, 0):w - max(dc, 0)]
        b = other_ids[max(dr, 0):h - max(-dr, 0), max(dc, 0):w - max(-dc, 0)]
        ok = (a > 0) & (b > 0)
        pairs.append(a[ok].astype(np.int64) * m + b[ok])
    pairs = np.unique(np.concatenate(pairs)) if pairs else np.zeros(0, np.int64)
    return np.bincount(pairs // m, minlength=npieces + 1)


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
    core_id, _ = ndimage.label(core, N8)
    link = _touching(piece, core_id, npc) >= 2
    lab = np.asarray(labels)
    grp = np.where(core & (lab >= 0), lab + 1, 0).astype(np.int64)
    link |= _touching(piece, grp, npc) >= 2
    drop = fringe & ~link
    drop[0] = False
    removed = drop[piece] & nonc
    return mask & ~removed, removed


# ---- surface lifts ----
SURFACE_LIFTS = {'t-bar', 'platter', 'drag_lift', 'j-bar', 'rope_tow', 'magic_carpet'}
LIFT_STEP_M = 1.0       # the lift line is sampled every metre (finer than half a cell)
CROSS_MAX_M = 60.0      # two consecutive points further apart than this are not a crossing
CROSS_SKIP_M = 3.0      # points this close to the line are skipped, the next point decides
CLIMB_HALF_M = 30.0     # a crossing pass is going up when it climbs from this far before to this far after
SIDE_WIDTH_M = 12.0     # a side of a lift narrower than this on average (area / length) is no slope of its own
CROSS = ndimage.generate_binary_structure(2, 1)


def read_lifts(path: Path) -> list[dict]:
    """The surface lifts of a lifts geojson as {'type': liftType, 'lonlat': (n, 2) array}. Chair lifts,
    gondolas, cable cars, funiculars, railways, mixed lifts and anything unknown are dropped."""
    with open(path, encoding='utf-8') as f:
        feats = json.load(f).get('features', [])
    out = []
    for ft in feats:
        typ = (ft.get('properties') or {}).get('liftType')
        g = ft.get('geometry') or {}
        if typ not in SURFACE_LIFTS:
            continue
        if g.get('type') == 'LineString':
            lines = [g['coordinates']]
        elif g.get('type') == 'MultiLineString':
            lines = g['coordinates']
        else:
            continue
        for ln in lines:
            ll = np.asarray([p[:2] for p in ln], float).reshape(-1, 2)
            if len(ll) >= 2:
                out.append({'type': typ, 'lonlat': ll})
    return out


def _sample_line(xy, step):
    """Points every `step` metres along a polyline (n, 2), ends included."""
    seg = np.hypot(*np.diff(xy, axis=0).T)
    keep = np.r_[True, seg > 1e-9]
    xy, seg = xy[keep], seg[keep[1:]]
    if len(xy) < 2:
        return xy
    t = np.r_[0.0, np.cumsum(seg)]
    s = np.unique(np.r_[np.arange(0.0, t[-1], step), t[-1]])
    return np.stack([np.interp(s, t, xy[:, 0]), np.interp(s, t, xy[:, 1])], axis=1)


def _lift_parts(mask, comp, near, x0, y0, cell, smp):
    """(part id per sample, cell rows, cell cols). Part ids are 1.. along the line, 0 where the line is
    off the mask. A part is a run of consecutive samples in one mask component: a lift that leaves the
    component and comes back is two parts. A sample just off the mask takes a component from the 3x3
    cells around it (near = that filter of comp, computed once per area)."""
    h, w = mask.shape
    r = np.floor((smp[:, 1] - y0) / cell).astype(np.int64)
    c = np.floor((smp[:, 0] - x0) / cell).astype(np.int64)
    inside = (r >= 0) & (r < h) & (c >= 0) & (c < w)
    lab = np.zeros(len(smp), np.int64)
    lab[inside] = np.where(comp[r[inside], c[inside]] > 0, comp[r[inside], c[inside]], near[r[inside], c[inside]])
    prev = np.r_[0, lab[:-1]]
    pid = np.cumsum((lab > 0) & (lab != prev))
    pid[lab == 0] = 0
    return pid, np.clip(r, 0, h - 1), np.clip(c, 0, w - 1), inside


def _going_up(a, c, k):
    """Per index k of the points: whether its pass climbs there (more than RISE_BELOW allows), by the reliable
    heights CLIMB_HALF_M of its own path before and after."""
    rel = np.flatnonzero(np.asarray(c.reliable, bool))
    xy, z = np.asarray(a.xy, float)[rel], np.asarray(c.z, float)[rel]
    s = np.r_[0.0, np.cumsum(np.hypot(*np.diff(xy, axis=0).T))]
    starts = np.r_[0, np.flatnonzero(np.diff(np.asarray(a.pass_id)[rel])) + 1]
    at = np.searchsorted(rel, k)
    run = np.searchsorted(starts, at, side='right') - 1
    lo = np.maximum(s[at] - CLIMB_HALF_M, s[starts[run]])
    hi = np.minimum(s[at] + CLIMB_HALF_M, s[np.r_[starts[1:], len(rel)][run] - 1])
    return (np.interp(lo, s, z) - np.interp(hi, s, z)) / np.maximum(hi - lo, 1.0) < RISE_BELOW


def _crossings(a, c, smp, pid, n_parts, skip_climbs=False):
    """Per part (index 0..n_parts): how many distinct passes cross it. A crossing is two consecutive
    reliable points of one pass, at most CROSS_MAX_M apart, on opposite sides of the line; points within
    CROSS_SKIP_M of the line, or beyond its ends, are skipped (the next point decides). With skip_climbs a
    pass that goes up there does not cross: it rides or walks up beside the lift."""
    xy = np.asarray(a.xy, float)
    lo, hi = smp.min(axis=0) - CROSS_MAX_M, smp.max(axis=0) + CROSS_MAX_M
    box = ((xy >= lo) & (xy <= hi)).all(axis=1) & np.asarray(c.reliable, bool)
    idx = np.flatnonzero(box)
    out = np.zeros(n_parts + 1, np.int64)
    if len(idx) < 2:
        return out
    tree = cKDTree(smp)
    p = xy[idx]
    d, j = tree.query(p, distance_upper_bound=CROSS_MAX_M)
    ok = np.isfinite(d)
    idx, p, d, j = idx[ok], p[ok], d[ok], j[ok]
    last = len(smp) - 1
    t = smp[np.minimum(j + 1, last)] - smp[np.maximum(j - 1, 0)]
    t /= np.maximum(np.hypot(t[:, 0], t[:, 1]), 1e-12)[:, None]
    q = p - smp[j]
    side = t[:, 0] * q[:, 1] - t[:, 1] * q[:, 0]
    along = (t * q).sum(axis=1)
    beyond = ((j == 0) & (along < 0)) | ((j == last) & (along > 0))
    keep = (d > CROSS_SKIP_M) & ~beyond
    idx, p, side = idx[keep], p[keep], side[keep]
    if len(idx) < 2:
        return out
    pass_id = np.asarray(a.pass_id)[idx]
    same = pass_id[1:] == pass_id[:-1]
    gap = np.hypot(*(p[1:] - p[:-1]).T)
    cross = same & (gap <= CROSS_MAX_M) & (side[1:] * side[:-1] < 0)
    if skip_climbs and cross.any():
        at = np.flatnonzero(cross)
        cross[at] = ~_going_up(a, c, idx[at])
    if not cross.any():
        return out
    mid = (p[1:][cross] + p[:-1][cross]) / 2
    # a crossing is assigned to the lift sample nearest the segment midpoint
    _, jm = tree.query(mid)
    part = pid[jm]
    both = np.unique(np.stack([pass_id[1:][cross], part], axis=1), axis=0)
    both = both[both[:, 1] > 0]
    return np.bincount(both[:, 1], minlength=n_parts + 1)


def lift_strips(mask, x0, y0, cell, a, c, lifts, cfg, stats=None, skip_climbs=False):
    """Bool strip along the parts of surface lifts that too few passes cross (fewer than
    cfg['lift_cross_passes']). A lift is split into parts, one per stretch inside one 8-connected mask
    component. Each part is judged on its own: crossings are counted per part (distinct passes), and an
    uncrossed part is rasterised (a sample every metre, cell by cell) and thickened with a cross so the
    strip is 4-connected and separates the mask under 8-connectivity. The strip lies inside the mask.
    skip_climbs: crossings going up do not count (needs c.z).
    stats, when given a dict, gets 'parts' (parts judged) and 'parts_crossed' (parts left whole)."""
    mask = np.asarray(mask, bool)
    if stats is not None:
        stats.update(parts=0, parts_crossed=0)
    strip = np.zeros(mask.shape, bool)
    if not lifts or not mask.any():
        return strip
    need = int(cfg['lift_cross_passes'])
    comp, _ = ndimage.label(mask, N8)
    near = ndimage.maximum_filter(comp, size=3, mode='constant')
    hit = np.zeros(mask.shape, bool)
    for lift in lifts:
        smp = _sample_line(to_xy(a, lift['lonlat'][:, 0], lift['lonlat'][:, 1]), LIFT_STEP_M)
        if len(smp) < 2:
            continue
        pid, r, cc, inside = _lift_parts(mask, comp, near, x0, y0, cell, smp)
        n = int(pid.max())
        if n == 0:
            continue
        cut = _crossings(a, c, smp, pid, n, skip_climbs) < need
        cut[0] = False
        if stats is not None:
            stats['parts'] += n
            stats['parts_crossed'] += int((~cut[1:]).sum())
        sel = inside & (pid > 0) & cut[pid]
        hit[r[sel], cc[sel]] = True
    if hit.any():
        strip = ndimage.binary_dilation(hit, CROSS) & mask
    return strip


def _no_slopes(a, x0, y0, cell, min_len_m, lab, ids):
    """The pieces in ids (labels of lab) that are no slope of their own beside a lift: under SIDE_WIDTH_M wide on
    average, or no pass runs min_len_m inside."""
    xy = np.asarray(a.xy, float)
    r = np.floor((xy[:, 1] - y0) / cell).astype(np.int64)
    c = np.floor((xy[:, 0] - x0) / cell).astype(np.int64)
    inside = (r >= 0) & (r < lab.shape[0]) & (c >= 0) & (c < lab.shape[1])
    on = np.zeros(len(xy), np.int64)
    on[inside] = lab[r[inside], c[inside]]
    step = np.hypot(*np.diff(xy, axis=0).T)
    pid = np.unique(a.pass_id, return_inverse=True)[1]
    within = (np.diff(pid) == 0) & (on[1:] == on[:-1]) & (step <= CROSS_MAX_M)
    n = int(lab.max()) + 1
    key, at = np.unique(pid[1:][within] * n + on[1:][within], return_inverse=True)
    skied = np.zeros(n, bool)
    skied[key[np.bincount(at, weights=step[within]) >= min_len_m] % n] = True
    area = np.bincount(lab.ravel(), minlength=n) * cell * cell
    return [k for k in ids if not skied[k] or area[k] / longest_path_m(lab == k, cell) < SIDE_WIDTH_M]


@dataclass
class Divided:
    mask: np.ndarray      # the mask to segment: trimmed, with the strips cut out
    strip: np.ndarray     # the cut strips (kept out of the segments' stats, filled for drawing only)
    removed: np.ndarray   # the fringe cells trimmed away
    stats: dict = field(default_factory=dict)


ZERO_STATS = {'run_cuts': 0, 'lift_cuts': 0, 'lift_parts_crossed': 0, 'trimmed_cells': 0}


def divide(a, c, s, sh, runs, lifts, cfg) -> Divided:
    """Prepare the skied mask before segments are cut: trim the fringe, label the cells by run, cut
    where the run changes and along uncrossed surface lifts, keeping only cuts that leave no crumbs.
    runs: OfficialRun list of the area; lifts: read_lifts output (or empty). With cfg['divide'] false
    nothing is trimmed or cut by run: with cfg['lift_splits'] the mask is cut along uncrossed surface
    lifts only, where both sides are slopes of their own (_no_slopes), else it comes back unchanged. The run
    labels are computed once on the full mask (a cell's label does not depend on the mask); the trim reads
    them for its link test, the cuts use the kept cells."""
    mask = np.asarray(sh.mask, bool)
    none = np.zeros(mask.shape, bool)
    if not cfg.get('divide'):
        if not (cfg.get('lift_splits') and lifts):
            return Divided(mask.copy(), none, none.copy(), dict(ZERO_STATS))
        lstats: dict = {}
        # where fewer passes ski than it takes to cross, all of them crossing is enough
        need = min(cfg['lift_cross_passes'], len(np.unique(a.pass_id)))
        strip = lift_strips(mask, s.x0, s.y0, s.cell, a, c, lifts, dict(cfg, lift_cross_passes=need), lstats,
                            skip_climbs=True)
        cuts = keep_long_cuts(mask, strip, s.cell, cfg['min_segment_m'],
                              partial(_no_slopes, a, s.x0, s.y0, s.cell, cfg['min_segment_m']))
        stats = dict(ZERO_STATS, lift_cuts=int(ndimage.label(cuts, N8)[1]),
                     lift_parts_crossed=int(lstats['parts_crossed']))
        return Divided(mask & ~cuts, cuts, none, stats)
    labels, _ = run_labels(mask, s.x0, s.y0, s.cell, runs or [], cfg['run_label_m'])
    kept, removed = trim_fringe(mask, s.passes, labels, cfg)
    run_strip = between_runs(kept, np.where(kept, labels, -1))
    lstats: dict = {}
    lift_strip = lift_strips(kept, s.x0, s.y0, s.cell, a, c, lifts or [], cfg, lstats)
    cuts = keep_long_cuts(kept, run_strip | lift_strip, s.cell, cfg['min_segment_m'])
    comp, n = ndimage.label(cuts, N8)
    by_run = np.unique(comp[cuts & run_strip])
    by_lift = np.unique(comp[cuts & lift_strip])
    stats = {'run_cuts': int((by_run > 0).sum()), 'lift_cuts': int((by_lift > 0).sum()),
             'lift_parts_crossed': int(lstats.get('parts_crossed', 0)), 'trimmed_cells': int(removed.sum())}
    return Divided(kept & ~cuts, cuts, removed, stats)


def fill_strips(labels, strip):
    """labels with each strip cell given the nearest non-negative label (distance-transform index).
    For drawing only: the segments' own cells and numbers do not include the strip."""
    labels = np.asarray(labels)
    strip = np.asarray(strip, bool)
    out = labels.copy()
    if not strip.any() or not (labels >= 0).any():
        return out
    _, (ri, ci) = ndimage.distance_transform_edt(labels < 0, return_indices=True)
    out[strip] = labels[ri[strip], ci[strip]]
    return out
