"""Cut a streamlined surface into segments along the coverage skeleton, with junctions
and per-segment numbers. Pure geometry on the grid: nothing here reads official runs."""
from __future__ import annotations

import warnings
import zlib
from dataclasses import dataclass, field, replace
from types import SimpleNamespace

import numpy as np
from scipy import ndimage
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import dijkstra
from skimage.morphology import skeletonize

from tools.surface.colors import RISE_BELOW
from tools.surface.cuts import FULL_WEIGHT_PASSES, Profiles, best_cuts, vote_cuts
from tools.surface.passes import covering_passes, pass_profiles, piece_grade, read_passes

N8 = np.ones((3, 3), int)
NEIGH = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]
MIN_BIN_CELLS = 5
STEEPEST_PCT = 92
RISE_MIN_BINS = 3  # a climb this long is a segment of its own, however short
LINE_SMOOTH = 4  # pixels each side in the centre line's moving average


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
    ends: tuple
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


def _cuts(steep, tilt, weight, cfg, length_m, votes=None, seed=0):
    """Bin indices where a new segment starts: both ends of every climb, and the cuts inside each stretch
    between them, by the greedy rule or, with cfg['best_cuts'], the best cuts (the minimum length holds
    against those cuts only). votes: (steep, tilt) per pass, to vote on the cuts (cfg['vote'])."""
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
            voted = None if votes is None else vote_cuts(Profiles(votes[0][:, a:b], votes[1][:, a:b], length), cfg, seed)
            if voted is not None:
                inner = [c for c, _ in voted]
            elif cfg['best_cuts']:
                inner = best_cuts(steep[a:b], tilt[a:b], weight[a:b], cfg, length)
            else:
                inner = _band_cuts(steep[a:b], tilt[a:b], cfg, length)
            cuts += [a + c for c in inner]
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


def cut_segments(a, c, s, sh, cfg):
    """(segments, label grid). Where the surface fits a climb that the passes do not make, s.along and
    sh.steep are corrected in place."""
    mask = np.asarray(sh.mask, bool)
    labels = np.full(mask.shape, -1, np.int32)
    if not mask.any():
        return [], labels
    comp, _ = ndimage.label(mask, N8)
    counters = {'branch': 0, 'junction': 0}
    q = read_passes(a, c)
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
    counted = covering_passes(a, c, labels, s, segs, [sg.line for sg in segs], cfg, q)
    for sg, got in zip(segs, counted):
        _measure(sg, got, s, sh)
    return segs, labels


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
    xs = s.x0 + (ii + 0.5) * cell
    ys = s.y0 + (jj + 0.5) * cell
    order = np.argsort(cb, kind='stable')
    cstart = np.searchsorted(cb[order], np.arange(1, nbr + 2))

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
        ct = sh.tilt[r_, c_]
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

        nbins = int(total // cfg['bin_m']) + 1
        bins = np.minimum((cpos // cfg['bin_m']).astype(int), nbins - 1)
        npass = _profile(s.passes[r_, c_].astype(float), bins, nbins)
        weight = np.minimum(npass, FULL_WEIGHT_PASSES) / FULL_WEIGHT_PASSES  # NaN (too few cells) weighs 0
        # every climb the cells fit is put to the passes, by the rule that will count them for the segment
        for first_bin, end_bin in _rises(_profile(sh.steep[r_, c_], bins, nbins), 1):
            inside = (bins >= first_bin) & (bins < end_bin)
            line = _centre_line(s, pix, d, first_bin * cfg['bin_m'],
                                total if end_bin >= nbins else end_bin * cfg['bin_m'])
            rate = piece_grade(q, s, r_[inside], c_[inside], line, cfg)
            if not rate < RISE_BELOW:  # no climb, and no cuts at its ends
                around = (bins >= first_bin - 1) & (bins <= end_bin)  # its ragged edge too
                _flatten(s, sh, r_[around], c_[around], rate if np.isfinite(rate) else 0.0)
        votes = None
        if cfg['vote']:
            line = _centre_line(s, pix, d, 0.0, total)
            top = (s.x0 + (pix[0, 1] + 0.5) * s.cell, s.y0 + (pix[0, 0] + 0.5) * s.cell)
            backwards = np.hypot(*(line[-1] - top)) < np.hypot(*(line[0] - top))
            votes = pass_profiles(q, s, r_, c_, ct, line, nbins, length_all, cfg, backwards)
        cuts = _cuts(_profile(sh.steep[r_, c_], bins, nbins), _profile(ct, bins, nbins), weight, cfg, length_all,
                     votes, zlib.crc32(key.encode()))
        bounds = [0.0] + [k * cfg['bin_m'] for k in cuts] + [length_all]
        which = np.searchsorted(np.array(cuts, int), bins, side='right')
        for k in range(len(cuts) + 1):
            sel = mine[which == k]
            if len(sel) == 0:
                continue
            top = end_names[0] if k == 0 else f'{key}-c{bid}-{k}'
            bottom = end_names[1] if k == len(cuts) else f'{key}-c{bid}-{k + 1}'
            sg = _make(s, sh, key, nseg0 + len(out), bid, jj[sel], ii[sel], xs[sel], ys[sel],
                       bounds[k + 1] - bounds[k], (top, bottom), pix, ends_pix, cell, cfg)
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


def _make(s, sh, key, n, branch, rr, cc, xs, ys, length_m, ends, pix, ends_pix, cell, cfg):
    avg, steepest, from_dem = _grades(sh, rr, cc, s.along[rr, cc])
    rough = bool(sh.thin[rr, cc].mean() > 0.5 or from_dem)
    tilt = _nan(np.median, s.cross[rr, cc])
    if rough or not np.isfinite(tilt) or abs(tilt) < cfg['level_tilt']:
        tilt = None
    hx, hy = _nan(np.mean, s.hx[rr, cc]), _nan(np.mean, s.hy[rr, cc])
    if np.isfinite(hx) and np.isfinite(hy) and np.hypot(hx, hy) > 1e-9:
        heading = _bearing(hx, hy)
    else:  # no skied direction here: run top to bottom along the branch
        v = pix[-1] - pix[0]
        heading = _bearing(float(v[1]), float(v[0]))
    fall = None if tilt is None else (heading + (90.0 if tilt > 0 else -90.0)) % 360.0
    near = np.argmin((xs - xs.mean()) ** 2 + (ys - ys.mean()) ** 2)
    centre = (float(xs[near]), float(ys[near]))

    def at(p):
        return (float(s.x0 + (p[1] + 0.5) * cell), float(s.y0 + (p[0] + 0.5) * cell))

    return Segment(f'{key}-{n}', None, branch, float(length_m), float(len(rr) * cell * cell / length_m),
                   avg, steepest, tilt, rough, 0, heading, fall, ends, None, centre,
                   (at(ends_pix[0]), at(ends_pix[1])))
