"""E6: a true height per place plus an offset and a drift per pass, fitted together; E11: weigh recordings by noise.

Heights are bilinear between nodes NODE_M apart. A pass with no other pass near keeps its own heights: nothing
pulls its offset and drift from 0. Only phone heights go in. Each row cuts the resort's segments with its heights
and leaves passes out as tools/surface/check.py does. "outside" counts segments whose steepness lies outside what
their passes measured on their own, uncorrected heights.

    python experiments/segments/e6_heights.py WORK POINTS_CSV DESCENTS_JSON KEY... [--drops N]
    python experiments/segments/e6_heights.py --synthetic

E11 needs times, so it is left out where a resort's rows have none (Hochkar).
"""
import argparse
import json
from collections import Counter

import numpy as np
from scipy import sparse
from scipy.sparse.linalg import spsolve

from lab import load  # also puts the repo on the path
from tools.surface import check
from tools.surface.area import load_points
from tools.surface.correct import MIN_NEIGHBOURS, MIN_REF_POINTS, Correction, _neighbour_median, _pairs, correct_heights
from tools.surface.passes import covering_passes
from tools.tilemath import load_config

NODE_M = 15.0
SIGMA_M = 2.0          # a height's usual error; a larger residual counts for less
DRIFT_SD = 0.003       # m per m: how far a drift is believed before the data argues
OFFSET_PULL = 1e-3     # only fixes the common level
SMOOTH = 0.3           # on the second differences of the node heights: bridges thin nodes, keeps a slope a slope
ROUNDS = 4
WINDOWS_S = (5, 10, 15, 20)
BARO, GPS = 0.8, 1.2   # noise against the archive's median: below, above
WEIGHT = {'barometer': 3.0, 'GPS only': 1.0, 'unclear': 1.7}


def classify(points, file_of):
    """{file: (class, noise)}: the spread of a recording's height second differences, per window, as a share of
    the archive's median spread for that window, averaged over the windows."""
    got = {}
    bounds = np.flatnonzero(np.diff(points.d)) + 1
    for s, e in zip(np.r_[0, bounds], np.r_[bounds, len(points.d)]):
        t, z = points.t[s:e], points.ele[s:e]
        ok = np.isfinite(t) & np.isfinite(z)
        t, z = t[ok], z[ok]
        if len(t) < 10:
            continue
        t, first = np.unique(t, return_index=True)
        z = z[first]
        for h in WINDOWS_S:
            m = (t - h >= t[0]) & (t + h <= t[-1])
            d2 = np.interp(t[m] + h, t, z) - 2 * z[m] + np.interp(t[m] - h, t, z)
            got.setdefault(file_of[int(points.d[s])], {}).setdefault(h, []).extend(d2)
    spread = {f: {h: 1.4826 * np.median(np.abs(v - np.median(v))) for h, v in g.items() if len(v) > 20}
              for f, g in got.items()}
    mid = {h: np.median([x[h] for x in spread.values() if h in x]) for h in WINDOWS_S}
    out = {}
    for f, x in spread.items():
        score = float(np.mean([x[h] / mid[h] for h in x])) if x else float('nan')
        flat = not score > 0   # no times, too short, or one height throughout
        out[f] = ('unclear' if flat or BARO <= score <= GPS else 'barometer' if score < BARO else 'GPS only', score)
    return out


