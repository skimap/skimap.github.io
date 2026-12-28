"""Arms: the ground of an area split by the direction people ski it.

Every pass is resampled to STEP and headed by its 60 m chord. Flat ground where bundles cross is a hub. Then the
busiest stream of passes claims the ground its passes ski, the next one what is left, and so on: an arm, with one
direction of travel. A junction is where passes leave one arm for another. All of it works on one connected piece
of the skied area at a time. Nothing here cuts by steepness: see segments.py."""
from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
from scipy import ndimage
from scipy.spatial import cKDTree

from tools.surface.bands import STEP, Band, deal
from tools.surface.officials import _densify, group_key
from tools.surface.passes import MAX_BRIDGE_M

HALF = 6            # samples either side of a heading: a 60 m chord
GRADE_HALF = 3      # samples either side of a grade: about 30 m
REACH = 12.0        # a pass covers the cells this close to it
BINS = 36           # heading bins of 10 degrees
N8 = np.ones((3, 3), int)
BRIDGE = int(MAX_BRIDGE_M / STEP)  # samples a pass may spend off the piece and still be one line
CLAIM_SIDE_M = 90.0  # no arm is wider than this either side of its centre line
ALONG_M = 9.0       # a sample belongs to the point of the line it is beside, not ahead of
TOGETHER_M = 20.0   # samples this close go the same way on
VISIT_M = 30.0      # less than this on an arm is only a visit
LEAVE_M = 60.0      # a pass that changes arm does it within this
NEAR_M = 10.0       # company of a pass that has not parted yet
BESIDE_SHARE = 0.6  # an arm this much beside another one, the same way, is part of it
IN_REACH_SHARE = 0.9  # if this much of its ground is within a claim's reach of the other one's line
LEFTOVER_TURN_M = 30.0  # metres one radian of heading is worth when free ground looks for an arm
CRUMB_CELLS = 400   # a bit cut off from its arm or segment and smaller than this changes owner
HUB_LENGTHS = 2.5   # ground skied head-on only is a base up to this many widest widths long, else a corridor
HOOK_TURN = np.radians(60)  # an end of a line that heads this far off the line further in
HOOK_M = 30.0       # over less than this is a hook
ON_RUN_M = 20.0     # a path this close to an official run and along it lies on it
ON_RUN_TURN = np.radians(35)
ON_RUN_SHARE = 0.6
END_PATH = 21       # samples of a side arm's end that say which official run it is
TURN_HALF = 12        # samples either side of one for the chord its turn off a line is read on (120 m)
LINK_TURN = np.radians(45)  # a pass goes one of the two ways of a link within this


@dataclass
class Arm:
    path: np.ndarray            # centre line every STEP metres, in the direction of travel; a hub: one point
    kind: str = 'run'           # 'run', 'link' (flat, skied both ways) or 'hub' (flat ground where bundles meet)
    cells: np.ndarray = None    # flat indices into the area's grid
    at: np.ndarray = None       # metres along the path, one per cell
    cuts: list = field(default_factory=list)  # metres along the path where a junction cuts it
    trim: tuple = (0.0, 0.0)    # metres of hook taken off its two ends: still skied, so still its length
    band: Band = None           # the ground beside the path that is the arm's (bands.py); a hub or a stub has none


@dataclass
class Junction:
    x: float
    y: float
    trunk: int
    side: int
    passes: int
    angle: float                # degrees between the side line and the trunk
    at: float                   # metres along the trunk
    valid: bool
    split: bool = False         # the side arm leaves the trunk here; else it joins


@dataclass
class Arms:
    arms: list
    owner: np.ndarray           # arm index of every cell of the area's grid, -1 outside
    junctions: list             # the valid ones
    unsure: list                # forks that may be junctions: for the studio
    samples: object             # the passes every STEP metres (Samples)


def off(a, b):
    """Angle between two headings, 0..pi."""
    return np.abs((a - b + np.pi) % (2 * np.pi) - np.pi)


def headings(q, k=3):
    i = np.arange(len(q))
    v = q[np.minimum(i + k, len(q) - 1)] - q[np.maximum(i - k, 0)]
    return np.arctan2(v[:, 1], v[:, 0])


def resample(xy, *more):
    """[xy, *more] every STEP metres along xy, or None when it is shorter than two steps."""
    d = np.r_[0, np.cumsum(np.hypot(*np.diff(xy, axis=0).T))]
    k = np.r_[True, np.diff(d) > 1e-6]
    d = d[k]
    if d[-1] < 2 * STEP:
        return None
    at = np.arange(0, d[-1] + 1e-9, STEP)
    return [np.stack([np.interp(at, d, xy[k, 0]), np.interp(at, d, xy[k, 1])], 1)] + [np.interp(at, d, m[k]) for m in more]


def smooth(p, sigma=6):
    got = resample(p)
    if got is None or len(got[0]) < 4:
        return p if got is None else got[0]
    q = got[0]
    n, pad = len(q), min(3 * sigma, len(q) - 1)
    ext = np.r_[2 * q[0] - q[pad:0:-1], q, 2 * q[-1] - q[-2:-pad - 2:-1]]
    got = resample(ndimage.gaussian_filter1d(ext, sigma, axis=0, mode='nearest')[pad:pad + n])
    return q if got is None else got[0]


