"""Which passes ski a segment: the one list behind its count, its descents, its time and its steepness."""
from __future__ import annotations

from dataclasses import dataclass
from types import SimpleNamespace

import numpy as np
from scipy.spatial import cKDTree

CHORD_M = 60.0  # a pass and a centre line head where their chord of this length points
MIN_TIME_SHARE = 0.7  # a pass times a segment only when it covers this much of it
MIN_GRADE_M = 20.0  # a pass measures a steepness only over this much of its own track
LINE_STEP_M = 1.0
SAMPLE_M = 5.0  # passes are read this finely
MAX_BRIDGE_M = 60.0  # a longer hole in a pass is not filled: nobody knows where the skier went


@dataclass
class SegPasses:
    ids: list  # counted pass ids, ascending
    secs: list  # seconds each one takes through the segment, NaN unknown
    steep: list  # height lost per metre of each one's own track inside the segment, NaN unknown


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


def pass_grade(z, along) -> float:
    """Height lost per metre between the first and last of one pass's samples (NaN heights left out)."""
    ok = np.isfinite(z)
    z, along = z[ok], along[ok]
    if len(z) < 2 or along[-1] - along[0] < MIN_GRADE_M:
        return float('nan')
    return float((z[0] - z[-1]) / (along[-1] - along[0]))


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


def covering_passes(a, c, labels, s, segs, lines, cfg) -> list[SegPasses]:
    """The passes counted for each segment. lines[i] is segs[i]'s centre line, (n, 2) metres in the
    direction of travel. Only the samples on or next to the segment's cells take part.

    A run counts a pass that covers pass_share of the line heading within pass_turn_deg of it; a link
    takes either direction; a hub takes hub_pass_m walked inside, whatever the heading. When none
    does, the one that covers most counts. Unreliable passes count only where there is no other."""
    q = samples(a, c)
    seg, pt, own = _near(q.xy, labels, s, cfg['seg_pass_radius_m'])
    heading = _headings(q)
    z, along, t, reliable = q.z, q.along, q.t, q.reliable
    turn = np.cos(np.radians(cfg['pass_turn_deg']))
    bounds = np.searchsorted(seg, np.arange(len(segs) + 1))
    out = []
    for i, sg in enumerate(segs):
        p, mine = pt[bounds[i]:bounds[i + 1]], own[bounds[i]:bounds[i + 1]]
        if not len(p):
            out.append(SegPasses([], [], []))
            continue
        ids, g = np.unique(q.pass_id[p], return_inverse=True)
        n = len(ids)
        step = (np.diff(g) == 0) & (np.diff(q.seq[p]) == 1)  # two following samples of one pass, both inside
        if sg.kind == 'hub':
            ok = np.ones(len(p), bool)
            walk = np.flatnonzero(step)
            covered = np.bincount(g[walk], weights=along[p[walk + 1]] - along[p[walk]], minlength=n)
            length = need = cfg['hub_pass_m']
        else:
            pos, tangent, length = _project(lines[i], q.xy[p])
            cos = (heading[p] * tangent).sum(axis=1)
            ok = (np.abs(cos) if sg.kind == 'link' else cos) >= turn
            k = np.flatnonzero(step & ok[:-1] & ok[1:])
            covered = _union(g[k], np.minimum(pos[k], pos[k + 1]), np.maximum(pos[k], pos[k + 1]), n)
            need = cfg['pass_share'] * length if length > 0 else np.inf
        usable = np.bincount(g, weights=reliable[p], minlength=n) > 0
        if not usable.any():
            usable[:] = True
        counted = usable & (covered >= need - 1e-6)
        if not counted.any():
            rank = np.lexsort((np.bincount(g, minlength=n), np.bincount(g, weights=ok, minlength=n),
                               covered, usable))
            counted[rank[-1]] = True
        secs, steep = [], []
        for k in np.flatnonzero(counted):
            in_it = (g == k) & ok
            tk = t[p[in_it]]
            tk = tk[np.isfinite(tk)]
            dt = float(np.ptp(tk)) if len(tk) and covered[k] >= MIN_TIME_SHARE * length else float('nan')
            secs.append(dt if 0 < dt < 1e12 else float('nan'))
            core = p[in_it & mine & reliable[p]]  # on the segment itself: the ground next to it has its own slope
            v = pass_grade(z[core], along[core])
            steep.append(v if sg.kind == 'run' else abs(v))
        out.append(SegPasses([int(v) for v in ids[counted]], secs, steep))
    return out
