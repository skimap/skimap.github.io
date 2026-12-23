"""E5: a forward and back Kalman smoother before the day cleaning rules, on the tuning days.

    python e5_kalman.py [--no-floor]   (needs tracks/raw/all; --no-floor: fitted q alone on the height)
    python e5_kalman.py --synthetic    (the synthetic runs of the test, with and without the floor)

Also holds the scorer the uphill experiments share. A recording is smoothed from its own points only.
"""
import json
import math
import sys
import time
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path[:0] = [str(ROOT), str(HERE / 'e0')]

import day.clean as C  # noqa: E402
from draft_days import read  # noqa: E402
from passes import M, Frame  # noqa: E402

KINDS = ('ski', 'rise', 'lift')
GAP_S = 60  # never smoothed across a longer gap
STOP_SPEED = 0.5  # m/s of net movement over STOP_WINDOW_S: a stop, kept raw
STOP_WINDOW_S = 20
Q_GRID = (.001, .003, .01, .03, .1, .3, 1.0, 3.0, 10.0, 30.0)  # acceleration density, m2/s3
Q_MIN_HEIGHT = 3.0  # less flattens short steep parts, whatever fits the recording best


def tuning_days():
    """(id, place, points as (lat, lon, ele, t), label per point) of the tuning days with a usable answer."""
    e0 = HERE / 'e0'
    answers = json.loads((e0 / 'answers.json').read_text())['a']
    for d in json.loads((e0 / 'days.json').read_text()):
        if d['split'] != 'tune':
            continue
        v = answers[d['id']]
        if v['a'] == 'unsure' or (v['a'] == 'no' and not v.get('fix')):
            continue
        p = read(ROOT / d['file'])
        labels = [None] * len(p)
        for i, (kind, a, b) in enumerate(d['cuts']):
            labels[a:b + 1] = [v.get('fix', {}).get(str(i), kind)] * (b + 1 - a)
        yield d['id'], d['place'], [(q[1], q[0], q[2], q[3]) for q in p.tolist()], labels


def score_day(points, labels, kept):
    """{kind: (km kept, km there)}; kept[i] is for the step that ends at point i of the raw recording."""
    out = {k: [0.0, 0.0] for k in KINDS}
    for i in range(1, len(points)):
        if labels[i] in out:
            step = C._dist(points[i - 1], points[i]) / 1000
            out[labels[i]][1] += step
            if kept[i]:
                out[labels[i]][0] += step
    return {k: tuple(v) for k, v in out.items()}


def pipeline(points):
    """The baseline: jump removal, gap split and _piece_parts. Returns (kept per point, parts)."""
    t = np.array([p[3] for p in points])
    kept, count = np.zeros(len(points), bool), 0
    for sub in C._remove_jumps(points)[0]:
        for piece in C._split_gaps(sub):
            if len(piece) < 2:
                continue
            x = 0
            for part in C._piece_parts(piece)[0]:
                first, n = part['points'][0], len(part['points'])
                while not (math.floor(piece[x][3]) == part['start'] and piece[x][:2] == first[:2]):
                    x += 1
                a, b = np.searchsorted(t, [piece[x][3], piece[x + n - 1][3]])
                kept[a + 1:b + 1] = True
                count += 1
    return kept, count


def _filter(z, dt, r, q):
    """Constant velocity on one channel: forward and back (RTS). Returns (smoothed, log likelihood)."""
    x, v, a, b, c = z[0], 0.0, r, 0.0, 100.0  # state and its covariance [[a, b], [b, c]]
    fwd, like = [(x, v, a, b, c, x, v, a, b, c)], 0.0
    for i in range(1, len(z)):
        h = dt[i]
        px = x + h * v
        pa = a + 2 * h * b + h * h * c + q * h ** 3 / 3
        pb = b + h * c + q * h * h / 2
        pc = c + q * h
        s, e = pa + r, z[i] - px
        like -= (math.log(s) + e * e / s) / 2
        k1, k2 = pa / s, pb / s
        x, v = px + k1 * e, v + k2 * e
        a, b, c = pa - k1 * pa, pb - k1 * pb, pc - k2 * pb
        fwd.append((x, v, a, b, c, px, fwd[-1][1], pa, pb, pc))
    out = [0.0] * len(z)
    sx, sv = x, v
    out[-1] = sx
    for i in range(len(z) - 2, -1, -1):
        x, v, a, b, c = fwd[i][:5]
        px, pv, pa, pb, pc = fwd[i + 1][5:]
        h, det = dt[i + 1], pa * pc - pb * pb
        # gain = P F' inv(predicted P)
        m1, m2, m3, m4 = a + h * b, b, b + h * c, c
        g1, g2 = (m1 * pc - m2 * pb) / det, (m2 * pa - m1 * pb) / det
        g3, g4 = (m3 * pc - m4 * pb) / det, (m4 * pa - m3 * pb) / det
        dx, dv = sx - px, sv - pv
        sx, sv = x + g1 * dx + g2 * dv, v + g3 * dx + g4 * dv
        out[i] = sx
    return out, like


def _noise(z, t, blocks):
    """Measurement noise of one recording: how far each point lies off the line of its two neighbours."""
    res = []
    for s, e in blocks:
        w = (t[s + 1:e - 1] - t[s:e - 2]) / (t[s + 2:e] - t[s:e - 2])
        r = z[s + 1:e - 1] - ((1 - w) * z[s:e - 2] + w * z[s + 2:e])
        res.append(r / np.sqrt(1 + w * w + (1 - w) ** 2))
    return max(1.4826 * float(np.median(np.abs(np.concatenate(res)))), 0.3)


