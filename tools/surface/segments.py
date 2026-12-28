"""Cut a streamlined surface into segments, with junctions and per-segment numbers. With cfg['junctions']
the ground is first split by the direction people ski it (junctions.py, where official runs only vote);
without it, along the coverage skeleton. Each stretch is then cut by steepness."""
from __future__ import annotations

import math
import warnings
from dataclasses import dataclass, field, replace
from functools import partial
from types import SimpleNamespace

import numpy as np
from scipy import ndimage
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import dijkstra
from scipy.spatial import cKDTree
from skimage.morphology import skeletonize

from tools.surface.area import to_lonlat
from tools.surface.bands import move_outside, smooth_borders
from tools.surface.colors import RISE_BELOW
from tools.surface.junctions import CRUMB_CELLS, HALF, STEP, find_arms, headings
from tools.surface.passes import covering_passes, piece_grade, read_passes
from tools.surface.shape import MIN_WEIGHT, _nsmooth

N8 = np.ones((3, 3), int)
NEIGH = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]
MIN_BIN_CELLS = 5
STEEPEST_PCT = 92
RISE_MIN_BINS = 3  # a climb this long is a segment of its own, however short
LINE_SMOOTH = 4  # pixels each side in the centre line's moving average
BLOB_SHARE = 0.2  # a part hanging on by a corner or a short neck is a blob only under this share of its segment
N4 = ndimage.generate_binary_structure(2, 1)
THIN = np.hypot(*np.mgrid[-2:3, -2:3]) < 2.5  # 5 cells across without its corners: what it cannot reach is a sliver
SLIVER_CELLS = (6, 60)  # under the first it is only the rounding of a corner, over the second a narrow slope
TONGUES = [np.hypot(*np.mgrid[-r:r + 1, -r:r + 1]) < r + 0.5 for r in (5, 6)]  # 33 and 39 m across
OPEN_SHARE = 0.4  # a strip lies between other segments; with more open snow beside it, it is a slope's own edge
MIXED_TURN = math.cos(math.radians(45))  # a pass heading further off the arm than this goes another way
MIXED_SHARE = 0.25  # over this share of such passes around a cell, its mean heading does not stand for the arm
POCKET_CELLS = 250  # a segment of less ground than this, and not a long one, is a pocket in the ones around it
CHUNK = 5_000       # cells looked up at once
HUB_END_M = 30  # an arm that ends this close to a hub ends at it
CHORD_HALF_M = 30  # the heading at the middle of a line


@dataclass
class Segment:
    id: str
    cells: np.ndarray
    branch: int
    length_m: float
    width_m: float
    avg: float
    steepest: float
    tilt: float | None
    rough: bool
    passes: int
    heading: float
    fall: float | None
    ends: tuple  # names of its top and bottom; more: junctions on it where it is not cut
    time_s: float | None
    centre: tuple
    end_xy: tuple = ((np.nan, np.nan), (np.nan, np.nan))
    descents: list = field(default_factory=list)  # ids of the descents among its passes, ascending
    up: float | None = None  # metres climbed, on an uphill segment only
    kind: str = 'run'  # 'run', 'link' (skied both ways) or 'hub' (a flat area)
    line: np.ndarray | None = None  # centre line, (n, 2) metres in the direction of travel


def _degree(sk):
    return ndimage.convolve(sk.astype(int), N8, mode='constant') - sk


RING = [(-1, -1), (-1, 0), (-1, 1), (0, 1), (1, 1), (1, 0), (1, -1), (0, -1)]


def _forks(sk):
    """Real forks: three or more separate arms leave the pixel (crossing number >= 3).
    A staircase corner of a straight band has 3 neighbours but only 2 arms."""
    p = np.pad(sk, 1)
    h, w = sk.shape
    ring = [p[1 + dr:1 + dr + h, 1 + dc:1 + dc + w] for dr, dc in RING]
    cn = np.zeros(sk.shape, int)
    for k in range(8):
        cn += ring[k] & ~ring[k - 1]  # a 0 -> 1 step going round the pixel
    return sk & (cn >= 3)


def _junctions(sk):
    j = _forks(sk)
    # the node is the fork pixel plus its skeleton neighbours, so arms that touch each other
    # next to the fork still separate into branches
    return ndimage.binary_dilation(j, N8) & sk


def _prune(sk, spur_cells):
    """Remove spurs: from every free end walk along the skeleton; if a fork is reached within
    spur_cells pixels, delete the walked pixels (not the fork). Repeat until nothing changes."""
    sk = sk.copy()
    h, w = sk.shape
    while True:
        forks = _forks(sk)
        if not forks.any():
            return sk
        deg = _degree(sk)
        ends = np.argwhere(sk & (deg == 1))
        drop = []
        for r0, c0 in ends:
            path, seen = [(int(r0), int(c0))], {(int(r0), int(c0))}
            r, c = path[0]
            reached = False
            while len(path) <= spur_cells:
                if forks[r, c]:
                    reached = True
                    path.pop()
                    break
                cand = [(r + dr, c + dc) for dr, dc in NEIGH
                        if 0 <= r + dr < h and 0 <= c + dc < w and sk[r + dr, c + dc]
                        and (r + dr, c + dc) not in seen]
                if not cand:
                    break
                cand.sort(key=lambda q: abs(q[0] - r) + abs(q[1] - c))
                r, c = cand[0]
                seen.add((r, c))
                path.append((r, c))
            if reached:
                drop.extend(path)
        if not drop:
            return sk
        rr, cc = zip(*drop)
        sk[list(rr), list(cc)] = False
        sk = skeletonize(sk)


def _chain(pix: np.ndarray):
    """Order the pixels of one branch from one end: returns (order, distance in pixels along
    the branch). Geodesic over the 8-neighbour graph, so staircase corners do not matter."""
    n = len(pix)
    if n == 1:
        return np.array([0]), np.array([0.0])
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
    start = int(np.argmax(d0))
    d = dijkstra(g, indices=start)
    d[~np.isfinite(d)] = d[np.isfinite(d)].max() + 1.0  # disconnected scraps go to the end
    order = np.argsort(d, kind='stable')
    return order, d[order]


