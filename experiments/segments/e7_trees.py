"""E7: boosted trees on 60 m windows tell lift from ski; labels come from the lift lines.

    python e7_trees.py [--no-gradient]     (needs tracks/raw/all and json/lifts/lifts.geojson)

For each tuning day the trees are trained without that day's resort and then stand in for the lift test.
Final days, and recordings near them, are never used.
"""
import json
import math
import sys
import time

import numpy as np
from scipy.spatial import cKDTree

import e5_kalman as e5
from day.resorts import centroid, guess_resort, load_resorts
from draft_days import DAYS, read
from passes import M, Frame

C = e5.C
WINDOW_M = 60.0
NEAR_M, FAR_M, ALONG_M = 10.0, 30.0, 200.0  # lift: this close and parallel this long; ski: further than FAR_M
PARALLEL = math.cos(math.radians(20))
MAPPED_SHARE = 0.7  # a recording teaches only if this much of its climb is beside a mapped lift
AWAY_KM = 15.0  # "another resort"
SAMPLE_M = 20.0
TREES, DEPTH, RATE, BINS = 60, 3, 0.2, 64


def local(points):
    a = np.array(points, float)
    frame = Frame(a[:, 0].mean(), a[:, 1].mean())
    xy = frame.xy(a[:, [1, 0]])
    d = np.r_[0, np.cumsum(np.hypot(*np.diff(xy, axis=0).T))]
    return frame, xy, a[:, 2], a[:, 3], d


def window(d):
    """First and last point of the 60 m window around each point."""
    a = np.searchsorted(d, d - WINDOW_M / 2)
    b = np.minimum(np.searchsorted(d, d + WINDOW_M / 2, side='right'), len(d) - 1)
    return a, b


def features(points):
    """Per point: speed, its spread, straightness, gradient, heading change (radians)."""
    _, xy, z, t, d = local(points)
    a, b = window(d)
    mid = np.arange(len(d))
    length = d[b] - d[a]
    step = np.r_[0, np.diff(d) / np.maximum(np.diff(t), 1e-3)]
    s1, s2 = np.r_[0, np.cumsum(step)], np.r_[0, np.cumsum(step ** 2)]
    n = np.maximum(b - a, 1)
    mean = (s1[b + 1] - s1[a + 1]) / n
    var = np.maximum((s2[b + 1] - s2[a + 1]) / n - mean ** 2, 0)
    head, tail = xy[mid] - xy[a], xy[b] - xy[mid]
    turn = np.abs(np.arctan2(head[:, 0] * tail[:, 1] - head[:, 1] * tail[:, 0], (head * tail).sum(1)))
    safe = np.maximum(length, 1)
    return np.column_stack([length / np.maximum(t[b] - t[a], 1), np.sqrt(var) / np.maximum(mean, 0.3),
                            np.hypot(*(xy[b] - xy[a]).T) / safe, (z[b] - z[a]) / safe, turn])


def lift_distance(points, lines):
    """Per point: metres to the nearest lift, and whether the track runs parallel to it there."""
    frame, xy, _, _, d = local(points)
    at, way = [], []
    lo, hi = np.array(points)[:, [1, 0]].min(0) - .02, np.array(points)[:, [1, 0]].max(0) + .02
    for ln in lines:
        if (ln.min(0) > hi).any() or (ln.max(0) < lo).any():
            continue
        p = frame.xy(ln)
        s = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
        if s[-1] < 20:
            continue
        x = np.arange(0, s[-1], 5.0)
        q = np.column_stack([np.interp(x, s, p[:, 0]), np.interp(x, s, p[:, 1])])
        at.append(q)
        v = np.gradient(q, axis=0)
        way.append(v / np.maximum(np.hypot(*v.T), 1e-9)[:, None])
    if not at:
        return np.full(len(d), np.inf), np.zeros(len(d), bool)
    far, k = cKDTree(np.vstack(at)).query(xy)
    a = np.searchsorted(d, d - 15)
    b = np.minimum(np.searchsorted(d, d + 15), len(d) - 1)
    v = xy[b] - xy[a]
    v /= np.maximum(np.hypot(*v.T), 1e-9)[:, None]
    return far, np.abs((v * np.vstack(way)[k]).sum(1)) >= PARALLEL


