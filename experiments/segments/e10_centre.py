"""E10: a principal curve through each segment's passes in place of the skeleton's centre line.

The curve starts as the segment's line and moves, by local straight-line fits, to the middle of the passes that head
along it; its ends follow the passes' ends. Each pass in turn is then left out, the crop is cut again as
tools/surface/check.py does, and both lines of the matched segments are compared, so the cuts move both alike.

    python experiments/segments/e10_centre.py WORK KEY... [--drops N]
"""
import argparse
import multiprocessing as mp

import numpy as np
from scipy.spatial import cKDTree

from lab import load  # also puts the repo on the path
from tools.surface import check
from tools.surface.passes import read_passes
from tools.tilemath import load_config

SIGMA_M = 20.0     # how far along the curve a sample still pulls on a node
STEP_M = 5.0
EXTEND_M = 40.0
ROUNDS = 3       # more makes the curve snake across wide ground
FAR_M = 10.0
MIN_PASSES = 3
TURN = np.cos(np.radians(45))


def length(line):
    return float(np.hypot(*np.diff(line, axis=0).T).sum())


def along(line, step=STEP_M, extend=0.0):
    """The line every `step` metres, run on straight by `extend` at both ends."""
    d = np.r_[0.0, np.cumsum(np.hypot(*np.diff(line, axis=0).T))]
    keep = np.r_[True, np.diff(d) > 1e-6]
    line, d = line[keep], d[keep]
    if extend:
        head = line[0] - line[min(len(line) - 1, 6)]
        tail = line[-1] - line[max(len(line) - 7, 0)]
        line = np.r_[[line[0] + extend * head / max(np.hypot(*head), 1e-9)], line,
                     [line[-1] + extend * tail / max(np.hypot(*tail), 1e-9)]]
        d = np.r_[0.0, d + extend, d[-1] + 2 * extend]
    at = np.linspace(0.0, d[-1], max(int(d[-1] / step) + 1, 2))
    return np.stack([np.interp(at, d, line[:, 0]), np.interp(at, d, line[:, 1])], axis=1)


def principal(line, xy, rounds=None):
    """The curve through the middle of the points xy, starting from line."""
    curve = along(line)
    for n in range(ROUNDS if rounds is None else rounds):
        # ends are reached for once: reaching again every round lets the curve wander off the segment
        wide = along(curve, 1.0, EXTEND_M if n == 0 else STEP_M)
        arc = np.r_[0.0, np.cumsum(np.hypot(*np.diff(wide, axis=0).T))]
        s = arc[cKDTree(wide).query(xy)[1]]
        lo, hi = np.percentile(s, [2, 98])
        if hi - lo < 2 * STEP_M:
            break
        nodes = np.linspace(lo, hi, max(int((hi - lo) / STEP_M) + 1, 3))
        d = s[None, :] - nodes[:, None]
        w = np.exp(-0.5 * (d / SIGMA_M) ** 2) + 1e-12
        s0, s1, s2 = w.sum(1), (w * d).sum(1), (w * d * d).sum(1)
        det = np.maximum(s0 * s2 - s1 ** 2, 1e-9)
        curve = (s2[:, None] * (w @ xy) - s1[:, None] * ((w * d) @ xy)) / det[:, None]
    return curve


def members(q, a, s, sg):
    """(xy, pass id) of the samples of the segment's passes that stand on its cells and head along it."""
    nx = s.shape[1]
    i = np.floor((q.xy[:, 0] - s.x0) / s.cell).astype(int)
    j = np.floor((q.xy[:, 1] - s.y0) / s.cell).astype(int)
    on = (i >= 0) & (i < nx) & (j >= 0) & (j < s.shape[0])
    on &= np.isin(np.where(on, j * nx + i, -1), sg.cells) & np.isin(q.pass_id, sg.descents)
    k = np.flatnonzero(on)
    line = along(sg.line)
    tangent = np.gradient(line, axis=0)
    tangent /= np.maximum(np.hypot(*tangent.T), 1e-9)[:, None]
    cos = (q.heading[k] * tangent[cKDTree(line).query(q.xy[k])[1]]).sum(1)
    k = k[(np.abs(cos) if sg.kind == 'link' else cos) >= TURN]
    return q.xy[k], q.pass_id[k]


def densest(xy, who):
    """The samples of the pass the others lie nearest to, among those that ski most of the segment."""
    ids, n = np.unique(who, return_counts=True)
    ids = ids[n >= 0.8 * np.percentile(n, 80)]

    def away(d):
        mine = who == d
        return np.mean(np.minimum(cKDTree(xy[mine]).query(xy[~mine])[0], 50.0)) if (~mine).any() else 0.0

    return xy[who == min(ids, key=away)]


