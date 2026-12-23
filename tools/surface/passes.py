"""Which passes ski a segment: the one list behind its count, its descents, its time and its steepness."""
from __future__ import annotations

from dataclasses import dataclass
from types import SimpleNamespace

import numpy as np
from scipy.spatial import cKDTree

CHORD_M = 60.0  # a pass and a centre line head where their chord of this length points
MIN_TIME_SHARE = 0.7  # a pass times a segment only when it covers this much of it
MIN_GRADE_M = 20.0  # a pass measures a steepness only over this much line (half of one under twice this)
LINE_STEP_M = 1.0
SAMPLE_M = 5.0  # passes are read this finely
MAX_BRIDGE_M = 60.0  # a longer hole in a pass is not filled: nobody knows where the skier went


@dataclass
class SegPasses:
    ids: list  # counted pass ids, ascending
    secs: list  # seconds each one takes through the segment, NaN unknown
    steep: list  # height each one loses per metre of centre line inside the segment (a hub: of track), NaN unknown


def samples(a, c):
    """The passes of an area filled in to SAMPLE_M: xy, along, z (corrected), t, pass_id, reliable, and
    seq, which goes up by one between two neighbours on a pass and by more across a hole."""
    xy, along = np.asarray(a.xy, float), np.asarray(a.along, float)
    n = len(along)
    gap = np.diff(along)
    joined = (np.diff(a.pass_id) == 0) & (gap <= MAX_BRIDGE_M)
    parts = np.ones(n, int)  # samples that start at each point: itself and those up to the next
    parts[:-1][joined] = np.maximum(np.ceil(gap[joined] / SAMPLE_M), 1)
    lo = np.repeat(np.arange(n), parts)
    hi = np.minimum(lo + 1, n - 1)
    f = (np.arange(len(lo)) - np.repeat(np.cumsum(parts) - parts, parts)) / parts[lo]

    def mix(v):
        v = np.asarray(v, float)
        return np.where(f > 0, v[lo] + f * (v[hi] - v[lo]), v[lo])

    hole = np.r_[False, ~joined] if n else np.zeros(0, bool)
    return SimpleNamespace(
        xy=np.stack([mix(xy[:, 0]), mix(xy[:, 1])], axis=1), along=mix(along), z=mix(c.z), t=mix(a.t),
        pass_id=np.asarray(a.pass_id)[lo], reliable=np.asarray(c.reliable, bool)[lo],
        seq=np.arange(len(lo)) + np.cumsum(hole[lo] & (f == 0)))


def read_passes(a, c):
    """samples() with each one's heading: built once for an area and used by every count."""
    q = samples(a, c)
    q.heading = _headings(q)
    return q


def pass_grade(z, at, floor=MIN_GRADE_M) -> float:
    """Height lost per metre between the first and last sample of one go, `at` metres along whatever it is
    measured against (NaN heights left out; NaN under `floor` metres)."""
    ok = np.isfinite(z)
    z, at = z[ok], at[ok]
    if len(z) < 2 or not abs(at[-1] - at[0]) >= max(floor, 1e-6):
        return float('nan')
    return float((z[0] - z[-1]) / abs(at[-1] - at[0]))


def _longest_go(along, at, way):
    """Indices of the longest go of one pass through a segment, from its samples that follow the line:
    `along` its own track, `at` metres along the line, `way` +1 or -1. A go ends where the pass was
    elsewhere for over MAX_BRIDGE_M, turned round, or started again further back."""
    if not len(at):
        return np.zeros(0, int)
    new = (np.diff(along) > MAX_BRIDGE_M) | (np.diff(way) != 0) | (np.diff(at) * way[1:] < -MIN_GRADE_M)
    goes = np.split(np.arange(len(at)), np.flatnonzero(new) + 1)
    return max(goes, key=lambda k: abs(at[k[-1]] - at[k[0]]))