def _bearing(vx, vy):
    return float(np.degrees(np.arctan2(vx, vy)) % 360.0)


def _nan(fn, v, *args):
    v = v[np.isfinite(v)]
    return float(fn(v, *args)) if len(v) else float('nan')


def _profile(vals, bins, nb):
    """Per-bin median of vals, NaN where fewer than MIN_BIN_CELLS finite values."""
    out = np.full(nb, np.nan)
    ok = np.isfinite(vals)
    b, v = bins[ok], vals[ok]
    if len(b) == 0:
        return out
    order = np.argsort(b, kind='stable')
    b, v = b[order], v[order]
    starts = np.flatnonzero(np.r_[True, np.diff(b) > 0])
    stops = np.r_[starts[1:], len(b)]
    for s, e in zip(starts, stops):
        if e - s >= MIN_BIN_CELLS:
            out[b[s]] = np.median(v[s:e])
    return out


def _rises(steep, least=RISE_MIN_BINS):
    """[(first bin, end bin)] of the climbs at least `least` bins long (a bin without a number ends one)."""
    edges = np.flatnonzero(np.diff(np.r_[False, steep < RISE_BELOW, False]))
    return [(int(a), int(b)) for a, b in zip(edges[::2], edges[1::2]) if b - a >= least]


def _cuts(steep, tilt, cfg, length_m):
    """Bin indices where a new segment starts: both ends of every climb, and the greedy rule's cuts inside
    each stretch between them."""
    nb, bin_m = len(steep), cfg['bin_m']
    bounds = [0, *(b for rise in _rises(steep) for b in rise), nb]
    cuts = []
    for k, (a, b) in enumerate(zip(bounds[:-1], bounds[1:])):
        if a == b:
            continue
        if a:
            cuts.append(a)
        if k % 2 == 0:  # between climbs
            length = (length_m if b == nb else b * bin_m) - a * bin_m
            inner = _band_cuts(steep[a:b], tilt[a:b], cfg, length)
            cuts += [a + c for c in inner]
    while cuts and length_m - cuts[-1] * bin_m < bin_m:  # a climb's end at the line's end: the tail is the climb's
        cuts.pop()
    return cuts


def _band_cuts(steep, tilt, cfg, length_m):
    """Greedy cut rule over the bin profile. Returns bin indices where a new segment starts."""
    bin_m, delta = cfg['bin_m'], cfg['cut_delta']
    persist, min_len = int(cfg['cut_persist_bins']), cfg['min_segment_m']
    nb = len(steep)
    cuts, start = [], 0
    b = 0
    while b < nb:
        if (b - start) * bin_m >= min_len and b + persist <= nb:
            with warnings.catch_warnings():
                warnings.simplefilter('ignore', RuntimeWarning)
                ms, mt = np.nanmean(steep[start:b]), np.nanmean(tilt[start:b])
            far = np.zeros(persist, bool)
            for k in range(persist):
                ds = abs(steep[b + k] - ms) > delta if np.isfinite(steep[b + k] + ms) else False
                dt = abs(tilt[b + k] - mt) > delta if np.isfinite(tilt[b + k] + mt) else False
                far[k] = ds or dt
            if far.all():
                cuts.append(b)
                start = b
        b += 1
    while cuts and length_m - cuts[-1] * bin_m < min_len:
        cuts.pop()
    return cuts


def _flatten(s, sh, rr, cc, value):
    """Cells that fit a climb the passes do not make take `value`, never under 0 (the routing counts any
    negative value as a climb), so that the paint, the profiles and the segment say the same."""
    for grid in (s.along, sh.steep):
        with np.errstate(invalid='ignore'):
            no = grid[rr, cc] < RISE_BELOW
        grid[rr[no], cc[no]] = max(value, 0.0)


def cut_segments(a, c, s, sh, cfg, official=None, unsure=None, strip=None):
    """(segments, label grid). Where the surface fits a climb that the passes do not make, s.along and
    sh.steep are corrected in place. With cfg['junctions']: official (load_runs output) votes on the
    junctions, the forks that may be junctions are added to the list `unsure`, and the edge of the skied ground
    moves a little (bands.move_outside): in place too, and not over `strip`, the cells cut out along lifts."""
    mask = np.asarray(sh.mask, bool)
    labels = np.full(mask.shape, -1, np.int32)
    if not mask.any():
        return [], labels
    q = read_passes(a, c)
    if cfg['junctions']:
        segs, labels = _along_arms(a, c, s, sh, cfg, official, unsure, strip, q)
    else:
        segs, labels = _along_skeleton(a, s, sh, cfg, q)
    counted = covering_passes(a, c, labels, s, segs, [sg.line for sg in segs], cfg, q)
    for sg, got in zip(segs, counted):
        _measure(sg, got, s, sh)
    return segs, labels


def _along_skeleton(a, s, sh, cfg, q):
    mask = np.asarray(sh.mask, bool)
    labels = np.full(mask.shape, -1, np.int32)
    comp, _ = ndimage.label(mask, N8)
    counters = {'branch': 0, 'junction': 0}
    segs = []
    for k, box in enumerate(ndimage.find_objects(comp), start=1):
        r0, c0 = max(box[0].start - 1, 0), max(box[1].start - 1, 0)
        r1, c1 = min(box[0].stop + 1, mask.shape[0]), min(box[1].stop + 1, mask.shape[1])
        sl = (slice(r0, r1), slice(c0, c1))
        m = comp[sl] == k
        sc = replace(s, x0=s.x0 + c0 * s.cell, y0=s.y0 + r0 * s.cell, shape=m.shape,
                     along=s.along[sl], cross=s.cross[sl], hx=s.hx[sl], hy=s.hy[sl], passes=s.passes[sl])
        shc = SimpleNamespace(z=sh.z[sl], steep=sh.steep[sl], tilt=sh.tilt[sl], thin=sh.thin[sl],
                              dem_fill=sh.dem_fill[sl])
        lab_c = np.full(m.shape, -1, np.int32)
        for sg, (rr, cc) in _component(a.key, m, sc, shc, cfg, counters, len(segs), q):
            lab_c[rr, cc] = len(segs)
            sg.cells = (rr + r0) * mask.shape[1] + cc + c0  # flat indices into the full grid
            segs.append(sg)
        sub = labels[sl]
        sub[m] = lab_c[m]
    return segs, labels


