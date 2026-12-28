"""Edges that follow the line people ski. Every arm (junctions.py) is a band beside its own centre line, whose
width changes slowly: where bands meet, the ground goes to the one it lies deepest in, and the skied ground ends
where the bands do. Without this an edge lies wherever single skiers came by, with bays and strips."""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from scipy import ndimage
from scipy.spatial import cKDTree

from tools.surface.shape import _disk

STEP = 5.0           # metres between the points of an arm's line
LASTS = 24           # points either side over which a width has to last: 120 m
EVEN = 3             # points: the rows of cells fall unevenly on the points, over this many they even out
LEAST_M = 9.0        # no band is narrower than this either side of its line
OVER = 1.1           # a band takes ground from another arm only up to this many of its widths out
PAST_M = 6.0         # ground this far beyond the end of a line is ahead of it, not beside it
SMOOTH_M = 12.0      # the borders between segments are rounded over this
SMOOTH_TIMES = 3
KEEP_SHARE = 0.5     # a segment that rounding leaves less than this of its ground is a narrow slope and keeps it
MOVE = 3             # cells the outside edge moves to meet a band, and one more to round it
ROUND = 3.0          # cells the outside edge is rounded over
FAR = 12             # cells: skied ground is nearer than this to every new cell
BLOCK = 1024         # cells: the outside edge is worked out in blocks, the largest areas have 70 million cells
N4 = ndimage.generate_binary_structure(2, 1)
N8 = np.ones((3, 3), int)


@dataclass
class Band:
    line: np.ndarray    # the arm's line, smoothed, a point every STEP
    turn: np.ndarray    # its heading at every point
    left: np.ndarray    # metres from the line to the band's edge at every point
    right: np.ndarray

    def __post_init__(self):
        self.tree = cKDTree(self.line)

    def beside(self, xy):
        """(point of the line, distance to it, metres to its left, whether beyond an end of the line)"""
        d, j = self.tree.query(xy)
        v, co, si = xy - self.line[j], np.cos(self.turn[j]), np.sin(self.turn[j])
        ahead = v[:, 0] * co + v[:, 1] * si
        end = ((j == 0) | (j == len(self.line) - 1)) & (np.abs(ahead) > PAST_M)
        return j, d, v[:, 1] * co - v[:, 0] * si, end

    def depth(self, xy):
        """(how far out every point lies: 0 on the line, 1 at the band's edge; whether beyond an end)"""
        j, d, u, end = self.beside(xy)
        return np.maximum(d, 1e-3) / np.where(u >= 0, self.left[j], self.right[j]), end

    @property
    def reach(self):
        return float(max(self.left.max(), self.right.max()))


def band_of(line, turn, xy, cell) -> Band:
    """The band of an arm that owns the cells at xy: on each side the width its ground has beside every point of
    the line, as far as that lasts."""
    band = Band(line, turn, np.ones(len(line)), np.ones(len(line)))
    j, _, u, end = band.beside(xy)
    left = np.where(end, 0, np.clip(u / cell + .5, 0, 1))  # the line runs through some cells
    for side, part in (('left', left), ('right', ~end - left)):
        w = np.bincount(j, part, len(line)) * cell * cell / STEP
        w = ndimage.uniform_filter1d(w, EVEN, mode='nearest')
        w = ndimage.median_filter(w, min(2 * LASTS + 1, 2 * len(line) - 1), mode='reflect')
        setattr(band, side, np.maximum(ndimage.gaussian_filter1d(w, LASTS / 3, mode='nearest'), LEAST_M))
    return band