def _near(xy, labels, s, radius):
    """(segment, sample, on the segment's own cells) for every sample within radius of a segment's cell,
    ordered by segment and then sample."""
    ny, nx = labels.shape
    n = len(xy)
    ci = np.floor((xy[:, 0] - s.x0) / s.cell).astype(int)
    cj = np.floor((xy[:, 1] - s.y0) / s.cell).astype(int)
    on = np.full(n, -1)  # the segment each sample stands on
    inside = (cj >= 0) & (cj < ny) & (ci >= 0) & (ci < nx)
    on[inside] = labels[cj[inside], ci[inside]]
    r = int(np.ceil(radius / s.cell)) + 1
    near = [np.zeros(0, np.int64)]
    for dj in range(-r, r + 1):
        for di in range(-r, r + 1):
            jj, ii = cj + dj, ci + di
            q = np.flatnonzero((jj >= 0) & (jj < ny) & (ii >= 0) & (ii < nx))
            lab = labels[jj[q], ii[q]]
            other = (lab >= 0) & (lab != on[q])  # its own segment is listed already: far fewer to sort
            q, lab = q[other], lab[other]
            jj, ii = jj[q], ii[q]
            close = np.hypot(xy[q, 0] - (s.x0 + (ii + 0.5) * s.cell), xy[q, 1] - (s.y0 + (jj + 0.5) * s.cell)) <= radius
            near.append(lab[close].astype(np.int64) * n + q[close])
    q = np.flatnonzero(on >= 0)
    mine, near = on[q].astype(np.int64) * n + q, np.unique(np.concatenate(near))
    keys = np.concatenate([mine, near])
    own = np.arange(len(keys)) < len(mine)
    order = np.argsort(keys)
    seg, pt = np.divmod(keys[order], max(n, 1))
    return seg, pt, own[order]


def _headings(q):
    """Unit chord (CHORD_M, shorter at a pass's ends) of every sample's own pass."""
    _, pidx = np.unique(q.pass_id, return_inverse=True)
    key = pidx * 1e7 + q.along  # one rising number over all passes, far apart between them
    order = np.argsort(key, kind='stable')
    key, xy = key[order], q.xy[order]
    first = key[np.searchsorted(key, pidx * 1e7, side='left')]
    last = key[np.searchsorted(key, (pidx + 1) * 1e7, side='left') - 1]
    here = pidx * 1e7 + q.along
    back, ahead = np.maximum(here - CHORD_M / 2, first), np.minimum(here + CHORD_M / 2, last)
    v = np.stack([np.interp(ahead, key, xy[:, k]) - np.interp(back, key, xy[:, k]) for k in (0, 1)], axis=1)
    return v / np.maximum(np.hypot(v[:, 0], v[:, 1]), 1e-9)[:, None]


def _project(line, xy):
    """(distance along the line, the line's unit chord there, the line's length) for each point."""
    arc = np.r_[0.0, np.cumsum(np.hypot(*np.diff(line, axis=0).T))]
    length = float(arc[-1])

    def at(d):
        return np.stack([np.interp(d, arc, line[:, 0]), np.interp(d, arc, line[:, 1])], axis=1)

    dense = np.linspace(0.0, length, int(length / LINE_STEP_M) + 2)
    pos = dense[cKDTree(at(dense)).query(xy)[1]]
    v = at(pos + CHORD_M / 2) - at(pos - CHORD_M / 2)  # interp stops at the line's ends
    return pos, v / np.maximum(np.hypot(v[:, 0], v[:, 1]), 1e-9)[:, None], length


def _union(group, lo, hi, n):
    """Length of the union of the intervals [lo, hi] of each group."""
    if not len(group):
        return np.zeros(n)
    apart = group * (float(hi.max()) + 1.0)  # groups never touch on one axis
    order = np.argsort(lo + apart, kind='stable')
    lo, hi, group = (lo + apart)[order], (hi + apart)[order], group[order]
    reached = np.r_[-np.inf, np.maximum.accumulate(hi)[:-1]]
    return np.bincount(group, weights=np.maximum(hi - np.maximum(lo, reached), 0.0), minlength=n)