def segments_of(a, cfg):
    """(surface, [(segment, xy, pass id)]) for the segments a curve can be fitted to."""
    c, s, segs, _ = check.chain(a, cfg)
    q = read_passes(a, c)
    out = []
    for sg in segs:
        if sg.kind == 'hub' or sg.line is None or len(sg.line) < 2 or len(sg.descents) < MIN_PASSES:
            continue
        xy, who = members(q, a, s, sg)
        if len(np.unique(who)) >= MIN_PASSES:
            out.append((sg, xy, who))
    return s, segs, out


def _drop(args):
    """[(skeleton length change, curve length change)] of the segments near one left-out pass."""
    pts, drop, cfg, _, ref_lat, *_ = args
    got = []
    for rest in (pts, check.Points(*(v[pts.d != drop] for v in (pts.d, pts.lon, pts.lat, pts.ele, pts.t)))):
        items = []
        for a in check.split_areas(rest, cfg):
            s, _, segs = segments_of(a, cfg)
            dicts = check._seg_dicts(a, s, [sg for sg, *_ in segs], ref_lat)
            for d, (sg, xy, who) in zip(dicts, segs):
                d.update(skeleton=length(sg.line), curve=length(principal(sg.line, xy)))
            items += dicts
        got.append(items)
    base, after = got
    gone = pts.d == drop
    tree = cKDTree(check._world(pts.lon[gone], pts.lat[gone], ref_lat))
    keys, seg = check._lookup(after)
    out = []
    for g in base:
        if not np.isfinite(tree.query(g['w'], distance_upper_bound=check.NEAR_M)[0]).any():
            continue
        m = check._best_match(g, keys, seg)
        if m is not None:
            out.append((abs(after[m]['skeleton'] - g['skeleton']), abs(after[m]['curve'] - g['curve'])))
    return out


def main():
    global SIGMA_M, ROUNDS
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('work')
    ap.add_argument('keys', nargs='+')
    ap.add_argument('--drops', type=int, default=check.MAX_PASSES)
    ap.add_argument('--sigma', type=float, default=SIGMA_M, help='metres of curve a sample pulls on')
    ap.add_argument('--rounds', type=int, default=ROUNDS)
    args = ap.parse_args()
    SIGMA_M, ROUNDS = args.sigma, args.rounds
    cfg = load_config()['surface']
    for key in args.keys:
        rows = {'skeleton': [], 'curve': []}   # per segment: (points, points over FAR_M, length)
        longer, strayed, changes = [], [], []
        for a, *_ in load(args.work, key):
            _, _, segs = segments_of(a, cfg)
            for sg, xy, who in segs:
                curve = principal(sg.line, xy)
                tree = cKDTree(along(densest(xy, who), 1.0) if len(xy) > 1 else xy)
                for name, line in (('skeleton', sg.line), ('curve', curve)):
                    p = along(line)
                    far = tree.query(p)[0] > FAR_M
                    rows[name].append((len(p), int(far.sum()), length(line)))
                    if name == 'curve':
                        strayed.append(far.any())
                longer.append(length(curve) - length(sg.line))
            with mp.get_context('fork').Pool(2) as pool:
                for got in pool.map(_drop, check._crop_tasks(a, cfg, None, args.drops, 0)):
                    changes += got
        longer, changes = np.array(longer), np.array(changes).reshape(-1, 2)
        for k, (name, v) in enumerate(rows.items()):
            v = np.array(v)
            diff = '-' if name == 'skeleton' else (f'median {np.median(longer):+.1f} m, |median| {np.median(np.abs(longer)):.1f} m, '
                                                   f'over 20 m on {int((np.abs(longer) > 20).sum())}')
            ch = changes[:, k]
            print(f'{key:12s} {name:9s} {len(v):3d} segments, length {v[:, 2].sum() / 1000:5.1f} km, against skeleton: {diff}; '
                  f'over {FAR_M:.0f} m from the densest track: {100 * v[:, 1].sum() / v[:, 0].sum():4.1f} % of points; '
                  f'one pass out ({len(ch)} cases): length moves median {np.median(ch):.1f} m, 90th {np.percentile(ch, 90):.0f} m, '
                  f'under 10 m in {100 * np.mean(ch < 10):.0f} %')
        print(f'{key:12s} curve strays somewhere, so the skeleton would be kept: {int(np.sum(strayed))} of {len(strayed)}', flush=True)


if __name__ == '__main__':
    main()