def unhook(path):
    """The path (every STEP) without the hooks at its ends: a start or finish that heads over HOOK_TURN off
    the line HOOK_M to twice that further in."""
    near = int(HOOK_M / STEP)
    for _ in range(2):  # each end, turning the path round
        for _ in range(3):
            if len(path) < near + 4:
                break
            v = np.diff(path, axis=0)
            ref = path[min(2 * near, len(path) - 1)] - path[near]
            bad = np.flatnonzero(off(np.arctan2(v[:near, 1], v[:near, 0]), np.arctan2(ref[1], ref[0])) > HOOK_TURN)
            if not len(bad):
                break
            path = path[bad[-1] + 1:]
        path = path[::-1]
    return path


def _lengths(mask):
    """How many times its widest width a patch is long: area over (2 x largest inscribed radius) squared.
    About 1 for a square or a disk, and large for a corridor however it bends."""
    radius = ndimage.distance_transform_edt(np.pad(mask, 1)).max()
    return float(mask.sum() / (2 * radius) ** 2)


def _chain(j, u, gap_m):
    """Samples at u m beside point j of a line, chained outwards from it at every point, on either side, up to
    the first gap over gap_m. The points beside a sample's own count too."""
    take = np.zeros(len(j), bool)
    J, U, I = np.concatenate([j - 1, j, j + 1]), np.tile(u, 3), np.tile(np.arange(len(j)), 3)
    for side in (1, -1):
        m = np.flatnonzero(side * U >= 0)
        m = m[np.lexsort((np.abs(U[m]), J[m]))]
        if not len(m):
            continue
        uu, jb = np.abs(U[m]), J[m]
        first = np.r_[True, np.diff(jb) > 0]
        gap = np.where(first, uu > gap_m, np.r_[0, np.diff(uu)] > gap_m)
        cg = np.cumsum(gap)
        take[I[m[cg == (cg - gap)[first][np.cumsum(first) - 1]]]] = True
    return take


class Samples:
    """All passes of an area every STEP metres: xy, heading h, grade g (height lost per metre, NaN where the
    heights are not to be trusted), pass w and line. A hole over MAX_BRIDGE_M ends a line."""

    def __init__(self, a, c):
        xy = np.asarray(a.xy, float)
        z = np.where(c.reliable, c.z, np.nan)
        hole = np.hypot(*np.diff(xy, axis=0).T) > MAX_BRIDGE_M
        new = np.flatnonzero(np.diff(a.pass_id) != 0) + 1
        starts = np.unique(np.r_[0, new, np.flatnonzero(hole) + 1])[:len(xy)]
        out = {k: [] for k in ('xy', 'h', 'g', 'w', 'line')}
        ids = {}
        for n, (s, e) in enumerate(zip(starts, np.r_[starts[1:], len(xy)])):
            got = resample(xy[s:e], z[s:e])
            if got is None:
                continue
            q, zz = got
            i = np.arange(len(q))
            lo, hi = np.maximum(i - GRADE_HALF, 0), np.minimum(i + GRADE_HALF, len(q) - 1)
            out['xy'].append(q)
            out['h'].append(headings(q, HALF))
            out['g'].append((zz[lo] - zz[hi]) / ((hi - lo) * STEP))
            out['w'].append(np.full(len(q), ids.setdefault(a.pass_id[s], len(ids))))
            out['line'].append(np.full(len(q), n))
        empty = {'xy': np.zeros((0, 2)), 'h': np.zeros(0), 'g': np.zeros(0), 'w': np.zeros(0, int),
                 'line': np.zeros(0, int)}
        for k, v in out.items():
            setattr(self, k, np.concatenate(v) if v else empty[k])