def fit(xy, along, z, pid, weight):
    """Per point, the correction to subtract: its pass's offset plus drift."""
    ok = np.isfinite(z)
    ids, k = np.unique(pid, return_inverse=True)
    npass = len(ids)
    start = np.full(npass, np.inf)
    np.minimum.at(start, k, along)
    s = along - start[k]
    s = s - (np.bincount(k, s) / np.bincount(k))[k]   # about the pass's middle, so offset and drift are apart

    q = (xy - xy.min(0)) / NODE_M
    i = np.floor(q).astype(int)
    f = q - i
    nx = i[:, 0].max() + 2
    corners = [(i[:, 1] + dj) * nx + i[:, 0] + di for dj in (0, 1) for di in (0, 1)]
    share = [(f[:, 1] if dj else 1 - f[:, 1]) * (f[:, 0] if di else 1 - f[:, 0]) for dj in (0, 1) for di in (0, 1)]
    used, node = np.unique(np.concatenate(corners), return_inverse=True)
    nn, n = len(used), len(z)

    rows = np.tile(np.arange(n), 6)
    cols = np.r_[node, nn + k, nn + npass + k]
    A = sparse.csr_matrix((np.r_[np.concatenate(share), np.ones(n), s], (rows, cols)), (n, nn + 2 * npass))
    at = {v: j for j, v in enumerate(used.tolist())}
    tri = []
    for step in (1, nx):
        for v, j in at.items():
            a, b = at.get(v - step), at.get(v + step)
            if a is not None and b is not None and (step == nx or (v % nx and v % nx != nx - 1)):
                tri.append((a, j, b))
    R = sparse.csr_matrix((np.tile([1.0, -2.0, 1.0], len(tri)), (np.repeat(np.arange(len(tri)), 3),
                          np.array(tri, int).reshape(-1))), (len(tri), nn + 2 * npass))
    count = np.bincount(k, ok, minlength=npass)
    prior = np.r_[np.full(nn, 1e-6), np.full(npass, OFFSET_PULL), (SIGMA_M / DRIFT_SD) ** 2 * np.ones(npass)]
    base = (SMOOTH * (R.T @ R) + sparse.diags(prior)).tocsc()
    w0 = np.where(ok, weight[k], 0.0)
    zz = np.where(ok, z - np.mean(z[ok]), 0.0)
    w = w0
    for _ in range(ROUNDS):
        x = spsolve((A.T @ sparse.diags(w) @ A + base).tocsc(), A.T @ (w * zz))
        w = w0 / np.maximum(np.abs(A @ x - zz) / SIGMA_M, 1.0)
    off, drift = x[nn:nn + npass], x[nn + npass:]
    off = off - np.median(off[count > 0])
    return off[k] + drift[k] * s


def heights(weights):
    """A stand-in for correct_heights with E6's fit. weights: {pass id: weight}, 1 where missing."""
    def correct(a, cfg, dem=None):
        raw = np.asarray(a.z, float)
        w = np.array([weights.get(int(d), 1.0) for d in np.unique(a.pass_id)])
        z = raw - fit(a.xy, a.along, raw, a.pass_id, w)
        # the same test for an unreliable pass as correct.py's
        pt, nb = _pairs(a.xy, a.pass_id, cfg['corr_radius_m'], np.isfinite(raw))
        resid = np.abs(z - _neighbour_median(z, pt, nb, len(z), MIN_NEIGHBOURS))
        reliable, offset = np.ones(len(z), bool), {}
        for d in np.unique(a.pass_id):
            m = a.pass_id == d
            r = resid[m]
            r = r[np.isfinite(r)]
            offset[int(d)] = float(np.nanmedian((raw - z)[m]))
            if len(r) >= MIN_REF_POINTS and np.median(r) > cfg['unreliable_m']:
                reliable[m] = False
        use = reliable & np.isfinite(resid)
        return Correction(z, reliable, offset, float(np.median(resid[use])) if use.any() else float('nan'))
    return correct


def outside_range(a, c, s, segs, cfg):
    """(segments outside, segments judged): steepness against what the passes measured on raw heights."""
    labels = np.full(s.shape, -1, np.int32)
    for n, sg in enumerate(segs):
        labels.ravel()[sg.cells] = n
    raw = Correction(np.asarray(a.z, float), c.reliable, {}, 0.0)
    got = covering_passes(a, raw, labels, s, segs, [sg.line for sg in segs], cfg)
    bad = judged = 0
    for sg, p in zip(segs, got):
        v = np.array(p.steep, float)
        v = v[np.isfinite(v)]
        if len(v) < 2 or not np.isfinite(sg.avg):
            continue
        judged += 1
        bad += not v.min() <= sg.avg <= v.max()
    return bad, judged