def moving_blocks(x, y, t):
    """[s, e) stretches to smooth: no gap over GAP_S inside, no stop, at least 3 points."""
    a = np.searchsorted(t, t - STOP_WINDOW_S / 2)
    b = np.searchsorted(t, t + STOP_WINDOW_S / 2, side='right') - 1
    moving = np.hypot(x[b] - x[a], y[b] - y[a]) >= STOP_SPEED * np.maximum(t[b] - t[a], 1)
    cut = np.flatnonzero((np.diff(t) > GAP_S) | (moving[1:] != moving[:-1])) + 1
    return [(s, e) for s, e in zip(np.r_[0, cut], np.r_[cut, len(t)]) if moving[s] and e - s >= 3]


def smooth(points):
    """A smoothed copy of one recording of (lat, lon, ele, t); noise and q are fitted to it."""
    lat, lon, ele, t = np.array(points, float).T
    frame = Frame(lat.mean(), lon.mean())
    x, y = frame.xy(np.column_stack([lon, lat])).T
    blocks = moving_blocks(x, y, t)
    if not blocks:
        return list(points)
    dt = np.r_[0, np.diff(t)].tolist()
    new = [x.copy(), y.copy(), ele.copy()]
    for group in ((0, 1), (2,)):  # position, then height, each with its own noise
        raw = [(x, y, ele)[g] for g in group]
        r = float(np.mean([_noise(z, t, blocks) ** 2 for z in raw]))
        best = None
        for q in (q for q in Q_GRID if group != (2,) or q >= Q_MIN_HEIGHT):
            like, got = 0.0, []
            for z in raw:
                for s, e in blocks:
                    out, part = _filter(z[s:e].tolist(), dt[s:e], r, q)
                    like += part
                    got.append(out)
            if best is None or like > best[0]:
                best = like, got
        it = iter(best[1])
        for g in group:
            for s, e in blocks:
                new[g][s:e] = next(it)
    out = list(points)
    for s, e in blocks:
        for i in range(s, e):
            out[i] = (float(frame.lat + new[1][i] / M),
                      float(frame.lon + new[0][i] / frame.k), float(new[2][i]), points[i][3])
    return out


PROFILE = ((300, .12), (60, .45), (300, .12), (200, .25), (200, .08))  # (length m, steepness)


def synthetic_run(dt, speed, profile, noise=1.5, seed=0, t0=0.0):
    """A straight run north with height noise. Returns points, distance and true height."""
    rng = np.random.default_rng(seed)
    lengths, slopes = zip(*profile)
    knots = np.r_[0, np.cumsum(lengths)]
    heights = 2000 - np.r_[0, np.cumsum(np.multiply(lengths, slopes))]
    d = np.arange(0, knots[-1], speed * dt)
    z = np.interp(d, knots, heights)
    pts = [(47 + float(n) / M, 14.0, float(h + e), t0 + i * dt) for i, (n, h, e) in
           enumerate(zip(d, z, rng.normal(0, noise, len(d))))]
    return pts, d, z


def synthetic(dt, speed, seeds=100, noise=1.5):
    """Per seed: how much of the steepest 40 m is left, and the height error left (share of the noise).

    The 40 m is the same place every time (310 to 350 m, inside the steep piece of PROFILE): a maximum over
    all places would be raised by the noise itself. Compared with the true heights at the same sample points.
    """
    kept, left = [], []
    for seed in range(seeds):
        pts, d, z = synthetic_run(dt, speed, PROFILE, noise, seed)
        out = np.array([p[2] for p in smooth(pts)])
        kept.append((np.interp(310, d, out) - np.interp(350, d, out)) / (np.interp(310, d, z) - np.interp(350, d, z)))
        left.append(math.sqrt(np.mean((out - z) ** 2)) / noise)
    return np.array(kept), np.array(left)


def report(name, run):
    """run(day id, place, points) -> (kept, parts). Prints one row per day and the total."""
    total, parts, start = np.zeros((3, 2)), 0, time.time()
    for ident, place, points, labels in tuning_days():
        kept, n = run(ident, place, points)
        got = score_day(points, labels, kept)
        total += [got[k] for k in KINDS]
        parts += n  # nan: not counted
        print(name, ident, f'{place[:9]:9}', n, *(f'{k} {got[k][0]:.2f}/{got[k][1]:.2f}' for k in KINDS))
    print(name, 'TOTAL', parts, *(f'{k} {a:.2f}/{b:.2f}' for k, (a, b) in zip(KINDS, total)),
          f'({time.time() - start:.0f} s)')
    return total


def main():
    global Q_MIN_HEIGHT
    if '--synthetic' in sys.argv:
        floor = Q_MIN_HEIGHT
        for Q_MIN_HEIGHT in (0, floor):
            for dt, speed in ((1, 8), (1, 4), (4, 8)):
                kept, left = synthetic(dt, speed)
                print(f'floor {Q_MIN_HEIGHT:g}, {dt} s at {speed} m/s: steepest 40 m kept {kept.mean():.3f} '
                      f'(5th percentile seed {np.percentile(kept, 5):.3f}), height error left {left.mean():.2f}')
        return
    if '--no-floor' in sys.argv:
        Q_MIN_HEIGHT = 0
    report('baseline', lambda i, place, p: pipeline(p))
    report('e5', lambda i, place, p: pipeline(smooth(p)))


if __name__ == '__main__':
    main()