def deal(arms, owner, xy, cell):
    """The owner of every cell once each has gone to the band it lies deepest in; hubs keep theirs. Every arm with
    a direction gets its band. arms: (smoothed line, its heading) or None for a hub; owner: arm of every cell at xy."""
    bands = [None] * len(arms)
    best, new = np.full(len(xy), np.inf), owner.copy()
    order = np.argsort(owner, kind='stable')
    starts = np.searchsorted(owner[order], np.arange(len(arms) + 1))
    fixed = np.array([g is None for g in arms])
    for k, arm in enumerate(arms):
        mine = order[starts[k]:starts[k + 1]]
        if arm is None or not len(mine) or len(arm[0]) < 3:
            continue
        band = bands[k] = band_of(*arm, xy[mine], cell)
        r = band.reach * OVER + cell
        c = np.flatnonzero(((xy >= band.line.min(0) - r) & (xy <= band.line.max(0) + r)).all(axis=1))
        c = np.union1d(c, mine)
        q, _ = band.depth(xy[c])
        take = ((owner[c] == k) | (q <= OVER)) & (q < best[c])
        best[c[take]], new[c[take]] = q[take], k
    return np.where(fixed[owner], owner, new), bands


def smooth_borders(labels, cell):
    """Every cell goes to the segment that holds most of the ground around it, weighed by distance. In place."""
    sigma = SMOOTH_M / cell
    pad = int(3 * sigma) + 1
    ground = np.flatnonzero(labels >= 0)
    if not len(ground):
        return
    flat = labels.ravel()
    was = flat[ground]
    best = np.zeros(labels.shape, np.float32)
    for _ in range(SMOOTH_TIMES):
        new = labels.copy()
        best[:] = 0
        for n, box in enumerate(ndimage.find_objects(labels + 1)):
            if box is None:
                continue
            sl = tuple(slice(max(b.start - pad, 0), b.stop + pad) for b in box)
            here = ndimage.gaussian_filter((labels[sl] == n).astype(np.float32), sigma, truncate=3)
            more = here > best[sl]
            best[sl][more], new[sl][more] = here[more], n
        flat[ground] = new.ravel()[ground]
    before = np.bincount(was)
    lost = np.bincount(flat[ground], minlength=len(before)) < KEEP_SHARE * before
    back = lost[was]
    flat[ground[back]] = was[back]


def _blocks(mask, pad):
    """(a block with pad cells around it, the block itself, the block within the first), where anything is skied."""
    ny, nx = mask.shape
    for r in range(0, ny, BLOCK):
        for c in range(0, nx, BLOCK):
            inner = slice(r, min(r + BLOCK, ny)), slice(c, min(c + BLOCK, nx))
            outer = tuple(slice(max(b.start - pad, 0), min(b.stop + pad, n)) for b, n in zip(inner, (ny, nx)))
            if mask[outer].any():
                yield outer, inner, tuple(slice(i.start - o.start, i.stop - o.start) for i, o in zip(inner, outer))


def _inside_bands(got, mask, s):
    """(cells inside a band, skied cells with no band to go by), both bool grids. Beyond the end of a line the
    skied ground stands as it is."""
    inside, free = np.zeros(mask.shape, bool), mask.copy()
    ny, nx = mask.shape
    near = ndimage.iterate_structure(N4, MOVE + 1)
    pad = MOVE + 2
    for k, arm in enumerate(got.arms):
        if arm.band is None or not len(arm.cells):
            continue
        rr, cc = np.divmod(arm.cells, nx)
        r0, c0 = max(rr.min() - pad, 0), max(cc.min() - pad, 0)
        box = np.zeros((min(rr.max() + pad + 1, ny) - r0, min(cc.max() + pad + 1, nx) - c0), bool)
        box[rr - r0, cc - c0] = True
        rr, cc = np.nonzero(ndimage.binary_dilation(box, near))
        rr, cc = rr + r0, cc + c0
        q, end = arm.band.depth(np.stack([s.x0 + (cc + .5) * s.cell, s.y0 + (rr + .5) * s.cell], axis=1))
        inside[rr, cc] |= np.where(end, mask[rr, cc], q <= 1)
        free[rr, cc] = False
    for arm in got.arms:
        if arm.band is None:
            free.ravel()[arm.cells] = True
    return inside, free