def _off_share(tree, way, xy, dx, dy, cfg):
    """Share of the weight around every cell that comes from passes heading over MIXED_TURN off (dx, dy) there.
    The weights are those of the fit, so this is the share of the cell's heading that they made."""
    out = np.zeros(len(xy))
    for i in range(0, len(xy), CHUNK):
        sub = xy[i:i + CHUNK]
        m = cKDTree(sub).sparse_distance_matrix(tree, cfg['fit_radius_m'], output_type='ndarray')
        row, col = m['i'], m['j']
        w = np.exp(-m['v'] ** 2 / (2 * cfg['fit_sigma_m'] ** 2))
        away = way[col, 0] * dx[i + row] + way[col, 1] * dy[i + row] < MIXED_TURN
        total = np.bincount(row, w, len(sub))
        out[i:i + CHUNK] = np.bincount(row, w * away, len(sub)) / np.maximum(total, 1e-12)
    return out


def _face_arms(s, sh, cfg, arms, sm):
    """Steepness and tilt of every arm's cells down and across the arm's own direction. A cell's mean heading
    serves where the passes there go the arm's way. Where over MIXED_SHARE of them go another way (back, or
    across) it cancels or leans, and the plane is taken down the arm's line instead. In place: s.along, s.cross
    and, on an arm that changed, the smoothed sh.steep and sh.tilt. sm: the passes (junctions.Samples)."""
    if not len(sm.xy):
        return
    nx = s.along.shape[1]
    pad = int(np.ceil(4 * cfg['smooth_sigma']))
    tree = cKDTree(sm.xy)
    way_of = np.stack([np.cos(sm.h), np.sin(sm.h)], axis=1).astype(np.float32)
    for arm in arms:
        if arm.kind == 'hub' or not len(arm.cells):
            continue
        rr, cc = np.divmod(arm.cells, nx)
        k = np.clip(np.rint(arm.at / STEP).astype(int), 0, len(arm.path) - 1)
        way = headings(arm.path, HALF)[k]
        dx, dy = np.cos(way), np.sin(way)
        along, cross, hx, hy = (np.asarray(g[rr, cc], float) for g in (s.along, s.cross, s.hx, s.hy))
        hit, rising = np.zeros(len(rr), bool), np.zeros(len(rr), bool)
        gx, gy = np.full(len(rr), np.nan), np.full(len(rr), np.nan)
        if s.split is not None:  # planes the fit left out: the passes there disagree
            cells, sx, sy, up = s.split
            i = np.minimum(np.searchsorted(cells, arm.cells), len(cells) - 1)
            hit = cells[i] == arm.cells
            gx[hit], gy[hit], rising[hit] = sx[i[hit]], sy[i[hit]], up[i[hit]]
        mixed = ~hit & (_off_share(tree, way_of, _xy(s, rr, cc), dx, dy, cfg) > MIXED_SHARE)
        redo = mixed | hit
        if not (redo.any() or arm.kind == 'link'):
            continue
        was = np.stack([along, cross])
        gx[mixed] = -along[mixed] * hx[mixed] - cross[mixed] * hy[mixed]  # the fitted plane's gradient
        gy[mixed] = -along[mixed] * hy[mixed] + cross[mixed] * hx[mixed]
        along[redo] = -(gx * dx + gy * dy)[redo]
        cross[redo] = (gy * dx - gx * dy)[redo]
        if arm.kind == 'link':
            along = np.abs(along)  # either way is down it: before the test of a climb
        with np.errstate(invalid='ignore'):  # the same test of a climb as the fit's, the arm's way
            bad = redo & ((along < cfg['uphill_max']) | (hit & (along < RISE_BELOW) & ~rising))
        along[bad] = cross[bad] = np.nan
        if np.allclose(np.stack([along, cross]), was, rtol=0, atol=0.001, equal_nan=True):
            continue  # nothing turned: the smoothed values stand
        s.along[rr, cc], s.cross[rr, cc] = along, cross

        r0, c0 = max(rr.min() - pad, 0), max(cc.min() - pad, 0)
        r, col = rr - r0, cc - c0
        window = (rr.max() - r0 + pad + 1, cc.max() - c0 + pad + 1)
        had = np.isfinite(sh.steep[rr, cc]) & ~sh.dem_fill[rr, cc]
        for values, out in ((along, sh.steep), (cross, sh.tilt)):
            v = np.full(window, np.nan, np.float32)
            v[r, col] = values
            smooth, weight = _nsmooth(v, np.isfinite(v).astype(np.float32), cfg['smooth_sigma'])
            have = weight[r, col] >= MIN_WEIGHT
            out[rr, cc] = np.where(have, smooth[r, col], np.where(sh.dem_fill[rr, cc], out[rr, cc], np.nan))
        new = have & ~had  # faded only for want of a value: now it has one from the phones
        sh.dem_fill[rr[new], cc[new]] = False
        sh.thin[rr[new], cc[new]] = s.passes[rr[new], cc[new]] < cfg['thin_passes']