def covering_passes(a, c, labels, s, segs, lines, cfg, q=None) -> list[SegPasses]:
    """The passes counted for each segment. lines[i] is segs[i]'s centre line, (n, 2) metres in the
    direction of travel. Only the samples on or next to the segment's cells take part. q: read_passes(a, c)
    when the caller has it.

    A run counts a pass that covers pass_share of the line heading within pass_turn_deg of it; a link
    takes either direction; a hub takes hub_pass_m walked inside, whatever the heading. When none
    does, the one that covers most counts. Unreliable passes count only where there is no other."""
    q = read_passes(a, c) if q is None else q
    seg, pt, own = _near(q.xy, labels, s, cfg['seg_pass_radius_m'])
    bounds = np.searchsorted(seg, np.arange(len(segs) + 1))
    return [_count(q, pt[i:j], own[i:j], sg.kind, line, cfg)
            for sg, line, i, j in zip(segs, lines, bounds[:-1], bounds[1:])]


def _pad(s, cfg):
    return int(np.ceil(cfg['seg_pass_radius_m'] / s.cell)) + 1


def _around(q, s, rr, cc, cfg):
    """The samples on or next to these cells (rows, cols of s's grid), ascending, whether each is on them,
    and the small label grid of the cells with its origin."""
    pad = _pad(s, cfg)
    r0, c0 = rr.min() - pad, cc.min() - pad
    labels = np.full((rr.max() - r0 + pad + 1, cc.max() - c0 + pad + 1), -1, np.int32)
    labels[rr - r0, cc - c0] = 0
    here = SimpleNamespace(x0=s.x0 + c0 * s.cell, y0=s.y0 + r0 * s.cell, cell=s.cell)
    x, y = q.xy[:, 0] - here.x0, q.xy[:, 1] - here.y0
    box = np.flatnonzero((x >= 0) & (y >= 0) & (x < labels.shape[1] * s.cell) & (y < labels.shape[0] * s.cell))
    _, pt, own = _near(q.xy[box], labels, here, cfg['seg_pass_radius_m'])
    return box[pt], own, labels, here


def piece_grade(q, s, rr, cc, line, cfg) -> float:
    """How steeply the counted passes go on the cells (rows, cols of s's grid) along this line, as if the
    piece were a segment: the median of their grades, NaN when none measures one."""
    p, own, _, _ = _around(q, s, rr, cc, cfg)
    steep = np.array(_count(q, p, own, 'run', line, cfg).steep, float)
    steep = steep[np.isfinite(steep)]
    return float(np.median(steep)) if len(steep) else float('nan')