def _edge_of(mask, inside, free, strip, thin):
    """The skied ground with its edge moved to the bands' and rounded. What is left of a stub beside a band, too
    narrow to hold a disk `thin` cells in radius, goes."""
    out = np.zeros(mask.shape, bool)
    for outer, inner, within in _blocks(mask, 4 * int(np.ceil(ROUND)) + MOVE + 2 + 2 * thin):
        m = np.pad(mask[outer] | strip[outer], 1)  # a cut is no edge; beyond the grid nothing is skied
        deep = ndimage.distance_transform_cdt(m, 'taxicab')[1:-1, 1:-1]
        m = m[1:-1, 1:-1]
        want = inside[outer] | (m & (free[outer] | (deep > MOVE)))
        want = ndimage.gaussian_filter(want.astype(np.float32), ROUND) > .5
        want = np.where(m, want | (deep > MOVE + 1), want & ndimage.binary_dilation(m, N4, iterations=MOVE + 1))
        want = ndimage.binary_opening(np.pad(want | strip[outer], thin, 'edge'), _disk(thin))[thin:-thin, thin:-thin]
        out[inner] = (want & ~strip[outer])[within]
    return out


def _whole(mask, want, strip, least):
    """want without parts or holes under `least` cells, and with every part of the mask that nothing would be
    left of."""
    lab, _ = ndimage.label(want, N8)
    keep = np.bincount(lab.ravel()) >= least
    keep[0] = False
    want = keep[lab]
    lab, n = ndimage.label(mask, N8)
    gone = np.ones(n + 1, bool)
    gone[lab[want]] = gone[0] = False
    want |= gone[lab]
    lab, _ = ndimage.label(~(want | strip))
    hole = np.bincount(lab.ravel()) < least
    hole[np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))] = hole[0] = False
    return want | hole[lab]


def move_outside(got, s, sh, strip, cfg):
    """The skied ground of an area ends where the bands of its arms do, never far from where it ended before and
    never over a strip. In place: sh.mask and sh.edge, the cells of got's arms, and in all the grids the new cells,
    which are like the nearest skied one, and those given up, which are empty."""
    mask = np.asarray(sh.mask, bool)
    strip = np.zeros(mask.shape, bool) if strip is None else np.asarray(strip, bool)
    want = _whole(mask, _edge_of(mask, *_inside_bands(got, mask, s), strip, cfg['open_r']), strip,
                  cfg['min_piece_cells'])
    grids = [g for g in (got.owner, sh.steep, sh.tilt, sh.z, sh.thin, sh.dem_fill, s.along, s.cross, s.hx, s.hy,
                         s.passes) if g is not None]
    for outer, inner, within in _blocks(want & ~mask, 0):
        around = tuple(slice(max(b.start - FAR, 0), b.stop + FAR) for b in inner)
        rr, cc = np.nonzero(want[inner] & ~mask[inner])
        at = ndimage.distance_transform_edt(~mask[around], return_distances=False, return_indices=True)
        r0, c0 = inner[0].start, inner[1].start
        jj, ii = at[:, rr + r0 - around[0].start, cc + c0 - around[1].start]
        for g in grids:
            g[rr + r0, cc + c0] = g[jj + around[0].start, ii + around[1].start]
    got.owner[~want] = -1
    for g in (sh.steep, sh.tilt, sh.z, s.along, s.cross):
        if g is not None:
            g[mask & ~want] = np.nan
    sh.edge[:] = ndimage.gaussian_filter((want | strip).astype(np.float32), cfg['edge_sigma'])
    sh.mask[:] = want
    ground = np.flatnonzero(got.owner >= 0)
    own = got.owner.ravel()[ground]
    ground = ground[np.argsort(own, kind='stable')]
    for arm, cells in zip(got.arms, np.split(ground, np.cumsum(np.bincount(own, minlength=len(got.arms)))[:-1])):
        arm.cells = cells
        xy = np.stack([s.x0 + (cells % mask.shape[1] + .5) * s.cell, s.y0 + (cells // mask.shape[1] + .5) * s.cell], 1)
        arm.at = cKDTree(arm.path).query(xy)[1] * STEP if len(cells) else np.zeros(0)