def _along_arms(a, c, s, sh, cfg, official, unsure, strip, q):
    """Segments of the arms: each cut across at its junctions, then by steepness; a hub is one segment."""
    got = find_arms(a, c, s, sh, cfg, official)
    move_outside(got, s, sh, strip, cfg)
    _face_arms(s, sh, cfg, got.arms, got.samples)
    key, nx = a.key, got.owner.shape[1]
    hubs = [k for k, g in enumerate(got.arms) if g.kind == 'hub']
    names = _junction_names(key, got.junctions, cfg['junction_merge_m'], len(hubs))
    hub_name = {k: f'{key}-j{n}' for n, k in enumerate(hubs)}
    hub_at = {k: cKDTree(_xy(s, *np.divmod(got.arms[k].cells, nx))) for k in hubs}

    comp = ndimage.label(np.asarray(sh.mask, bool), N8)[0].ravel()
    piece = [comp[g.cells[0]] if len(g.cells) else 0 for g in got.arms]  # a lift split: no name across it

    def end_name(k, arm, e):
        p = arm.path[-e]
        for h, tree in hub_at.items():
            if piece[h] == piece[k] and np.isfinite(tree.query(p, distance_upper_bound=HUB_END_M)[0]):
                return hub_name[h]
        own = [(np.hypot(j.x - p[0], j.y - p[1]), name) for j, name in zip(got.junctions, names)
               if j.side == k and j.split == (e == 0)]
        return min(own)[1] if own else f'{key}-e{k}-{e}'

    labels = np.full(got.owner.shape, -1, np.int32)
    pieces = []  # (arm index, from, to, ends)
    for k, arm in enumerate(got.arms):
        rr, cc = np.divmod(arm.cells, nx)
        if not len(rr):
            continue
        if arm.kind == 'hub':
            size = max(float(np.ptp(rr)), float(np.ptp(cc))) * s.cell + s.cell
            labels[rr, cc] = len(pieces)
            pieces.append((k, 0.0, size, (hub_name[k], hub_name[k])))
            continue
        length = (len(arm.path) - 1) * STEP
        bounds, ends = [0.0], [end_name(k, arm, 0)]
        for at in arm.cuts:
            near = min((abs(j.at - at), n) for j, n in zip(got.junctions, names) if j.trunk == k)
            bounds.append(at)
            ends.append(near[1])
        bounds.append(max(length, STEP))
        ends.append(end_name(k, arm, 1))
        within = np.searchsorted(np.array(arm.cuts), arm.at, side='right')
        cuts_named = 0
        for n in range(len(bounds) - 1):
            sel = within == n
            if not sel.any():
                continue
            lo, hi = float(arm.at[sel].min()), float(arm.at[sel].max())
            hi = max(hi, lo + 2 * STEP)
            r, col, at = rr[sel], cc[sel], arm.at[sel]
            inner = []
            if arm.kind == 'run':
                line = _line_of(arm.path, lo, hi)
                bins, inner = _stretch_cuts(q, s, sh, r, col, at - lo, hi - lo, hi - lo, line, cfg)
                which = np.searchsorted(np.array(inner, int), bins, side='right')
            else:
                which = np.zeros(len(r), int)
            stops = [lo] + [lo + b * cfg['bin_m'] for b in inner] + [hi]
            names_here = [ends[n]] + [f'{key}-c{k}-{cuts_named + i}' for i in range(len(inner))] + [ends[n + 1]]
            cuts_named += len(inner)
            for i in range(len(stops) - 1):
                mine = which == i
                if not mine.any():
                    continue
                labels[r[mine], col[mine]] = len(pieces)
                pieces.append((k, stops[i], stops[i + 1], (names_here[i], names_here[i + 1])))
    _name_junctions(pieces, got.junctions, names)
    _tidy(labels, [p[0] for p in pieces], cfg['min_piece_cells'],
          {n for n, p in enumerate(pieces) if got.arms[p[0]].kind == 'hub'})
    _split_apart(labels, pieces, s, got.arms, cfg['min_segment_m'])
    _straighten(labels)
    _no_blobs(labels)
    smooth_borders(labels, s.cell)
    _no_blobs(labels)
    _no_pockets(labels, pieces, {n for n, p in enumerate(pieces) if got.arms[p[0]].kind == 'hub'}, sh.steep,
                cfg['min_segment_m'] / s.cell)

    segs, number = [], {}
    rr, cc = np.nonzero(labels >= 0)
    order = np.argsort(labels[rr, cc], kind='stable')
    rr, cc = rr[order], cc[order]
    starts = np.searchsorted(labels[rr, cc], np.arange(len(pieces) + 1))
    for n, (k, lo, hi, ends) in enumerate(pieces):
        r, col = rr[starts[n]:starts[n + 1]], cc[starts[n]:starts[n + 1]]
        if not len(r):
            continue
        arm = got.arms[k]
        if arm.kind == 'hub':
            line, end_xy, heading = arm.path, (tuple(arm.path[0]), tuple(arm.path[0])), 0.0
        else:
            line = _line_of(arm.path, lo, hi)(0.0, hi - lo)
            end_xy = (tuple(line[0]), tuple(line[-1]))
            heading = heading_at_middle(line)
        number[n] = len(segs)
        length = hi - lo
        if arm.kind != 'hub':  # an end of the arm: the hook cut off its line is skied ground all the same
            length += arm.trim[0] * (lo <= STEP) + arm.trim[1] * (hi >= (len(arm.path) - 2) * STEP)
        sg = _make(s, sh, key, len(segs), k, r, col, length, ends, end_xy, cfg, heading)
        sg.cells, sg.kind, sg.line = r * nx + col, arm.kind, line
        if arm.kind != 'run':  # no single direction: nothing leans left or right
            sg.tilt = sg.fall = None
            sg.avg, sg.steepest = abs(sg.avg), float('nan') if arm.kind == 'hub' else abs(sg.steepest)
        segs.append(sg)
    lut = np.full(len(pieces) + 1, -1, np.int32)
    lut[list(number)] = list(number.values())
    labels = lut[labels]  # -1 stays -1: the last entry

    if unsure is not None:
        for j in got.unsure:
            of_side = [n for n, p in enumerate(pieces) if p[0] == j.side and n in number]
            of_trunk = [n for n, p in enumerate(pieces) if p[0] == j.trunk and n in number]
            if of_side and of_trunk:
                trunk = min(of_trunk, key=lambda n: max(pieces[n][1] - j.at, j.at - pieces[n][2], 0.0))
                side = (min(of_side, key=lambda n: pieces[n][1]) if j.split
                        else max(of_side, key=lambda n: pieces[n][2]))
                lon, lat = to_lonlat(a, j.x, j.y)
                unsure.append({'c': [round(float(lon), 6), round(float(lat), 6)], 'angle': int(round(j.angle)),
                               'passes': int(j.passes), 'segs': [segs[number[n]].id for n in (trunk, side)]})
    return segs, labels


def _junction_names(key, junctions, merge_m, first):
    """A name for every junction; those within merge_m of each other that share an arm share one."""
    names, seen = [], []  # seen: (junction, name)
    for j in junctions:
        name = next((n for o, n in seen if np.hypot(j.x - o.x, j.y - o.y) <= merge_m
                     and {j.trunk, j.side} & {o.trunk, o.side}), None)
        if name is None:
            name = f'{key}-j{first + len({n for _, n in seen})}'
        seen.append((j, name))
        names.append(name)
    return names


