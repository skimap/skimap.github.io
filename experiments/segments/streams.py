"""Prototype for tools/surface/junctions.py: segments from the direction people ski.

Every pass is resampled to 5 m and headed by its 60 m chord. Flat ground where bundles cross is a hub. Then the
busiest stream of passes claims the ground its passes ski, the next one what is left, and so on: an arm. A junction is
where passes leave one arm for another. Works on one connected piece of the skied area at a time."""
from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
from scipy import ndimage
from scipy.spatial import cKDTree

STEP = 5.0
HALF = 6          # samples either side: a 60 m chord
REACH = 12.0      # a pass covers the cells this close to it
BINS = 36
N8 = np.ones((3, 3), int)
DEFAULTS = {'turn_deg': 35.0, 'turn_unsure_deg': 25.0, 'own_m': 60.0, 'side_passes': 2, 'junction_merge_m': 40.0,
            'hub_grade': 0.07, 'hub_min_m': 30.0, 'strip_gap_m': 25.0, 'min_segment_m': 120.0,
            'beside_share': 0.6}


@dataclass
class Arm:
    path: np.ndarray             # centre line every 5 m, in the direction of travel
    kind: str = 'run'            # 'run' or 'hub'
    cells: np.ndarray = None     # flat indices into the area's grid
    at: np.ndarray = None        # metres along the path, one per cell
    cuts: list = field(default_factory=list)


@dataclass
class Junction:
    x: float
    y: float
    trunk: int
    side: int
    passes: int
    angle: float
    at: float                    # metres along the trunk
    valid: bool


def off(a, b):
    """Angle between two headings, 0..pi."""
    return np.abs((a - b + np.pi) % (2 * np.pi) - np.pi)


def headings(q, k=3):
    i = np.arange(len(q))
    v = q[np.minimum(i + k, len(q) - 1)] - q[np.maximum(i - k, 0)]
    return np.arctan2(v[:, 1], v[:, 0])


def resample(xy, *more):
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


class Samples:
    """All passes of an area, resampled."""

    def __init__(self, a, z):
        xy, h, g, w = [], [], [], []
        starts = np.flatnonzero(np.r_[True, np.diff(a.pass_id) != 0][:len(a.pass_id)])
        for k, (s, e) in enumerate(zip(starts, np.r_[starts[1:], len(a.pass_id)])):
            got = resample(np.asarray(a.xy[s:e], float), np.asarray(z[s:e], float))
            if got is None:
                continue
            q, zz = got
            i = np.arange(len(q))
            lo, hi = np.maximum(i - 3, 0), np.minimum(i + 3, len(q) - 1)
            xy.append(q)
            h.append(headings(q, HALF))
            g.append((zz[lo] - zz[hi]) / ((hi - lo) * STEP))
            w.append(np.full(len(q), k))
        if not xy:
            xy, h, g, w = [np.zeros((0, 2))], [np.zeros(0)], [np.zeros(0)], [np.zeros(0, int)]
        self.xy = np.vstack(xy)
        self.h, self.g, self.w = np.concatenate(h), np.concatenate(g), np.concatenate(w)
        self.ids = a.pass_id[starts]