def run(areas, correct, cfg, drops):
    check.correct_heights = correct   # chain and the forked crop runs both look it up there
    deltas, bad, judged, nseg, avgs = [], 0, 0, 0, []
    for a, *_ in areas:
        c, s, segs, _ = check.chain(a, cfg)
        nseg += len(segs)
        x, y = outside_range(a, c, s, segs, cfg)
        bad, judged = bad + x, judged + y
        cases = check.area_cases(a, cfg, max_passes=drops, workers=2, fsegs=check._seg_dicts(a, s, segs, float(a.lat0)))
        deltas += [x['delta'] for x in cases]
    d = np.array(deltas)
    stable = f'{100 * np.mean(d < check.STABLE_DELTA):5.1f} %' if len(d) else '  n/a'
    return (f'stable {stable} of {len(d):3d} cases, vanished {int(np.isinf(d).sum()):2d}, '
            f'outside range {bad:3d} of {judged:3d}, segments {nseg}')


def synthetic():
    """A 30 % slope skied 6 times with known offsets and drifts: what is left of them."""
    rng = np.random.default_rng(0)
    along = np.tile(np.arange(0, 600, 14.0), 6)
    pid = np.repeat(np.arange(6), len(along) // 6)
    xy = np.stack([rng.normal(0, 8, len(along)), along], 1)
    off, drift = rng.normal(0, 8, 6), rng.normal(0, .01, 6)
    off -= np.median(off)
    true = off[pid] + drift[pid] * (along - along.max() / 2)
    z = 2000 - .3 * along + true + rng.normal(0, 1, len(along))
    left = true - fit(xy, along, z, pid, np.ones(6))
    print(f'synthetic: height error {np.std(true):.2f} m before, {np.std(left):.2f} m after')
    assert np.std(left) < 0.2 * np.std(true)


def main():
    global DRIFT_SD
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('work', nargs='?')
    ap.add_argument('points', nargs='?')
    ap.add_argument('descents', nargs='?')
    ap.add_argument('keys', nargs='*')
    ap.add_argument('--drops', type=int, default=check.MAX_PASSES, help='passes left out, one at a time')
    ap.add_argument('--drift-sd', type=float, default=DRIFT_SD, help='smaller pulls the drift harder to 0')
    ap.add_argument('--synthetic', action='store_true')
    args = ap.parse_args()
    if args.synthetic:
        return synthetic()
    DRIFT_SD = args.drift_sd
    cfg = load_config()['surface']
    file_of = {x['id']: x['file'] for x in json.loads(open(args.descents).read())}
    classes = classify(load_points(args.points), file_of)
    print('E11 recordings:', dict(Counter(c for c, _ in classes.values())))
    for key in args.keys:
        areas = load(args.work, key)
        timed = any(np.isfinite(a.t).any() for a, *_ in areas)
        ids = [int(d) for a, *_ in areas for d in np.unique(a.pass_id)]
        weights = {d: WEIGHT[classes.get(file_of.get(d), ('unclear',))[0]] for d in ids} if timed else {}
        if timed:
            print(f'{key} recordings:', dict(Counter(classes[f][0] for f in {file_of[d] for d in ids})))
            # does the class say anything? how far each pass still lies from the others after today's correction
            far = {}
            for a, *_ in areas:
                c = correct_heights(a, cfg)
                pt, nb = _pairs(a.xy, a.pass_id, cfg['corr_radius_m'], np.isfinite(c.z))
                r = np.abs(c.z - _neighbour_median(c.z, pt, nb, len(c.z), MIN_NEIGHBOURS))
                for d in np.unique(a.pass_id):
                    v = r[(a.pass_id == d) & np.isfinite(r)]
                    if len(v) >= MIN_REF_POINTS:
                        far.setdefault(classes[file_of[int(d)]][0], []).append(np.median(v))
            print(f'{key} median distance to the other passes, m (passes):',
                  {k: (round(float(np.median(v)), 2), len(v)) for k, v in far.items()})
        rows = [('correct.py', correct_heights), ('E6 equal weights', heights({}))]
        if timed:
            rows.append(('E6 E11 weights', heights(weights)))
        for name, correct in rows:
            print(f'{key:12s} {name:18s} {run(areas, correct, cfg, args.drops)}', flush=True)
        if not timed:
            print(f'{key:12s} no times: E11 cannot judge')


if __name__ == '__main__':
    main()