def _name_junctions(pieces, junctions, names):
    """Puts every junction's name on both segments that meet there: the trunk's piece at it and the side
    arm's end piece. One that has it at neither end takes it as a further name. pieces: (arm, from, to,
    ends), in place."""
    of = {}
    for n, p in enumerate(pieces):
        of.setdefault(p[0], []).append(n)
    for j, name in zip(junctions, names):
        sides = of.get(j.side, [])
        meet = sides[:1] if j.split else sides[-1:]
        if of.get(j.trunk):
            meet = meet + [min(of[j.trunk], key=lambda n: max(pieces[n][1] - j.at, j.at - pieces[n][2], 0.0))]
        for n in meet:
            arm, lo, hi, ends = pieces[n]
            if name not in ends:
                pieces[n] = (arm, lo, hi, ends + (name,))


def _tidy(labels, arm_of, min_cells, hubs):
    """Small cut-off parts of a segment, and segments too small to see (not the hubs, numbered in `hubs`),
    join the neighbour they touch most, one of their own arm first. In place."""
    loose = []  # (window, cells in it, segment) of the parts to give away
    for n, box in enumerate(ndimage.find_objects(labels + 1)):
        if box is None:
            continue
        sl = tuple(slice(max(b.start - 1, 0), b.stop + 1) for b in box)
        lab, m = ndimage.label(labels[sl] == n, N8)
        size = np.bincount(lab.ravel(), minlength=2)[1:]
        for p in range(m):
            limit = (0 if n in hubs else min_cells) if p == int(size.argmax()) else CRUMB_CELLS
            if size[p] < limit:
                loose.append((sl, lab == p + 1, n))
    for sl, part, _ in loose:
        labels[sl][part] = -1  # free: parts only join what stays, or what has joined it
    while loose:
        left = []
        for sl, part, n in loose:
            win = labels[sl]
            touch = win[ndimage.binary_dilation(part, N8) & ~part]
            touch = touch[touch >= 0]
            if not len(touch):
                left.append((sl, part, n))
                continue
            count = np.bincount(touch)
            own = [k for k in np.flatnonzero(count) if arm_of[k] == arm_of[n]]
            win[part] = max(own, key=lambda k: count[k]) if own else int(count.argmax())
        if len(left) == len(loose):
            break
        loose = left
    for sl, part, n in loose:  # nothing beside them
        labels[sl][part] = n


def _no_pockets(labels, pieces, hubs, steep, min_cells):
    """A short side arm under POCKET_CELLS, in one segment, joins the neighbour it touches most. One cut out of its
    own arm by steepness stays, and so do a climb, ground that reaches over min_cells (however long its arm is),
    a slope with nothing beside it, and the hubs (large enough by junctions.py). In place."""
    arm_of = np.array([p[0] for p in pieces])
    stay = set(range(len(pieces)))
    for n, box in enumerate(ndimage.find_objects(labels + 1)):
        if box is None or n in hubs or math.hypot(*(b.stop - b.start for b in box)) >= min_cells:
            continue
        sl = tuple(slice(max(b.start - 1, 0), b.stop + 1) for b in box)
        me = labels[sl] == n
        if me.sum() >= POCKET_CELLS or _nan(np.mean, steep[sl][me]) < RISE_BELOW:
            continue
        beside = labels[sl][ndimage.binary_dilation(me, N8) & ~me]
        if not (arm_of[beside[beside >= 0]] == arm_of[n]).any():
            stay.remove(n)
    _tidy(labels, arm_of, POCKET_CELLS, stay)


def _grow(boxes, n, rr, cc):
    """Widens segment n's box (find_objects) to hold the cells it has just been given."""
    boxes[n] = tuple(slice(min(b.start, int(v.min())), max(b.stop, int(v.max()) + 1)) for b, v in zip(boxes[n], (rr, cc)))


def _split_apart(labels, pieces, s, arms, min_len):
    """A part cut off from its segment (too big to have been given away, or touching nothing of it) becomes a
    segment of its own, or, when shorter than min_len along its arm, joins the neighbour it shares the longest
    border with. A small part that only touches at a corner is left to _no_blobs. In place."""
    trees = {}

    def extent(rr, cc, k):
        """(from, to) of the cells along arm k."""
        if arms[k].kind == 'hub':
            return 0.0, max(float(np.ptp(rr)), float(np.ptp(cc))) * s.cell + s.cell
        if k not in trees:
            trees[k] = cKDTree(arms[k].path)
        at = trees[k].query(_xy(s, rr, cc))[1] * STEP
        lo = float(at.min())
        return lo, max(float(at.max()), lo + 2 * STEP)

    boxes = ndimage.find_objects(labels + 1)
    for n in range(len(boxes)):
        if boxes[n] is None:
            continue
        sl = tuple(slice(max(b.start - 1, 0), b.stop + 1) for b in boxes[n])
        r0, c0 = sl[0].start, sl[1].start
        win = labels[sl]
        lab, m = ndimage.label(win == n, N4)
        if m < 2:
            continue
        size = np.bincount(lab.ravel())[1:]
        big = lab == size.argmax() + 1
        near_big = ndimage.binary_dilation(big, N8)
        k, _, _, ends = pieces[n]
        cut = False
        for i in range(m):
            part = lab == i + 1
            if i == size.argmax() or (size[i] < CRUMB_CELLS and (part & near_big).any()):
                continue
            rr, cc = np.nonzero(part)
            lo, hi = extent(rr + r0, cc + c0, k)
            beside = ndimage.binary_dilation(part, N4) & (win >= 0) & (win != n)
            if hi - lo < min_len and beside.any():
                to = max(np.unique(win[beside]), key=lambda j: _edges(part, win == j))
                win[part] = to
                _grow(boxes, to, rr + r0, cc + c0)
            else:
                win[part] = len(pieces)
                boxes += [None] * (len(pieces) - len(boxes))  # a box for every label, so that it can be given parts
                boxes.append((slice(r0 + int(rr.min()), r0 + int(rr.max()) + 1),
                              slice(c0 + int(cc.min()), c0 + int(cc.max()) + 1)))
                pieces.append((k, lo, hi, ends))
            cut = True
        if cut:
            rr, cc = np.nonzero(win == n)
            pieces[n] = (k, *extent(rr + r0, cc + c0, k), ends)