class Piece:
    """One connected piece of the skied area with the passes on it."""

    def __init__(self, sm, mask, x0, y0, cell, cfg):
        self.cfg, self.cell, self.x0, self.y0 = cfg, cell, x0, y0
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
        # a pass that leaves the piece for up to 60 m is still one line
        near = np.flatnonzero(on >= 0)
        keep = np.zeros(len(ci), bool)
        keep[near] = True
        for p, q in zip(near[:-1][np.diff(near) > 1], near[1:][np.diff(near) > 1]):
            if q - p <= 12 and sm.w[p] == sm.w[q]:
                keep[p:q] = True
        k = np.flatnonzero(keep)
        self.src = k
        self.xy, self.h, self.g, self.w, self.on = sm.xy[k], sm.h[k], sm.g[k], sm.w[k], on[k]
        brk = np.r_[True, (np.diff(k) != 1) | (np.diff(self.w) != 0)]
        brk = brk[:len(k)]
        st = np.flatnonzero(brk)
        ln = np.cumsum(brk) - 1
        self.lo, self.hi = st[ln], np.r_[st[1:], len(k)][ln]   # the line each sample is on: [lo, hi)
        self._table(ci[k], cj[k], cid)
        n = len(self.cells)
        self.owner = np.full(n, -1, np.int32)
        self.dead = np.zeros(len(k), bool)
        self.arms: list[Arm] = []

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
        return np.stack([a, b])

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
        cfg = self.cfg
        n = len(self.cells)
        flat = np.abs(self.g[self.rs]) < cfg['hub_grade']
        cnt = np.diff(self.cs)
        flat = np.bincount(self.rc[flat], minlength=n) > 0.5 * np.maximum(cnt, 1)
        C = sum(np.roll(self.H, k, 1) for k in (-1, 0, 1)) >= 2
        cross = np.zeros(n, bool)
        for k in range(4, 15):   # 40 to 140 degrees apart
            cross |= (C & np.roll(C, k, 1)).any(1)
        seed = np.zeros(self.shape, bool)
        flat_g = np.zeros(self.shape, bool)
        seed.ravel()[self.cells[flat & cross]] = True
        flat_g.ravel()[self.cells[flat]] = True
        if not seed.any():
            return
        g = ndimage.binary_opening(ndimage.binary_closing(np.pad(seed, 8), N8, iterations=4)[8:-8, 8:-8] & flat_g, N8)
        g = ndimage.binary_dilation(g, N8, iterations=3, mask=flat_g)
        lab, m = ndimage.label(g, N8)
        cid = np.full(g.size, -1, np.int32)
        cid[self.cells] = np.arange(n)
        for k, box in enumerate(ndimage.find_objects(lab), start=1):
            size = max(box[0].stop - box[0].start, box[1].stop - box[1].start) * self.cell
            if size < cfg['hub_min_m']:
                continue
            c = cid[np.flatnonzero(lab == k)]
            mid = self.cxy[c].mean(0)
            self.arms.append(Arm(mid[None], 'hub'))
            self._own(c, len(self.arms) - 1)

    # ---- streams
    def _own(self, c, k):
        """arm k takes the cells c; the busyness of the free samples nearby is brought up to date"""
        self.owner[c] = k
        s = self.cell_s[self._gather(self.cc, c)]   # samples now on owned ground no longer count as company
        rows = self.by_s[self._gather(self.ss, s)]
        np.subtract.at(self.H, (self.rc[rows], self.bin[self.rs[rows]]), 1)
        self.busy_of(np.unique(self.rc[rows]))
        self.n[s] = 0

    def busy_of(self, c):
        s = self.cell_s[self._gather(self.cc, c)]
        s = s[(self.owner[self.on[s]] < 0) & ~self.dead[s]]
        b, H = self.bin[s], self.H[self.on[s]]
        i = np.arange(len(s))
        self.n[s] = sum(H[i, (b + k) % BINS] for k in range(-3, 4))

    def mates(self, i):
        c = self.on[i]
        if c < 0:
            return np.array([i])
        k = self.rs[self.cs[c]:self.cs[c + 1]]
        return k[(off(self.h[k], self.h[i]) <= self.turn) & (self.on[k] >= 0) & (self.owner[self.on[k]] < 0)]

    def trace(self, i, d):
        """Follow most of the company from sample i, down (d = 1) or up (-1) the way they ski."""
        out, seen, cur = [], set(), i
        while len(out) < 4000:
            k = self.mates(cur)
            j = k + d * 2 * HALF
            ok = (j >= self.lo[k]) & (j < self.hi[k])
            k, j = k[ok], j[ok]
            nxt = cur
            if len(k):
                X = self.xy[j]
                g = (np.hypot(X[:, None, 0] - X[None, :, 0], X[:, None, 1] - X[None, :, 1]) <= 20).sum(1)
                me = np.flatnonzero(k == cur)
                if not (len(me) and g[me[0]] >= g.max()):
                    v = X - self.xy[k]
                    bend = off(np.arctan2(d * v[:, 1], d * v[:, 0]), self.h[cur])
                    c = np.flatnonzero(g == g.max())
                    nxt = int(k[c[np.argmin(bend[c])]])
            if nxt != cur:
                out.append(nxt)
            lo, hi, moved = self.lo[nxt], self.hi[nxt], False
            for _ in range(4):
                q = nxt + d
                if not lo <= q < hi or (self.on[q] >= 0 and self.owner[self.on[q]] >= 0) or self.dead[q] or q in seen:
                    return out
                seen.add(q)
                nxt, moved = q, True
                out.append(q)
            cur = nxt
        return out

    def claim(self, path, k):
        """The cells of the passes that ski along the path, side by side with gaps up to strip_gap_m."""
        gap_m = self.cfg['strip_gap_m']
        ph = headings(path)
        f = np.flatnonzero(self.on >= 0)
        f = f[self.owner[self.on[f]] < 0]
        lo, hi = path.min(0) - 90, path.max(0) + 90
        f = f[((self.xy[f] >= lo) & (self.xy[f] <= hi)).all(1)]
        dist, j = cKDTree(path).query(self.xy[f], distance_upper_bound=90)
        ok = np.isfinite(dist)
        f, j = f[ok], j[ok]
        v = self.xy[f] - path[j]
        co, si = np.cos(ph[j]), np.sin(ph[j])
        al, u = v[:, 0] * co + v[:, 1] * si, -v[:, 0] * si + v[:, 1] * co
        ok = (np.abs(al) <= 9) & (off(self.h[f], ph[j]) <= self.turn)
        f, j, u = f[ok], j[ok], u[ok]
        take = np.zeros(len(f), bool)
        J, U, I = np.concatenate([j - 1, j, j + 1]), np.tile(u, 3), np.tile(np.arange(len(f)), 3)
        for side in (1, -1):
            m = np.flatnonzero(side * U >= 0)
            o = np.lexsort((np.abs(U[m]), J[m]))
            m = m[o]
            if not len(m):
                continue
            uu, jb = np.abs(U[m]), J[m]
            first = np.r_[True, np.diff(jb) > 0]
            gap = np.where(first, uu > gap_m, np.r_[0, np.diff(uu)] > gap_m)
            cg = np.cumsum(gap)
            good = cg == (cg - gap)[first][np.cumsum(first) - 1]
            take[I[m[good]]] = True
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
            up = self.trace(i, -1)
            ids = up[::-1] + [i] + self.trace(i, 1)
            path = smooth(self.xy[ids]) if len(ids) > 2 else self.xy[ids]
            if (len(path) - 1) * STEP < own:
                self.dead[ids] = True
                self.n[ids] = 0
                continue
            self.arms.append(Arm(path))
            self.claim(path, len(self.arms) - 1)
            self.dead[ids] = True
            self.n[ids] = 0

    def leftovers(self):
        """Ground no arm took goes to the arm beside it, one that heads the same way first."""
        if not any(g.kind == 'run' for g in self.arms) and not (self.owner >= 0).all():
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
        run = np.array([g.kind == 'run' for g in self.arms])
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
        W = 30.0   # metres a turn of one radian is worth
        tree = cKDTree(np.c_[self.cxy[have], W * np.cos(hh[have]), W * np.sin(hh[have])])
        q = np.c_[self.cxy[free], W * x[free] / n[free], W * y[free] / n[free]]
        q[~known[free], 2:] = 0
        self.owner[free] = self.owner[have[tree.query(q)[1]]]

    def _crumbs(self):
        """Cells of small bits cut off from the main body of their arm."""
        g = np.full(self.shape, -1, np.int32)
        g.ravel()[self.cells] = self.owner
        bad = []
        for k, box in enumerate(ndimage.find_objects(g + 1)):
            if box is None:
                continue
            lab, m = ndimage.label(g[box] == k, N8)
            if m < 2:
                continue
            size = np.bincount(lab.ravel())
            size[0] = 0
            drop = (size > 0) & (size < min(400, size.max()))
            jj, ii = np.nonzero(drop[lab])
            bad.append((jj + box[0].start) * self.nx + ii + box[1].start)
        if not bad:
            return np.zeros(0, np.int64)
        return np.searchsorted(self.cells, np.concatenate(bad))

    def merge_parallel(self, js):
        """An arm that runs beside another one, the same way and for most of its length, is part of it,
        unless it is a link: a real junction ties it to some arm."""
        tied = {j.side for j in js if j.valid}
        merged = False
        for k in range(len(self.arms) - 1, -1, -1):
            mine = np.flatnonzero(self.owner == k)
            arm = self.arms[k]
            if arm.kind != 'run' or not len(mine) or k in tied:
                continue
            g = np.full(self.shape, -1, np.int32)
            g.ravel()[self.cells] = self.owner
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
                if self.arms[b].kind != 'run':
                    continue
                xy = self.cxy[np.unique(np.concatenate(cs))]
                q = self.arms[b].path
                at = tree.query(xy)[1]
                same = off(h[at], headings(q, HALF)[cKDTree(q).query(xy)[1]]) <= np.radians(self.cfg['turn_unsure_deg'])
                share = len(np.unique(at[same])) / len(p)
                if share >= self.cfg['beside_share'] and (best is None or share > best[0]):
                    best = (share, b)
            if best:
                self.owner[mine] = best[1]
                merged = True
        return merged

    # ---- junctions
    def junctions(self, official=None):
        """Where passes of one arm leave or join another. official(path) -> name of the run it lies on, or None."""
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
                if q - p < 6 or L[p] < 0:   # under 30 m on an arm is only a visit
                    continue
                if m and m[-1][0] == L[p]:
                    m[-1][2] = q
                else:
                    m.append([int(L[p]), p, q])
            for (l1, s1, e1), (l2, s2, e2) in zip(m, m[1:]):
                if s2 - e1 <= 12 and not hub[l1] and not hub[l2]:
                    ev.setdefault((l1, l2), []).append((lo + e1 - 1, lo + s2, e1 - s1, e2 - s2))
        out, trees = [], {}
        for (l1, l2), found in sorted(ev.items()):
            trunk, side, split = (l1, l2, True) if l1 < l2 else (l2, l1, False)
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
                    near = q[tree.query_ball_point(self.xy[j], 10.0)]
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
            mine = official(sp[:21] if split else sp[-21:]) if official is not None else None
            for g in groups:
                n, ang = len({p[4] for p in g}), float(np.median([p[3] for p in g]))
                at = float(np.median([p[0] for p in g]))
                t = int(at / STEP)
                change = mine is not None and mine != official(path[max(t - 10, 0):t + 11])
                enough = n >= cfg['side_passes'] or mine is not None
                ok = enough and (ang >= cfg['turn_deg'] or (ang >= cfg['turn_unsure_deg'] and change))
                if ang >= cfg['turn_unsure_deg'] or ok:
                    x, y = np.mean([p[1:3] for p in g], axis=0)
                    out.append(Junction(float(x), float(y), trunk, side, n, ang, at, bool(ok)))
        return out

    def run(self, official=None):
        self.turn = np.radians(self.cfg['turn_deg'])
        self.n = np.zeros(len(self.xy), np.int64)
        self.busy_of(np.arange(len(self.cells)))
        self.hubs()
        self.streams()
        self.leftovers()
        js = self.junctions(official)
        if self.merge_parallel(js):
            js = self.junctions(official)
        for k, g in enumerate(self.arms):
            c = np.flatnonzero(self.owner == k)
            g.cells = self.cells[c]
            g.at = cKDTree(g.path).query(self.cxy[c])[1] * STEP if len(c) else np.zeros(0)
            if g.kind == 'run':
                g.cuts = trunk_cuts([j for j in js if j.trunk == k and j.valid], (len(g.path) - 1) * STEP, self.cfg)
        return self.arms, js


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
    """path -> group of the official run most of it lies on (within 20 m and along it), or None."""
    from tools.surface.officials import _densify, group_key
    P, H, G = [], [], []
    keys = []
    for r in runs or []:
        q = _densify(r.xy, 5.0)
        if len(q) < 2:
            continue
        keys.append(group_key(r))
        P.append(q)
        H.append(headings(q))
        G.append(np.full(len(q), len(keys) - 1))
    if not P:
        return lambda path: None
    P, H, G = np.vstack(P), np.concatenate(H), np.concatenate(G)
    tree = cKDTree(P)

    def at(path):
        h = headings(path)
        votes = {}
        for q, a in zip(path, h):
            i = np.array(tree.query_ball_point(q, 20.0), int)
            if len(i):
                t = off(H[i], a)
                i = i[np.minimum(t, np.pi - t) <= np.radians(35)]   # the feed's lines may be drawn uphill
            for k in {keys[g] for g in G[i]}:
                votes[k] = votes.get(k, 0) + 1
        if not votes:
            return None
        k, n = max(sorted(votes.items(), key=lambda v: str(v[0])), key=lambda v: v[1])
        return k if n >= 0.6 * len(path) else None
    return at


def find(a, z, mask, x0, y0, cell, cfg=None, runs=None):
    """(arms, junctions) of an area. Arms carry flat indices into the area's grid."""
    cfg = {**DEFAULTS, **(cfg or {})}
    sm = Samples(a, z)
    official = official_lookup(runs) if runs else None
    comp, _ = ndimage.label(mask, N8)
    arms, js = [], []
    for k, box in enumerate(ndimage.find_objects(comp), start=1):
        m = comp[box] == k
        r0, c0 = box[0].start, box[1].start
        p = Piece(sm, m, x0 + c0 * cell, y0 + r0 * cell, cell, cfg)
        got, jj = p.run(official)
        for j in jj:
            j.trunk += len(arms)
            j.side += len(arms)
        for g in got:   # an arm merged away keeps its number and has no cells
            g.cells = (g.cells // m.shape[1] + r0) * mask.shape[1] + g.cells % m.shape[1] + c0
        arms += got
        js += jj
    return arms, js