def lift_labels(points, lines):
    """1 lift, 0 ski, -1 left out."""
    _, _, z, _, d = local(points)
    far, parallel = lift_distance(points, lines)
    a, b = window(d)
    out = np.full(len(d), -1)
    out[((z[b] - z[a]) <= -.03 * np.maximum(d[b] - d[a], 1)) & (far > FAR_M)] = 0
    on = (far <= NEAR_M) & parallel
    edge = np.flatnonzero(np.diff(np.r_[False, on, False].astype(int)))
    for s, e in zip(edge[::2], edge[1::2]):
        if d[e - 1] - d[s] >= ALONG_M:
            out[s:e] = 1
    return out


def train(x, y):
    """Gradient boosted trees (log loss) on binned features."""
    edges = [np.unique(np.quantile(x[:, j], np.linspace(0, 1, BINS + 1)[1:-1])) for j in range(x.shape[1])]
    q = np.column_stack([np.searchsorted(e, x[:, j]) for j, e in enumerate(edges)])
    base = math.log(max(y.mean(), 1e-6) / max(1 - y.mean(), 1e-6))
    score, trees = np.full(len(y), base), []
    for _ in range(TREES):
        p = 1 / (1 + np.exp(-score))
        g, h = y - p, np.maximum(p * (1 - p), 1e-6)
        node, splits = np.zeros(len(y), int), []
        for depth in range(DEPTH):
            level = []
            for n in range(2 ** depth):
                rows = np.flatnonzero(node == n)
                best = (0.0, 0, BINS)  # gain, feature, last bin that goes left
                if len(rows) > 20:
                    gt, ht = g[rows].sum(), h[rows].sum()
                    for j, e in enumerate(edges):
                        gl = np.cumsum(np.bincount(q[rows, j], g[rows], len(e) + 1))[:-1]
                        hl = np.cumsum(np.bincount(q[rows, j], h[rows], len(e) + 1))[:-1]
                        gain = gl ** 2 / (hl + 1) + (gt - gl) ** 2 / (ht - hl + 1) - gt ** 2 / (ht + 1)
                        if len(gain) and gain.max() > best[0]:
                            best = (gain.max(), j, int(gain.argmax()))
                level.append(best[1:])
            f, c = np.array(level).T
            splits.append((f, c))
            node = 2 * node + (q[np.arange(len(y)), f[node]] > c[node])
        leaf = RATE * np.bincount(node, g, 2 ** DEPTH) / (np.bincount(node, h, 2 ** DEPTH) + 1)
        score += leaf[node]
        trees.append((splits, leaf))
    return edges, base, trees


def predict(model, x):
    """Probability of lift."""
    edges, base, trees = model
    q = np.column_stack([np.searchsorted(e, x[:, j]) for j, e in enumerate(edges)])
    score = np.full(len(x), base)
    for splits, leaf in trees:
        node = np.zeros(len(x), int)
        for f, c in splits:
            node = 2 * node + (q[np.arange(len(x)), f[node]] > c[node])
        score += leaf[node]
    return 1 / (1 + np.exp(-score))