def pass_profiles(q, s, rr, cc, tilt, line, nbins, length_m, cfg, backwards=False):
    """(steep, tilt), each (passes, nbins): what every pass that heads along the line measures on these cells
    (rows, cols of s's grid), by bin of cfg['bin_m']. line: the centre line in the direction of travel;
    length_m: the branch's length, which the bins divide; backwards: bin 0 is at the line's far end. The
    steepness is the pass's own, the tilt (one value per cell) that of the cells under its track. NaN
    where a pass says nothing."""
    p, own, labels, here = _around(q, s, rr, cc, cfg)
    at, tangent, length = _project(line, q.xy[p])
    ok = own & ((q.heading[p] * tangent).sum(axis=1) >= np.cos(np.radians(cfg['pass_turn_deg'])))
    reliable = q.reliable[p] if q.reliable[p].any() else np.ones(len(p), bool)
    ids, g = np.unique(q.pass_id[p], return_inverse=True)
    pos = at * (length_m / max(length, 1e-9))  # the line is a little shorter than the branch's pixel path
    pos = length_m - pos if backwards else pos

    def bins(d):
        return np.clip((d // cfg['bin_m']).astype(int), 0, nbins - 1)

    def table(i, j, weights):
        return np.bincount(i * nbins + j, weights=weights, minlength=len(ids) * nbins).reshape(len(ids), nbins)

    # steepness: height lost over line covered, between two following samples of one pass
    within = (at > 1e-6) & (at < length - 1e-6)
    good = ok & within & reliable & np.isfinite(q.z[p])
    k = np.flatnonzero((np.diff(g) == 0) & (np.diff(q.seq[p]) == 1) & good[:-1] & good[1:])
    where = bins((pos[k] + pos[k + 1]) / 2)
    fall = table(g[k], where, q.z[p[k]] - q.z[p[k + 1]])
    run = table(g[k], where, np.abs(at[k + 1] - at[k]))
    # tilt: of the cell each sample stands on
    under = np.full(labels.shape, np.nan)
    under[rr - rr.min() + _pad(s, cfg), cc - cc.min() + _pad(s, cfg)] = tilt
    ci = np.clip(((q.xy[p, 0] - here.x0) // s.cell).astype(int), 0, labels.shape[1] - 1)
    cj = np.clip(((q.xy[p, 1] - here.y0) // s.cell).astype(int), 0, labels.shape[0] - 1)
    v = under[cj, ci]
    k = np.flatnonzero(ok & np.isfinite(v))
    where = bins(pos[k])
    total, count = table(g[k], where, v[k]), table(g[k], where, np.ones(len(k)))
    with np.errstate(invalid='ignore', divide='ignore'):
        steep = np.where(run >= cfg['bin_m'] / 2, fall / run, np.nan)
        across = total / count
    said = (np.isfinite(steep) | np.isfinite(across)).any(axis=1)
    return steep[said], across[said]


def _count(q, p, mine, kind, line, cfg) -> SegPasses:
    """One segment's passes. p: the samples on or next to its cells, ascending; mine: those on them."""
    if not len(p):
        return SegPasses([], [], [])
    z, along, t, reliable = q.z, q.along, q.t, q.reliable
    ids, g = np.unique(q.pass_id[p], return_inverse=True)
    n = len(ids)
    step = (np.diff(g) == 0) & (np.diff(q.seq[p]) == 1)  # two following samples of one pass, both inside
    if kind == 'hub':
        ok = np.ones(len(p), bool)
        walk = np.flatnonzero(step)
        covered = np.bincount(g[walk], weights=along[p[walk + 1]] - along[p[walk]], minlength=n)
        length = need = cfg['hub_pass_m']
        at, way = along[p], np.ones(len(p))  # no line: its own track
    else:
        at, tangent, length = _project(line, q.xy[p])
        cos = (q.heading[p] * tangent).sum(axis=1)
        turn = np.cos(np.radians(cfg['pass_turn_deg']))
        ok = (np.abs(cos) if kind == 'link' else cos) >= turn
        k = np.flatnonzero(step & ok[:-1] & ok[1:])
        covered = _union(g[k], np.minimum(at[k], at[k + 1]), np.maximum(at[k], at[k + 1]), n)
        need = cfg['pass_share'] * length if length > 0 else np.inf
        way = np.where(cos < 0, -1.0, 1.0)
    usable = np.bincount(g, weights=reliable[p], minlength=n) > 0
    if not usable.any():
        usable[:] = True
    counted = usable & (covered >= need - 1e-6)
    if not counted.any():
        rank = np.lexsort((np.bincount(g, minlength=n), np.bincount(g, weights=ok, minlength=n),
                           covered, usable))
        counted[rank[-1]] = True
    # samples past the line's ends all sit on an end: their heights have no distance to go with
    within = np.ones(len(p), bool) if kind == 'hub' else (at > 1e-6) & (at < length - 1e-6)
    floor = min(MIN_GRADE_M, length / 2)
    secs, steep = [], []
    for k in np.flatnonzero(counted):
        go = np.flatnonzero((g == k) & ok)
        go = go[_longest_go(along[p[go]], at[go], way[go])]
        tk = t[p[go]]
        tk = tk[np.isfinite(tk)]
        dt = float(np.ptp(tk)) if len(tk) and covered[k] >= MIN_TIME_SHARE * length else float('nan')
        secs.append(dt if 0 < dt < 1e12 else float('nan'))
        core = go[mine[go] & within[go] & reliable[p[go]]]  # on the segment: the ground next to it has its own slope
        v = pass_grade(z[p[core]], at[core], floor)
        steep.append(v if kind == 'run' else abs(v))
    return SegPasses([int(v) for v in ids[counted]], secs, steep)