def _straighten(labels):
    """One majority pass over the cells within 2 cells of a border between segments: a cell goes to the
    segment holding 5 of its 3 x 3. A segment that would end up in more pieces, or gone, keeps its cells."""
    p = np.pad(labels, 1, constant_values=-1)
    border = np.zeros(labels.shape, bool)
    for nb in (p[:-2, 1:-1], p[2:, 1:-1], p[1:-1, :-2], p[1:-1, 2:]):
        border |= (nb != labels) & (nb >= 0) & (labels >= 0)
    r, c = np.nonzero(ndimage.binary_dilation(border, N8, iterations=2) & (labels >= 0))
    if not len(r):
        return
    around = np.stack([p[r + 1 + i, c + 1 + j] for i in (-1, 0, 1) for j in (-1, 0, 1)])
    count = np.stack([((around == x) & (x >= 0)).sum(axis=0) for x in around])
    best = count.argmax(axis=0)
    new = np.where(count[best, np.arange(len(r))] >= 5, around[best, np.arange(len(r))], labels[r, c])
    old = labels[r, c]
    diff = new != old
    r, c, old, new = r[diff], c[diff], old[diff], new[diff]
    before = labels.copy()
    labels[r, c] = new
    boxes, was = ndimage.find_objects(before + 1), {}
    while len(r):
        worse = []
        for n in np.unique(np.r_[old, new]):
            sl = tuple(slice(max(b.start - 1, 0), b.stop + 1) for b in boxes[n])
            if n not in was:
                was[n] = _pieces(before[sl] == n)
            got = _pieces(labels[sl] == n)
            if got > was[n] or not got:
                worse.append(n)
        if not worse:
            return
        back = np.isin(old, worse) | np.isin(new, worse)
        labels[r[back], c[back]] = old[back]
        r, c, old, new = r[~back], c[~back], old[~back], new[~back]


def _edges(part, other):
    """4-neighbour pairs with one cell in part and the other in other."""
    return int(sum((np.roll(part, k, ax) & other).sum() for ax in (0, 1) for k in (1, -1)))


def _pieces(m):
    return ndimage.label(m, N4)[1]


def _lobes(m):
    """The parts of a segment that join it at a corner only, then those over a neck of at most 2 cells,
    first with a cross and then with a square to find the necks."""
    lab, k = ndimage.label(m, N4)
    if k > 1:
        big = np.bincount(lab.ravel())[1:].argmax() + 1
        yield from (lab == i for i in range(1, k + 1) if i != big)
    for st in (N4, N8):
        core, k = ndimage.label(ndimage.binary_erosion(m, st), N4)
        if k < 2:
            continue
        near = core[tuple(ndimage.distance_transform_edt(core == 0, return_distances=False, return_indices=True))]
        near = np.where(m, near, 0)
        big = np.bincount(near.ravel())[1:].argmax() + 1
        for i in range(1, k + 1):
            if i != big:
                lab, j = ndimage.label(near == i, N4)
                yield from (lab == v for v in range(1, j + 1))


def _slivers(m):
    """The thin parts of a segment, such as a spike along the edge of a flat area."""
    lab, k = ndimage.label(m & ~ndimage.binary_opening(np.pad(m, 2), THIN)[2:-2, 2:-2], N4)
    size = np.bincount(lab.ravel())
    yield from (lab == i for i in range(1, k + 1) if SLIVER_CELLS[0] <= size[i] < SLIVER_CELLS[1])


def _tongues(disk, m):
    """The strips a segment sends out between the ones beside it, too thin to hold the disk. They come from
    junctions.py: an arm crosses to the slope beside it wherever a single skier came close to that one."""
    pad = len(disk) // 2 + 1
    body = ndimage.binary_opening(np.pad(m, pad), disk)[pad:-pad, pad:-pad]
    if not body.any():
        return  # a slope that is narrow all along
    lab, k = ndimage.label(m & ~body, N4)
    size = np.bincount(lab.ravel())
    yield from (lab == i for i in range(1, k + 1) if size[i] >= SLIVER_CELLS[1])


def _no_blobs(labels):
    """Stray parts of a segment (see _lobes, _slivers and _tongues) that are small go to the neighbour they share
    the longest border with, if that is longer than what held them. A part whose only neighbour is its own
    segment is a narrow place in the skied ground and stays. One pass for each kind, in place."""
    for stray in (_lobes, _slivers):
        _give_away(labels, stray)
    for disk in TONGUES:
        _give_away(labels, partial(_tongues, disk), OPEN_SHARE)


def _give_away(labels, stray, open_share=np.inf):
    """_no_blobs for the parts of a segment that `stray` finds. One whose border with snow nobody skied is over
    open_share of that with other segments stays."""
    boxes = ndimage.find_objects(labels + 1)
    for n in range(len(boxes)):
        if boxes[n] is None:
            continue
        sl = tuple(slice(max(b.start - 2, 0), b.stop + 2) for b in boxes[n])
        win = np.pad(labels[sl], 1, constant_values=-1)
        total = int((win == n).sum())
        moved = False
        for part in stray(win == n):
            m = win == n
            part = part & m
            size = int(part.sum())
            if not size or size >= CRUMB_CELLS or size >= BLOB_SHARE * total:
                continue
            rest = m & ~part
            beside = ndimage.binary_dilation(part, N4) & ~m & (win >= 0)
            borders = {int(k): _edges(part, win == k) for k in np.unique(win[beside])}
            if not borders:
                continue
            best = max(borders, key=borders.get)
            if _edges(part, win < 0) > open_share * sum(borders.values()):
                continue
            if borders[best] <= _edges(part, rest) or _pieces(rest) > _pieces(m):
                continue
            win[part] = best
            rr, cc = np.nonzero(part)
            _grow(boxes, best, rr + sl[0].start - 1, cc + sl[1].start - 1)
            moved = True
        if moved:
            labels[sl] = win[1:-1, 1:-1]