def training_set():
    """(where, resort, features, labels) of every archive recording that may teach."""
    lines = []
    for f in json.loads((e5.ROOT / 'json' / 'lifts' / 'lifts.geojson').read_text())['features']:
        g = f['geometry']
        lines += [np.array(c, float)[:, :2] for c in ([g['coordinates']] if g['type'] == 'LineString' else
                  g['coordinates'] if g['type'] == 'MultiLineString' else [])]
    resorts = load_resorts()
    held = {stem for stem, (_, split) in DAYS.items() if split == 'final'}
    kept_back = [centroid([(q[1], q[0]) for q in read(e5.ROOT / 'tracks' / 'raw' / 'all' / f'{s}.gpx').tolist()])
                 for s in held]
    out, skipped = [], 0
    for path in sorted((e5.ROOT / 'tracks' / 'raw' / 'all').glob('*.gpx')):
        if path.stem in held:
            continue
        try:
            p = read(path)
        except (IndexError, ValueError):
            skipped += 1
            continue
        pts = [(q[1], q[0], q[2], q[3]) for q in p.tolist()]
        if len(pts) < 100:
            skipped += 1
            continue
        where = centroid(pts)
        if any(km(where, k) < AWAY_KM for k in kept_back):
            continue
        far, _ = lift_distance(pts, lines)
        _, _, z, _, d = local(pts)
        a, b = window(d)
        climb = np.maximum(np.r_[0, np.diff(z)], 0) * ((z[b] - z[a]) > .03 * np.maximum(d[b] - d[a], 1))
        if climb.sum() <= 0 or climb[far <= FAR_M].sum() / climb.sum() < MAPPED_SHARE:
            skipped += 1
            continue
        y = lift_labels(pts, lines)
        every = np.unique(np.searchsorted(d, np.arange(0, d[-1], SAMPLE_M)))
        every = every[(every < len(d)) & (y[np.minimum(every, len(d) - 1)] >= 0)]
        out.append((where, guess_resort(pts, resorts), features(pts)[every], y[every]))
    print(f'e7 training: {len(out)} recordings, {skipped} left out (no times, too short, lifts not mapped), '
          f'{sum(len(r[3]) for r in out)} windows, {sum(r[3].sum() for r in out)} of them lift')
    return out


def km(a, b):
    return math.hypot((a[0] - b[0]) * M, (a[1] - b[1]) * M * math.cos(math.radians(a[0]))) / 1000


def model_lift_test(prob):
    """A stand-in for clean.lift_like: the climb is a lift when the trees say so for most of it."""
    def test(pts, cum, b, c):
        low, gain = b, 0.0
        for x in range(b, c + 1):
            if pts[x][2] <= pts[low][2]:
                low = x
            elif pts[x][2] - pts[low][2] > gain:
                gain, b, c = pts[x][2] - pts[low][2], low, x
        return gain > 0 and float(np.median([prob[pts[x][3]] for x in range(b, c + 1)])) > 0.5
    return test


def main():
    start = time.time()
    data = training_set()
    cols = [0, 1, 2, 4] if '--no-gradient' in sys.argv else [0, 1, 2, 3, 4]
    resorts = load_resorts()
    models, probs, called = {}, {}, {}
    for ident, place, points, labels in e5.tuning_days():
        where, resort = centroid(points), guess_resort(points, resorts)
        use = [r for r in data if km(r[0], where) >= AWAY_KM and (resort is None or r[1] != resort)]
        key = tuple(map(id, use))  # the same recordings, the same trees
        if key not in models:
            models[key] = train(np.vstack([r[2][:, cols] for r in use]), np.concatenate([r[3] for r in use]).astype(float))
        prob = predict(models[key], features(points)[:, cols])
        probs[ident] = {p[3]: v for p, v in zip(points, prob.tolist())}
        got = e5.score_day(points, labels, prob > 0.5)
        called[ident] = got
        print('e7 model', ident, f'{place[:9]:9}', f'{len(use)} recordings, called lift:',
              *(f'{k} {got[k][0]:.2f}/{got[k][1]:.2f}' for k in e5.KINDS))
    for kind in e5.KINDS:
        a, b = np.sum([g[kind] for g in called.values()], axis=0)
        print(f'e7 model TOTAL called lift: {kind} {a:.2f}/{b:.2f} km')

    rule = C.lift_like

    def run(ident, place, points):
        C.lift_like = model_lift_test(probs[ident])
        try:
            return e5.pipeline(points)
        finally:
            C.lift_like = rule

    e5.report('baseline', lambda i, place, p: e5.pipeline(p))
    e5.report('e7', run)

    def cut(ident, place, points):
        kept, _ = run(ident, place, points)
        return kept & ~(np.array([probs[ident][p[3]] for p in points]) > 0.5), math.nan  # parts fall apart

    e5.report('e7+cut', cut)  # also drops what the trees call lift out of the kept runs
    print(f'e7 run time {time.time() - start:.0f} s')


if __name__ == '__main__':
    main()