class Piece:
    """One connected piece of the skied area with the passes on it."""

    def __init__(self, sm, mask, x0, y0, cell, cfg):
        self.cfg, self.cell = cfg, cell
        ny, nx = mask.shape
        self.shape, self.nx = mask.shape, nx
        self.cells = np.flatnonzero(mask)
        cid = np.full(mask.size, -1, np.int32)
        cid[self.cells] = np.arange(len(self.cells))
        self.cxy = np.stack([x0 + (self.cells % nx + .5) * cell, y0 + (self.cells // nx + .5) * cell], 1)
        ci = np.floor((sm.xy[:, 0] - x0) / cell).astype(int)
        cj = np.floor((sm.xy[:, 1] - y0) / cell).astype(int)
        ok = (ci >= 0) & (ci < nx) & (cj >= 0) & (cj < ny)
        on = np.full(len(ci), -1, np.int32)
        on[ok] = cid[cj[ok] * nx + ci[ok]]
        near = np.flatnonzero(on >= 0)
        keep = np.zeros(len(ci), bool)
        keep[near] = True
        gap = np.diff(near) > 1
        for p, q in zip(near[:-1][gap], near[1:][gap]):
            if q - p <= BRIDGE and sm.line[p] == sm.line[q]:
                keep[p:q] = True
        k = np.flatnonzero(keep)
        self.xy, self.h, self.g, self.w, self.on = sm.xy[k], sm.h[k], sm.g[k], sm.w[k], on[k]
        brk = np.r_[True, (np.diff(k) != 1) | (np.diff(sm.line[k]) != 0)][:len(k)]
        st = np.flatnonzero(brk)
        ln = np.cumsum(brk) - 1
        self.lo, self.hi = st[ln], np.r_[st[1:], len(k)][ln]   # the line each sample is on: [lo, hi)
        self._table(ci[k], cj[k], cid)
        n = len(self.cells)
        self.owner = np.full(n, -1, np.int32)
        self.dead = np.zeros(len(k), bool)
        self.arms: list[Arm] = []

    def _table(self, ci, cj, cid):
        """rows (cell, sample): the nearest sample of every pass within REACH of every cell"""
        ny, nx = self.shape
        r = int(np.ceil(REACH / self.cell))
        nw = int(self.w.max()) + 1 if len(self.w) else 1
        K, D, I = [], [], []
        idx = np.arange(len(self.xy), dtype=np.int32)
        for dj in range(-r, r + 1):
            for di in range(-r, r + 1):
                j, i = cj + dj, ci + di
                ok = (j >= 0) & (j < ny) & (i >= 0) & (i < nx)
                c = cid[j[ok] * nx + i[ok]]
                m = c >= 0
                c, t = c[m], idx[ok][m]
                d = np.hypot(*(self.cxy[c] - self.xy[t]).T).astype(np.float32)
                m = d <= REACH
                K.append(c[m].astype(np.int64) * nw + self.w[t[m]])
                D.append(d[m])
                I.append(t[m])
        K, D, I = np.concatenate(K), np.concatenate(D), np.concatenate(I)
        o = np.lexsort((D, K))
        K, I = K[o], I[o]
        del D, o
        f = np.r_[True, np.diff(K) > 0] if len(K) else np.zeros(0, bool)
        self.rc, self.rs = (K[f] // nw).astype(np.int32), I[f]
        n = len(self.cells)
        self.cs = np.searchsorted(self.rc, np.arange(n + 1))
        self.by_s = np.argsort(self.rs, kind='stable')
        self.ss = np.searchsorted(self.rs[self.by_s], np.arange(len(self.xy) + 1))
        self.bin = ((self.h % (2 * np.pi)) / (2 * np.pi) * BINS).astype(int) % BINS
        self.H = np.bincount(self.rc.astype(np.int64) * BINS + self.bin[self.rs], minlength=n * BINS).reshape(n, BINS).astype(np.int32)
        s = np.flatnonzero(self.on >= 0)
        self.cell_s = s[np.argsort(self.on[s], kind='stable')]
        self.cc = np.searchsorted(self.on[self.cell_s], np.arange(n + 1))

    @staticmethod
    def _gather(ptr, idx):
        """positions ptr[i]..ptr[i+1] for every i in idx, joined"""
        n = ptr[idx + 1] - ptr[idx]
        if not n.sum():
            return np.zeros(0, np.int64)
        return np.repeat(ptr[idx] - np.r_[0, np.cumsum(n)[:-1]], n) + np.arange(n.sum())

    # ---- hubs
    def hubs(self):
        """Flat ground where bundles meet, 40 to 180 degrees apart: one arm each, taken before any stream."""
        cfg = self.cfg
        n = len(self.cells)
        flat = np.abs(self.g[self.rs]) < cfg['hub_grade']
        cnt = np.diff(self.cs)
        flat = np.bincount(self.rc[flat], minlength=n) > 0.5 * np.maximum(cnt, 1)
        two = sum(np.roll(self.H, k, 1) for k in (-1, 0, 1)) >= 2
        cross, head_on = np.zeros(n, bool), np.zeros(n, bool)
        for k in range(4, BINS // 2 + 1):  # 40 to 180 degrees apart; over 140 is head-on
            met = (two & np.roll(two, k, 1)).any(1)
            if k <= 14:
                cross |= met
            else:
                head_on |= met
        flat_g = np.zeros(self.shape, bool)
        flat_g.ravel()[self.cells[flat]] = True
        self._hubs_from(flat & cross, flat_g)
        self._hubs_from(flat & head_on & (self.owner < 0), flat_g, compact=True)

    def _hubs_from(self, cells, flat_g, compact=False):
        """A hub of every stretch of flat ground around the cells. compact: the ground must be a patch, not a
        corridor however it bends (two directions along one make that too). One that touches a hub there is joins
        it, when the two together are a patch still."""
        cfg, n = self.cfg, len(self.cells)
        seed = np.zeros(self.shape, bool)
        seed.ravel()[self.cells[cells]] = True
        if not seed.any():
            return
        g = ndimage.binary_opening(ndimage.binary_closing(np.pad(seed, 8), N8, iterations=4)[8:-8, 8:-8] & flat_g, N8)
        g = ndimage.binary_dilation(g, N8, iterations=3, mask=flat_g)
        lab, _ = ndimage.label(g, N8)
        cid = np.full(g.size, -1, np.int32)
        cid[self.cells] = np.arange(n)
        owned = np.zeros(g.shape, bool)
        owned.ravel()[self.cells[self.owner >= 0]] = True
        for k, box in enumerate(ndimage.find_objects(lab), start=1):
            sl = tuple(slice(max(b.start - 1, 0), b.stop + 1) for b in box)
            patch = lab[sl] == k
            free = patch & ~owned[sl]
            if not free.any():
                continue
            rr, cc = np.nonzero(free)
            c = cid[(rr + sl[0].start) * self.shape[1] + cc + sl[1].start]
            c = c[c >= 0]
            if compact and (ndimage.binary_dilation(patch, N8) & owned[sl]).any():
                self._join_hub(c, ndimage.binary_dilation(free, N8), sl)
                continue
            if len(c) * self.cell ** 2 < cfg['hub_size_m'] ** 2:
                continue  # a pocket: the arms that meet there share it
            if compact and _lengths(free) > HUB_LENGTHS:
                continue
            self.arms.append(Arm(self.cxy[c].mean(0)[None], 'hub'))
            self._own(c, len(self.arms) - 1)

    def _join_hub(self, c, near, sl):
        """The free flat cells c go to the hub most of them that touch one touch (near: them and their rim, in
        the window sl of the grid), if hub and cells together are a patch."""
        owner = np.full(self.shape, -1, np.int32)
        owner.ravel()[self.cells] = self.owner
        by = owner[sl][near]
        if not (by >= 0).any():
            return
        k = int(np.bincount(by[by >= 0]).argmax())
        both = np.r_[np.flatnonzero(self.owner == k), c]
        rr, col = np.divmod(self.cells[both], self.shape[1])
        union = np.zeros((np.ptp(rr) + 1, np.ptp(col) + 1), bool)
        union[rr - rr.min(), col - col.min()] = True
        if _lengths(union) <= HUB_LENGTHS:
            self._own(c, k)
            self.arms[k].path = self.cxy[both].mean(0)[None]

    # ---- streams
    def _own(self, c, k):
        """arm k takes the cells c; the busyness of the free samples nearby is brought up to date"""
        self.owner[c] = k
        s = self.cell_s[self._gather(self.cc, c)]   # samples now on owned ground no longer count as company
        rows = self.by_s[self._gather(self.ss, s)]
        np.subtract.at(self.H, (self.rc[rows], self.bin[self.rs[rows]]), 1)
        self._busy_of(np.unique(self.rc[rows]))
        self.n[s] = 0

    def _busy_of(self, c):
        """self.n of the free samples on the cells c: the passes there that head within 35 degrees of them"""
        s = self.cell_s[self._gather(self.cc, c)]
        s = s[(self.owner[self.on[s]] < 0) & ~self.dead[s]]
        b, H = self.bin[s], self.H[self.on[s]]
        i = np.arange(len(s))
        self.n[s] = sum(H[i, (b + k) % BINS] for k in range(-3, 4))

    def _mates(self, i):
        c = self.on[i]
        if c < 0:
            return np.array([i])
        k = self.rs[self.cs[c]:self.cs[c + 1]]
        return k[(off(self.h[k], self.h[i]) <= self.turn) & (self.on[k] >= 0) & (self.owner[self.on[k]] < 0)]

    def _trace(self, i, d):
        """Follow most of the company from sample i, down (d = 1) or up (-1) the way they ski."""
        out, seen, cur = [], set(), i
        while len(out) < 4000:
            k = self._mates(cur)
            j = k + d * 2 * HALF
            ok = (j >= self.lo[k]) & (j < self.hi[k])
            k, j = k[ok], j[ok]
            nxt = cur
            if len(k):
                X = self.xy[j]
                g = (np.hypot(X[:, None, 0] - X[None, :, 0], X[:, None, 1] - X[None, :, 1]) <= TOGETHER_M).sum(1)
                me = np.flatnonzero(k == cur)
                if not (len(me) and g[me[0]] >= g.max()):
                    v = X - self.xy[k]
                    bend = off(np.arctan2(d * v[:, 1], d * v[:, 0]), self.h[cur])
                    c = np.flatnonzero(g == g.max())
                    nxt = int(k[c[np.argmin(bend[c])]])
            if nxt != cur:
                out.append(nxt)
            lo, hi = self.lo[nxt], self.hi[nxt]
            for _ in range(4):
                q = nxt + d
                if not lo <= q < hi or (self.on[q] >= 0 and self.owner[self.on[q]] >= 0) or self.dead[q] or q in seen:
                    return out
                seen.add(q)
                nxt = q
                out.append(q)
            cur = nxt
        return out

    def _skis_with(self, path, f, j, u):
        """Which samples f (at u m beside point j of the path) ski with the line. Those whose pass turns up to
        parallel_deg off it form a chain outwards from the line with gaps up to strip_gap_m. A pass that turns
        more is coming or going: it must be the closer to the chain (or the line) the more it turns, down to
        touching it at turn_deg. A turn is read on long chords (120 and 240 m; the smaller turn counts), which carving
        and wide turns about a parallel line do not sway; a pass coming in or leaving is turned on both."""
        gap_m, par = self.cfg['strip_gap_m'], np.radians(self.cfg['parallel_deg'])
        turn = np.full(len(f), np.pi)
        for half in (TURN_HALF, 2 * TURN_HALF):
            # the same stretch of pass and line, cut where either of them ends
            back = np.minimum(np.minimum(f - self.lo[f], j), half)
            fwd = np.minimum(np.minimum(self.hi[f] - 1 - f, len(path) - 1 - j), half)
            v = self.xy[f + fwd] - self.xy[f - back]
            w = path[j + fwd] - path[j - back]
            turn = np.minimum(turn, off(np.arctan2(v[:, 1], v[:, 0]), np.arctan2(w[:, 1], w[:, 0])))
        beside = np.flatnonzero(turn <= par)
        take = np.zeros(len(f), bool)
        take[beside] = _chain(j[beside], u[beside], gap_m)
        hop = self._hops(f[beside], take[beside]) if len(beside) else take[beside]
        if hop.any():  # what hung on by them goes too
            stay = beside[take[beside] & ~hop]
            take[beside] = False
            take[stay] = _chain(j[stay], u[stay], gap_m)
        rest = np.flatnonzero(turn > par)
        if len(rest):
            room = gap_m * np.clip(1 - (turn[rest] - par) / max(self.turn - par, 1e-9), 0, 1)
            # the chain's samples and the line itself; points of the path lie far apart in the first axis
            held = np.r_[np.c_[np.arange(len(path)) * 1000.0, np.zeros(len(path))], np.c_[j[take] * 1000.0, u[take]]]
            take[rest] = cKDTree(held).query(np.c_[j[rest] * 1000.0, u[rest]])[0] <= room
        return take

    def _hops(self, f, take):
        """Which of the samples f the chain took from a pass of the slope beside this one: it left out what the same
        pass skied before and after, over less than min_segment_m between. The chain crosses to that slope wherever
        a single skier came close to it, and a strip right across it would cut it in two."""
        o = np.argsort(f)
        g, t = f[o], take[o]
        new = np.flatnonzero(np.r_[True, (np.diff(t) != 0) | (self.lo[g[1:]] != self.lo[g[:-1]])])
        last = np.r_[new[1:], len(g)] - 1
        line, took = self.lo[g[new]], t[new]
        between = np.zeros(len(new), bool)  # the stretches either side are the same pass, left out
        between[1:-1] = (line[1:-1] == line[:-2]) & (line[1:-1] == line[2:])
        short = (g[last] - g[new] + 1) * STEP < self.cfg['min_segment_m']
        out = np.zeros(len(f), bool)
        out[o] = np.repeat(took & between & short, last - new + 1)
        return out

    def _claim(self, path, k):
        """The cells of the passes that ski along the path, side by side with gaps up to strip_gap_m."""
        gap_m = self.cfg['strip_gap_m']
        ph = headings(path)
        f = np.flatnonzero(self.on >= 0)
        f = f[self.owner[self.on[f]] < 0]
        lo, hi = path.min(0) - CLAIM_SIDE_M, path.max(0) + CLAIM_SIDE_M
        f = f[((self.xy[f] >= lo) & (self.xy[f] <= hi)).all(1)]
        dist, j = cKDTree(path).query(self.xy[f], distance_upper_bound=CLAIM_SIDE_M)
        ok = np.isfinite(dist)
        f, j = f[ok], j[ok]
        v = self.xy[f] - path[j]
        co, si = np.cos(ph[j]), np.sin(ph[j])
        al, u = v[:, 0] * co + v[:, 1] * si, -v[:, 0] * si + v[:, 1] * co
        ok = (np.abs(al) <= ALONG_M) & (off(self.h[f], ph[j]) <= self.turn)
        f, j, u = f[ok], j[ok], u[ok]
        take = self._skis_with(path, f, j, u)
        rows = self.by_s[self._gather(self.ss, np.unique(f[take]))]
        c = np.unique(self.rc[rows])
        c = c[self.owner[c] < 0]
        self._own(c, k)

    def streams(self):
        own = self.cfg['own_m']
        while len(self.n):
            i = int(np.argmax(self.n))
            if self.n[i] < 1:
                break
            up = self._trace(i, -1)
            ids = up[::-1] + [i] + self._trace(i, 1)
            path = smooth(self.xy[ids]) if len(ids) > 2 else self.xy[ids]
            if (len(path) - 1) * STEP >= own:
                self.arms.append(Arm(path))
                self._claim(path, len(self.arms) - 1)
            self.dead[ids] = True
            self.n[ids] = 0

    # ---- what no stream took
    def _longest(self):
        """The longest line of a pass here; without one, the two cells farthest apart."""
        if len(self.xy):
            i = int(np.argmax(self.hi - self.lo))
            path = self.xy[self.lo[i]:self.hi[i]]
            if len(path) > 2:
                return smooth(path)
        d = self.cxy - self.cxy.mean(0)
        a = self.cxy[np.argmax(np.hypot(*d.T))]
        b = self.cxy[np.argmax(np.hypot(*(self.cxy - a).T))]
        got = resample(np.stack([a, b]))
        return np.stack([a, b]) if got is None else got[0]

    def leftovers(self):
        """Ground no arm took goes to the arm beside it, one that heads the same way first."""
        if not any(g.kind != 'hub' for g in self.arms) and not (self.owner >= 0).all():
            self.arms.append(Arm(self._longest()))
            self.owner[self.owner < 0] = len(self.arms) - 1
            return
        for _ in range(3):
            free = np.flatnonzero(self.owner < 0)
            if not len(free):
                break
            self._give(free, np.flatnonzero(self.owner >= 0))
            self.owner[self._crumbs()] = -1
        free = np.flatnonzero(self.owner < 0)
        if len(free):
            self._give(free, np.flatnonzero(self.owner >= 0))

    def _give(self, free, have):
        run = np.array([g.kind != 'hub' for g in self.arms])
        near = have[run[self.owner[have]]]
        have = near if len(near) else have   # only a hub has ground
        hh = np.zeros(len(self.cells))
        for k in np.unique(self.owner[have]):
            c = have[self.owner[have] == k]
            p = self.arms[k].path
            hh[c] = headings(p)[cKDTree(p).query(self.cxy[c])[1]] if len(p) > 1 else 0
        x = np.bincount(self.rc, weights=np.cos(self.h[self.rs]), minlength=len(self.cells))
        y = np.bincount(self.rc, weights=np.sin(self.h[self.rs]), minlength=len(self.cells))
        n = np.maximum(np.hypot(x, y), 1e-9)
        known = np.diff(self.cs) > 0
        W = LEFTOVER_TURN_M
        tree = cKDTree(np.c_[self.cxy[have], W * np.cos(hh[have]), W * np.sin(hh[have])])
        q = np.c_[self.cxy[free], W * x[free] / n[free], W * y[free] / n[free]]
        q[~known[free], 2:] = 0
        self.owner[free] = self.owner[have[tree.query(q)[1]]]

    def _grid(self):
        g = np.full(self.shape, -1, np.int32)
        g.ravel()[self.cells] = self.owner
        return g

    def _crumbs(self):
        """Cells of small bits cut off from the main body of their arm."""
        g = self._grid()
        bad = []
        for k, box in enumerate(ndimage.find_objects(g + 1)):
            if box is None:
                continue
            lab, m = ndimage.label(g[box] == k, N8)
            if m < 2:
                continue
            size = np.bincount(lab.ravel())
            size[0] = 0
            drop = (size > 0) & (size < min(CRUMB_CELLS, size.max()))
            jj, ii = np.nonzero(drop[lab])
            bad.append((jj + box[0].start) * self.nx + ii + box[1].start)
        if not bad:
            return np.zeros(0, np.int64)
        return np.searchsorted(self.cells, np.concatenate(bad))

    def merge_parallel(self, js):
        """An arm that runs beside another one, the same way and for most of its length, is part of it,
        unless it is a side arm (a real junction ties it to some arm) or lies further out than the other one could
        have claimed: two slopes side by side would become one, too wide to lie on either official run."""
        tied = {j.side for j in js if j.valid}
        g = self._grid()
        for k in range(len(self.arms) - 1, -1, -1):
            mine = np.flatnonzero(self.owner == k)
            arm = self.arms[k]
            if arm.kind == 'hub' or not len(mine) or k in tied:
                continue
            p = arm.path
            h = headings(p, HALF)
            tree = cKDTree(p)
            beside = {}
            j, i = self.cells[mine] // self.nx, self.cells[mine] % self.nx
            for dj, di in ((-2, 0), (2, 0), (0, -2), (0, 2)):
                jj, ii = np.clip(j + dj, 0, self.shape[0] - 1), np.clip(i + di, 0, self.nx - 1)
                o = g[jj, ii]
                for b in np.unique(o[(o >= 0) & (o != k)]):
                    beside.setdefault(int(b), []).append(mine[o == b])
            best = None
            for b, cs in beside.items():
                if self.arms[b].kind == 'hub':
                    continue
                xy = self.cxy[np.unique(np.concatenate(cs))]
                q = self.arms[b].path
                at = tree.query(xy)[1]
                same = off(h[at], headings(q, HALF)[cKDTree(q).query(xy)[1]]) <= np.radians(self.cfg['turn_unsure_deg'])
                share = len(np.unique(at[same])) / len(p)
                if share < BESIDE_SHARE or (best is not None and share <= best[0]):
                    continue
                if (cKDTree(q).query(self.cxy[mine])[0] <= CLAIM_SIDE_M + REACH).mean() >= IN_REACH_SHARE:
                    best = (share, b)
            if best:
                self.owner[mine] = best[1]
                g.ravel()[self.cells[mine]] = best[1]

    def bands(self):
        """The ground dealt out anew, to the arm in whose band it lies deepest."""
        lines = [None if arm.kind == 'hub' else smooth(arm.path) for arm in self.arms]
        lines = [None if p is None else (p, headings(p, HALF)) for p in lines]
        self.owner, bands = deal(lines, self.owner, self.cxy, self.cell)
        for arm, band in zip(self.arms, bands):
            arm.band = band
        for _ in range(3):  # a bit cut off from its arm goes to a neighbour, which may cut off another
            bad = self._crumbs()
            if not len(bad):
                break
            self.owner[bad] = -1
            self._give(bad, np.flatnonzero(self.owner >= 0))

    # ---- junctions
    def junctions(self, official=None):
        """Where passes of one arm leave or join another. official(path) -> the run it lies on, or None."""
        cfg, own = self.cfg, int(self.cfg['own_m'] / STEP)
        lab = np.full(len(self.xy), -1)
        lab[self.on >= 0] = self.owner[self.on[self.on >= 0]]
        hub = np.array([g.kind == 'hub' for g in self.arms])
        ev = {}
        for lo, hi in np.unique(np.stack([self.lo, self.hi], 1), axis=0):
            L = lab[lo:hi]
            cut = np.r_[0, np.flatnonzero(np.diff(L)) + 1, len(L)]
            m = []
            for p, q in zip(cut[:-1], cut[1:]):
                if q - p < VISIT_M / STEP or L[p] < 0:
                    continue
                if m and m[-1][0] == L[p]:
                    m[-1][2] = q
                else:
                    m.append([int(L[p]), p, q])
            for (l1, s1, e1), (l2, s2, e2) in zip(m, m[1:]):
                if s2 - e1 <= LEAVE_M / STEP and not hub[l1] and not hub[l2]:
                    ev.setdefault((l1, l2), []).append((lo + e1 - 1, lo + s2, e1 - s1, e2 - s2))
        out, trees = [], {}
        for (l1, l2), found in sorted(ev.items()):
            trunk, side, split = (l1, l2, True) if l1 < l2 else (l2, l1, False)  # the lower arm is the busier
            found = [e for e in found if e[3 if split else 2] >= own]
            if not found:
                continue
            path = self.arms[trunk].path
            if trunk not in trees:
                q = np.flatnonzero(lab == trunk)
                trees[trunk] = (cKDTree(self.xy[q]), q, cKDTree(path))
            tree, q, line = trees[trunk]
            gone = {int(self.w[e[0]]) for e in found}
            pts = []
            d = -1 if split else 1    # back into the trunk, to where the pass still ran with the others
            for e in found:
                i = p = e[0] if split else e[1]
                for m in range(40):
                    j = i + d * m
                    if not self.lo[i] <= j < self.hi[i] or lab[j] != trunk:
                        break
                    p = j
                    near = q[tree.query_ball_point(self.xy[j], NEAR_M)]
                    near = near[off(self.h[near], self.h[j]) <= self.turn]
                    if any(int(w) not in gone for w in np.unique(self.w[near])):
                        break
                e2 = min(max(p - d * 2 * HALF, self.lo[p]), self.hi[p] - 1)
                v = (self.xy[e2] - self.xy[p]) * -d
                t = int(line.query(self.xy[p])[1])
                t2 = min(max(t - d * 2 * HALF, 0), len(path) - 1)
                tv = (path[t2] - path[t]) * -d if t2 != t else np.array([np.cos(headings(path)[t]), np.sin(headings(path)[t])])
                ang = np.degrees(off(np.arctan2(v[1], v[0]), np.arctan2(tv[1], tv[0])))
                pts.append((t * STEP, *self.xy[p], float(ang), int(self.w[p])))
            pts.sort()
            groups = []
            for p in pts:
                if groups and p[0] - groups[-1][-1][0] <= own * STEP:
                    groups[-1].append(p)
                else:
                    groups.append([p])
            sp = self.arms[side].path
            mine = official(sp[:END_PATH] if split else sp[-END_PATH:]) if official is not None else None
            for g in groups:
                n, ang = len({p[4] for p in g}), float(np.median([p[3] for p in g]))
                at = float(np.median([p[0] for p in g]))
                t = int(at / STEP)
                change = mine is not None and mine != official(path[max(t - 10, 0):t + 11])
                enough = n >= cfg['side_passes'] or mine is not None
                ok = enough and (ang >= cfg['turn_deg'] or (ang >= cfg['turn_unsure_deg'] and change))
                if ang >= cfg['turn_unsure_deg'] or ok:
                    x, y = np.mean([p[1:3] for p in g], axis=0)
                    out.append(Junction(float(x), float(y), trunk, side, n, ang, at, bool(ok), split))
        return out

    # ---- two-way links
    def links(self):
        """A flat arm that enough passes ski each way, most of its length, is a link."""
        cfg = self.cfg
        lab = np.full(len(self.xy), -1)
        lab[self.on >= 0] = self.owner[self.on[self.on >= 0]]
        for k, arm in enumerate(self.arms):
            s = np.flatnonzero(lab == k)
            if arm.kind != 'run' or len(arm.path) < 2 or not len(s):
                continue
            at = cKDTree(arm.path).query(self.xy[s])[1]
            turn = off(self.h[s], headings(arm.path, HALF)[at])
            both = True
            for way in (turn <= LINK_TURN, turn >= np.pi - LINK_TURN):
                pairs = np.unique(np.stack([self.w[s[way]], at[way]], 1), axis=0)
                _, covered = np.unique(pairs[:, 0], return_counts=True)
                g = self.g[s[way]]
                g = g[np.isfinite(g)]
                both &= bool((covered >= cfg['pass_share'] * len(arm.path)).sum() >= cfg['side_passes']
                             and len(g) and abs(np.median(g)) < cfg['hub_grade'])
            if both:
                arm.kind = 'link'

    def run(self, official=None):
        """(arms with their cells of this piece's grid, every junction found, valid or not)"""
        self.turn = np.radians(self.cfg['turn_deg'])
        self.n = np.zeros(len(self.xy), np.int64)
        self._busy_of(np.arange(len(self.cells)))
        self.hubs()
        self.streams()
        self.leftovers()
        for arm in self.arms:
            if arm.kind != 'hub':
                path = unhook(arm.path)
                head = int(np.flatnonzero((arm.path == path[0]).all(axis=1))[0])
                arm.trim = (head * STEP, (len(arm.path) - head - len(path)) * STEP)
                arm.path = path
        self.merge_parallel(self.junctions(official))
        self.bands()
        js = self.junctions(official)
        self.links()
        used = np.unique(self.owner)
        new = {int(k): n for n, k in enumerate(used)}
        arms = [self.arms[k] for k in used]
        js = [j for j in js if j.trunk in new and j.side in new]
        for j in js:
            j.trunk, j.side = new[j.trunk], new[j.side]
        for n, (k, arm) in enumerate(zip(used, arms)):
            c = np.flatnonzero(self.owner == k)
            arm.cells = self.cells[c]
            arm.at = cKDTree(arm.path).query(self.cxy[c])[1] * STEP
            if arm.kind != 'hub':
                arm.cuts = trunk_cuts([j for j in js if j.trunk == n and j.valid], (len(arm.path) - 1) * STEP, self.cfg)
        return arms, js


def trunk_cuts(js, length, cfg):
    """Metres along the trunk where it is cut across: near junctions count as one, and no piece gets short."""
    groups = []
    for j in sorted(js, key=lambda j: j.at):
        if groups and j.at - groups[-1][-1].at <= cfg['junction_merge_m']:
            groups[-1].append(j)
        else:
            groups.append([j])
    want = [(sum(j.passes for j in g), sum(j.at * j.passes for j in g) / sum(j.passes for j in g)) for g in groups]
    cuts = []
    for _, at in sorted(want, reverse=True):
        if all(abs(at - o) >= cfg['min_segment_m'] for o in [0.0, length] + cuts):
            cuts.append(at)
    return sorted(cuts)


def official_lookup(runs):
    """path -> the official run group most of it lies on (within ON_RUN_M and along it), or None. runs:
    load_runs output. Of groups with as many points the bigger one wins, as in officials.pick_group: never by the
    group's number, which counts over the whole runs file and so moves with runs far away."""
    P, H, G, keys, size = [], [], [], [], {}
    for r in runs or []:
        q = _densify(r.xy, STEP)
        if len(q) < 2:
            continue
        P.append(q)
        H.append(headings(q))
        G.append(np.full(len(q), len(keys)))
        keys.append(group_key(r))
        size[group_key(r)] = r.size
    if not P:
        return None
    P, H, G = np.vstack(P), np.concatenate(H), np.concatenate(G)
    tree = cKDTree(P)
    rank = {k: n for n, k in enumerate(sorted(size, key=size.get))}

    def at(path):
        votes = {}
        for q, a in zip(path, headings(path)):
            i = np.array(tree.query_ball_point(q, ON_RUN_M), int)
            if len(i):
                t = off(H[i], a)
                i = i[np.minimum(t, np.pi - t) <= ON_RUN_TURN]   # the feed's lines may be drawn uphill
            for k in {keys[g] for g in G[i]}:
                votes[k] = votes.get(k, 0) + 1
        if not votes:
            return None
        k, n = min(votes.items(), key=lambda v: (-v[1], rank[v[0]]))
        return k if n >= ON_RUN_SHARE * len(path) else None
    return at


def find_arms(a, c, s, sh, cfg, official=None) -> Arms:
    """The arms of an area. a: its passes, c: their corrected heights, s: the grid, sh: the shape whose mask
    is split, official: load_runs output or None."""
    mask = np.asarray(sh.mask, bool)
    owner = np.full(mask.shape, -1, np.int32)
    sm = Samples(a, c)
    lookup = official_lookup(official)
    comp, _ = ndimage.label(mask, N8)
    arms, valid, unsure = [], [], []
    for k, box in enumerate(ndimage.find_objects(comp), start=1):
        m = comp[box] == k
        r0, c0 = box[0].start, box[1].start
        got, js = Piece(sm, m, s.x0 + c0 * s.cell, s.y0 + r0 * s.cell, s.cell, cfg).run(lookup)
        for j in js:
            j.trunk += len(arms)
            j.side += len(arms)
            (valid if j.valid else unsure).append(j)
        for g in got:
            g.cells = (g.cells // m.shape[1] + r0) * mask.shape[1] + g.cells % m.shape[1] + c0
            owner.ravel()[g.cells] = len(arms)
            arms.append(g)
    return Arms(arms, owner, valid, unsure, sm)