def _xy(s, rr, cc):
    return np.stack([s.x0 + (cc + 0.5) * s.cell, s.y0 + (rr + 0.5) * s.cell], axis=1)


def _line_of(path, lo, hi):
    """f(a, b): the part of the path from lo + a to lo + b metres along it, (n, 2), at most to hi."""
    d = STEP * np.arange(len(path))

    def line(a, b):
        at = np.linspace(lo + a, min(lo + b, hi), max(2, int((b - a) / STEP) + 1))
        return np.stack([np.interp(at, d, path[:, 0]), np.interp(at, d, path[:, 1])], axis=1)
    return line


def heading_at_middle(line):
    """Compass bearing of a line's chord about its middle."""
    d = np.r_[0.0, np.cumsum(np.hypot(*np.diff(line, axis=0).T))]
    p, q = (np.array([np.interp(d[-1] / 2 + off, d, line[:, k]) for k in (0, 1)])
            for off in (-CHORD_HALF_M, CHORD_HALF_M))
    return _bearing(*(q - p))


def _stretch_cuts(q, s, sh, rr, cc, cpos, total, length_all, line_of, cfg):
    """(bin of every cell, bins where a new segment starts) of one stretch of ground, cut by steepness.
    cpos: metres along the stretch of each cell (rr, cc), total: the length of its line, line_of(lo, hi):
    that line between two of those distances."""
    nbins = int(total // cfg['bin_m']) + 1
    bins = np.minimum((cpos // cfg['bin_m']).astype(int), nbins - 1)
    # every climb the cells fit is put to the passes, by the rule that will count them for the segment
    for first_bin, end_bin in _rises(_profile(sh.steep[rr, cc], bins, nbins), 1):
        inside = (bins >= first_bin) & (bins < end_bin)
        line = line_of(first_bin * cfg['bin_m'], total if end_bin >= nbins else end_bin * cfg['bin_m'])
        rate = piece_grade(q, s, rr[inside], cc[inside], line, cfg)
        if not rate < RISE_BELOW:  # no climb, and no cuts at its ends
            around = (bins >= first_bin - 1) & (bins <= end_bin)  # its ragged edge too
            _flatten(s, sh, rr[around], cc[around], rate if np.isfinite(rate) else 0.0)
    cuts = _cuts(_profile(sh.steep[rr, cc], bins, nbins), _profile(sh.tilt[rr, cc], bins, nbins), cfg, length_all)
    return bins, cuts


def _measure(sg, got, s, sh):
    """The numbers of a segment that come from its counted passes. Without a measured height the cells'
    mean stands, and then there is no uphill card."""
    sg.passes, sg.descents = len(got.ids), got.ids
    secs = np.array(got.secs, float)
    sg.time_s = float(np.median(secs[np.isfinite(secs)])) if np.isfinite(secs).any() else None
    steep = np.array(got.steep, float)
    steep = steep[np.isfinite(steep)]
    if len(steep):
        sg.avg = float(np.median(steep))
    if len(steep) and sg.kind != 'hub':
        sg.steepest = float(np.fmax(sg.steepest, sg.avg))  # the steepest part is never under the average
    if len(steep) and sg.kind == 'run' and sg.avg <= RISE_BELOW:
        sg.up = float(sg.length_m * -sg.avg)
        return
    rr, cc = np.divmod(sg.cells, s.shape[1])
    painted = _nan(np.median, sh.steep[rr, cc])
    if sg.avg <= RISE_BELOW:  # only the cells say so
        _flatten(s, sh, rr, cc, 0.0)
        sg.avg, sg.steepest, _ = _grades(sh, rr, cc, s.along[rr, cc])
    elif painted < RISE_BELOW:
        _flatten(s, sh, rr, cc, sg.avg)


def _grades(sh, rr, cc, along):
    """(average, steepest, from the terrain model) of a segment's phone-fitted steepness values."""
    avg = _nan(np.mean, along)
    steepest = _nan(np.percentile, along, STEEPEST_PCT)
    if np.isfinite(avg):
        return avg, steepest, False
    dem = sh.steep[rr, cc][sh.dem_fill[rr, cc]]  # no phone-fitted cell: the terrain model's steepness
    avg = _nan(np.mean, dem)
    return avg, _nan(np.percentile, dem, STEEPEST_PCT), bool(np.isfinite(avg))


def _component(key, mask, s, sh, cfg, counters, nseg0, q):
    """Segments of one connected piece of the mask. Returns [(Segment, (rows, cols))]."""
    cell = float(s.cell)
    sk = skeletonize(mask)
    sk = _prune(sk, int(np.ceil(cfg['spur_m'] / cell)))
    jn = _junctions(sk)
    br = sk & ~jn
    if not br.any():
        return []
    blab, nbr = ndimage.label(br, N8)
    jlab, njn = ndimage.label(jn, N8)
    jbase, bbase = counters['junction'], counters['branch']
    counters['junction'] += njn
    counters['branch'] += nbr

    # pixels of each branch, grouped by one sort
    pr, pc = np.nonzero(br)
    pl = blab[pr, pc]
    o = np.argsort(pl, kind='stable')
    pr, pc, pl = pr[o], pc[o], pl[o]
    pstart = np.searchsorted(pl, np.arange(1, nbr + 2))
    pos = np.zeros(mask.shape)
    chain_of = []
    for b in range(1, nbr + 1):
        pix = np.stack([pr[pstart[b - 1]:pstart[b]], pc[pstart[b - 1]:pstart[b]]], axis=1)
        order, d = _chain(pix)
        pix = pix[order]
        d = d * cell
        pos[pix[:, 0], pix[:, 1]] = d
        chain_of.append((pix, d))

    # each mask cell belongs to the nearest branch pixel
    _, (iy, ix) = ndimage.distance_transform_edt(~br, return_indices=True)
    jj, ii = np.nonzero(mask)
    cb = blab[iy[jj, ii], ix[jj, ii]]
    cp = pos[iy[jj, ii], ix[jj, ii]]
    order = np.argsort(cb, kind='stable')
    cstart = np.searchsorted(cb[order], np.arange(1, nbr + 2))

    def at_xy(p):
        return (float(s.x0 + (p[1] + 0.5) * cell), float(s.y0 + (p[0] + 0.5) * cell))

    def junction_at(r, col):
        win = jlab[max(r - 1, 0):r + 2, max(col - 1, 0):col + 2]
        v = win[win > 0]
        return int(v[0]) if len(v) else 0

    out = []
    for b in range(1, nbr + 1):
        pix, d = chain_of[b - 1]
        mine = order[cstart[b - 1]:cstart[b]]
        if len(mine) == 0:
            continue
        bid = bbase + b - 1
        total = float(d[-1])
        length_all = total + cell
        cpos = cp[mine]
        r_, c_ = jj[mine], ii[mine]
        # orient: position 0 is the higher end
        first, last = cpos <= 0.1 * total, cpos >= 0.9 * total
        flip = False
        zf = _nan(np.mean, sh.z[r_, c_][first]) if first.any() else np.nan
        zl = _nan(np.mean, sh.z[r_, c_][last]) if last.any() else np.nan
        if np.isfinite(zf) and np.isfinite(zl) and zf != zl:
            flip = zl > zf
        else:
            hx, hy = s.hx[r_, c_], s.hy[r_, c_]
            if len(pix) > 1 and np.isfinite(hx).any():
                k = max(1, len(pix) // 10)
                v = pix[-k:].mean(axis=0) - pix[:k].mean(axis=0)  # (drow, dcol) = (dy, dx)
                flip = v[1] * np.nanmean(hx) + v[0] * np.nanmean(hy) < 0  # chain runs uphill
        ends_pix = [pix[0], pix[-1]]
        if flip:
            cpos = total - cpos
            d = total - d[::-1]
            pix = pix[::-1]
            ends_pix = ends_pix[::-1]
        ends_j = [junction_at(int(p[0]), int(p[1])) for p in ends_pix]
        end_names = [f'{key}-j{jbase + ends_j[k]}' if ends_j[k] else f'{key}-e{bid}-{k}'
                     for k in (0, 1)]

        bins, cuts = _stretch_cuts(q, s, sh, r_, c_, cpos, total, length_all,
                                   partial(_centre_line, s, pix, d), cfg)
        bounds = [0.0] + [k * cfg['bin_m'] for k in cuts] + [length_all]
        which = np.searchsorted(np.array(cuts, int), bins, side='right')
        for k in range(len(cuts) + 1):
            sel = mine[which == k]
            if len(sel) == 0:
                continue
            top = end_names[0] if k == 0 else f'{key}-c{bid}-{k}'
            bottom = end_names[1] if k == len(cuts) else f'{key}-c{bid}-{k + 1}'
            sg = _make(s, sh, key, nseg0 + len(out), bid, jj[sel], ii[sel],
                       bounds[k + 1] - bounds[k], (top, bottom), tuple(at_xy(p) for p in ends_pix), cfg)
            sg.line = _centre_line(s, pix, d, bounds[k], min(bounds[k + 1], total))
            out.append((sg, (jj[sel], ii[sel])))
    return out


def _centre_line(s, pix, d, lo, hi):
    """The branch path between lo and hi metres along it, (n, 2) metres in the direction most skiers
    travel there (top first where no direction is known)."""
    cell = float(s.cell)
    at = np.linspace(lo, hi, max(2, int((hi - lo) / cell) + 1))
    line = np.stack([np.interp(at, d, s.x0 + (pix[:, 1] + 0.5) * cell),
                     np.interp(at, d, s.y0 + (pix[:, 0] + 0.5) * cell)], axis=1)
    # take the pixel staircase out: a moving average that narrows to nothing at the ends
    i = np.arange(len(at))
    half = np.minimum(np.minimum(i, i[::-1]), LINE_SMOOTH)
    total = np.r_[np.zeros((1, 2)), np.cumsum(line, axis=0)]
    line = (total[i + half + 1] - total[i - half]) / (2 * half + 1)[:, None]
    rr = np.clip(((line[:, 1] - s.y0) // cell).astype(int), 0, s.shape[0] - 1)
    cc = np.clip(((line[:, 0] - s.x0) // cell).astype(int), 0, s.shape[1] - 1)
    step = np.gradient(line, axis=0)
    if np.nansum(step[:, 0] * s.hx[rr, cc] + step[:, 1] * s.hy[rr, cc]) < 0:
        line = line[::-1]
    return line


def _make(s, sh, key, n, branch, rr, cc, length_m, ends, end_xy, cfg, heading=None):
    """A segment of the cells (rows, cols). end_xy: metres of its two ends, top first. heading: degrees;
    None takes the mean skied direction of its cells."""
    cell = float(s.cell)
    length_m = max(float(length_m), cell)  # nothing is shorter than a cell; the width divides by it
    avg, steepest, from_dem = _grades(sh, rr, cc, s.along[rr, cc])
    rough = bool(sh.thin[rr, cc].mean() > 0.5 or from_dem)
    tilt = _nan(np.median, s.cross[rr, cc])
    if rough or not np.isfinite(tilt) or abs(tilt) < cfg['level_tilt']:
        tilt = None
    if heading is None:
        hx, hy = _nan(np.mean, s.hx[rr, cc]), _nan(np.mean, s.hy[rr, cc])
        if np.isfinite(hx) and np.isfinite(hy) and np.hypot(hx, hy) > 1e-9:
            heading = _bearing(hx, hy)
        else:  # no skied direction here: run top to bottom
            heading = _bearing(end_xy[1][0] - end_xy[0][0], end_xy[1][1] - end_xy[0][1])
    fall = None if tilt is None else (heading + (90.0 if tilt > 0 else -90.0)) % 360.0
    xs, ys = s.x0 + (cc + 0.5) * cell, s.y0 + (rr + 0.5) * cell
    near = np.argmin((xs - xs.mean()) ** 2 + (ys - ys.mean()) ** 2)
    centre = (float(xs[near]), float(ys[near]))
    return Segment(f'{key}-{n}', None, branch, length_m, float(len(rr) * cell * cell / length_m),
                   avg, steepest, tilt, rough, 0, heading, fall, ends, None, centre,
                   tuple((float(x), float(y)) for x, y in end_xy))
