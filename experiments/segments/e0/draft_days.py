"""Draft the E0 days: 20 archive days cut into lift, ski and rise, to be corrected by people.

    python draft_days.py LIFTS_GEOJSON OUT_DIR     (LIFTS_GEOJSON: OpenSkiMap's lifts.geojson)

Writes OUT_DIR/days.json (to commit: file, and the cuts as point numbers) and OUT_DIR/day_pictures.json
(for the phone page, never committed; metres from the day's own corner, no names or coordinates).
A stretch is a lift when it follows a known lift line from end to end, or climbs a lot in a straight line.
A rise is a climb of 3 % or more over at least 40 m that is not a lift. Everything else moving is skiing.
"""
import json
import re
import sys
from concurrent.futures import ProcessPoolExecutor
from datetime import datetime
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree

from passes import Frame

ROOT = Path(__file__).resolve().parents[3]
RAW = ROOT / 'tracks' / 'raw' / 'all'
DAYS = {  # one day per place where possible; 'final' days are kept back, by place like the junctions
    '2020_01_27_09_13_21': ('Nassfeld', 'final'), '2019_04_06_07_44_44': ('Kaprun, Kitzsteinhorn', 'final'),
    '2021_11_13_09_21_17': ('Kaprun, Kitzsteinhorn', 'final'), '2019_02_25_09_15_38': ('Nassfeld', 'final'),
    '2019_03_16_08_30_56': ('Kreischberg', 'tune'), '2024-03-10': ('Kreischberg', 'tune'),
    '2022_12_20_08_30_31': ('Ischgl', 'tune'), '2021_12_19_08_14_09': ('Sölden', 'tune'),
    '2023_03_02_08_38_50': ('Dolomites', 'tune'), '2023_04_07_08_40_53': ('Serfaus-Fiss-Ladis', 'tune'),
    '2019_03_12_08_59_13': ('Heiligenblut', 'tune'), '2024-01-13': ('Eplény', 'tune'),
    '2023-12-16': ('Mátraszentistván', 'tune'), '2024_02_18_08_45_31': ('Saalbach', 'tune'),
    '2023_12_08_09_48_11': ('Obertauern', 'final'), '2024_03_03_08_14_01': ('Schladming', 'final'),
    '2022_02_28_09_01_59': ('Wilder Kaiser', 'final'), '2020_03_03_09_00_40': ('Stuhleck', 'final'),
    '2024-03-03': ('Štrbské Pleso', 'final'), '2021_02_16_08_14_31': ('St. Moritz', 'final'),
}
POINT = re.compile(r'<trkpt\b([^>]*)>(.*?)</trkpt>', re.S)
LIFT, SKI, RISE, STOP = 'lift', 'ski', 'rise', 'stop'


def read(path):
    rows = []
    for a, b in POINT.findall(path.read_text(errors='ignore')):
        la, lo = re.search(r'\blat="([^"]+)"', a), re.search(r'\blon="([^"]+)"', a)
        e, t = re.search(r'<ele>([^<]+)', b), re.search(r'<time>([^<]+)', b)
        if la and lo and e and t:
            rows.append((float(lo[1]), float(la[1]), float(e[1]),
                         datetime.fromisoformat(t[1].replace('Z', '+00:00')).timestamp()))
    p = np.array(rows)
    return p[np.concatenate([[True], np.diff(p[:, 3]) > 0])]


def smooth(v, t, span):
    """Mean of v over the points within span seconds, half on each side."""
    c = np.concatenate([[0], np.cumsum(v)])
    a, b = np.searchsorted(t, t - span / 2), np.searchsorted(t, t + span / 2, side='right')
    return (c[b] - c[a]) / (b - a)


def groups(labels):
    cut = np.flatnonzero(labels[1:] != labels[:-1]) + 1
    return [(labels[a], a, b) for a, b in zip(np.r_[0, cut], np.r_[cut, len(labels)])]


def label(p, lifts, frame):
    """A label for every point, and for each lift stretch whether a known line backs it."""
    xy, z, t = frame.xy(p[:, :2]), smooth(p[:, 2], p[:, 3], 24), p[:, 3]
    n = len(p)
    d = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(xy, axis=0).T))])
    out = np.full(n, SKI, dtype=object)
    # following a lift line: near it, moving steadily along it, over most of its length
    for ln in lifts:
        s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(ln, axis=0).T))])
        if s[-1] < 100:
            continue
        at = np.arange(0, s[-1], 5.0)
        fine = np.column_stack([np.interp(at, s, ln[:, 0]), np.interp(at, s, ln[:, 1])])
        far, k = cKDTree(fine).query(xy)
        near = np.where(far < 30, 'y', 'n').astype(object)
        for v, a, b in groups(near):  # short losses of signal do not end a ride
            if v == 'n' and a > 0 and b < n and t[b] - t[a] < 40 and d[b] - d[a] < 150:
                near[a:b] = 'y'
        for v, a, b in groups(near):
            if v == 'n' or b - a < 5:
                continue
            q = at[k[a:b]]
            lo, hi = a + int(np.argmin(q)), a + int(np.argmax(q))
            if hi < lo:
                lo, hi = hi, lo
            steady = d[hi] - d[lo] < 1.15 * abs(at[k[hi]] - at[k[lo]])
            rode = abs(at[k[hi]] - at[k[lo]])
            climb = z[hi] - z[lo]
            if steady and rode >= 0.7 * s[-1] and (climb > 0.03 * rode or (abs(climb) <= 0.03 * rode and s[-1] > 200)):
                out[lo:hi + 1] = LIFT
    known = out == LIFT
    # everything else: slope over about 40 m
    a = np.searchsorted(d, d - 25)
    b = np.minimum(np.searchsorted(d, d + 25), n - 1)
    run = d[b] - d[a]
    grade = np.where(run > 20, (z[b] - z[a]) / np.maximum(run, 1), 0)
    speed = np.where(t[b] > t[a], run / np.maximum(t[b] - t[a], 1), 0)
    up = (grade >= 0.03) & ~known
    for v, i, j in groups(np.where(up, 'u', 'n').astype(object)):  # small dips do not end a climb
        if v == 'n' and i > 0 and j < n and not known[i:j].any() and d[j] - d[i] < 40 and z[j] > z[i] - 3:
            up[i:j] = True
    for v, i, j in groups(np.where(up, 'u', 'n').astype(object)):
        if v != 'u' or d[j - 1] - d[i] < 40:
            continue
        straight = np.hypot(*(xy[j - 1] - xy[i])) / max(d[j - 1] - d[i], 1)
        big = z[j - 1] - z[i] > 40 and straight > 0.9
        out[i:j] = LIFT if big else RISE
    slow = (speed < 0.4) & (out == SKI)
    for v, i, j in groups(np.where(slow, 's', 'n').astype(object)):
        if v == 's' and t[j - 1] - t[i] > 60:
            out[i:j] = STOP
    # very short skiing between two of the same kind belongs to them; a rise next to a lift is its station
    for _ in range(2):
        g = groups(out)
        for m in range(1, len(g) - 1):
            v, i, j = g[m]
            if v in (SKI, RISE) and d[min(j, n - 1)] - d[i] < 60 and g[m - 1][0] == g[m + 1][0]:
                out[i:j] = g[m - 1][0]
            elif v == RISE and LIFT in (g[m - 1][0], g[m + 1][0]) and d[min(j, n - 1)] - d[i] < 120:
                out[i:j] = STOP
    return out, known, xy, z, d, t


def thin(i, j, xy, z, d):
    """Point numbers of i..j that keep the picture within 6 m on the ground and 3 m in height."""
    keep, stack = {i, j}, [(i, j)]
    p = np.column_stack([xy, z * 2])
    while stack:
        a, b = stack.pop()
        if b - a < 2:
            continue
        v, w = p[b] - p[a], p[a + 1:b] - p[a]
        f = np.clip((w @ v) / max(v @ v, 1e-9), 0, 1)
        off = np.linalg.norm(w - f[:, None] * v, axis=1)
        k = int(off.argmax())
        if off[k] > 6:
            keep.add(a + 1 + k)
            stack += [(a, a + 1 + k), (a + 1 + k, b)]
    return sorted(keep)


def one(n, stem, place, split, lines):
    p = read(RAW / f'{stem}.gpx')
    frame = Frame(p[:, 1].mean(), p[:, 0].mean())
    lo, hi = p[:, :2].min(0) - 0.02, p[:, :2].max(0) + 0.02
    lifts = [frame.xy(c) for c in lines if (c.min(0) < hi).all() and (c.max(0) > lo).all()]
    lab, known, xy, z, d, t = label(p, lifts, frame)
    corner = xy.min(0)
    cuts, pic = [], []
    for v, a, b in groups(lab):
        e = min(b, len(p) - 1)
        sure = v != LIFT or bool(known[a:b].mean() > 0.5)
        cuts.append([v, int(a), int(e)])
        pic.append({'k': v, 'sure': sure, 'm': int(d[e] - d[a]), 'z': int(round(z[e] - z[a])), 's': int(t[e] - t[a]),
                    'p': [[int(xy[i][0] - corner[0]), int(xy[i][1] - corner[1]), int(z[i]), int(d[i])]
                          for i in thin(a, e, xy, z, d)]})
    day = {'id': f'day-{n:02d}', 'file': f'tracks/raw/all/{stem}.gpx', 'place': place, 'split': split,
           'points': len(p), 'cuts': cuts}
    return day, {'place': place, 'parts': pic}


def main():
    lifts, out = sys.argv[1:3]
    lines = []
    for f in json.loads(Path(lifts).read_text())['features']:
        g = f['geometry']
        lines += [np.array(c, float)[:, :2] for c in ([g['coordinates']] if g['type'] == 'LineString' else
                  g['coordinates'] if g['type'] == 'MultiLineString' else [])]
    with ProcessPoolExecutor() as pool:
        got = list(pool.map(one, range(1, len(DAYS) + 1), DAYS, *zip(*DAYS.values()), [lines] * len(DAYS)))
    for day, pic in got:
        n = {k: sum(c[0] == k for c in day['cuts']) for k in (LIFT, SKI, RISE, STOP)}
        print(day['id'], day['place'], n, 'lifts not on a known line:', sum(not q['sure'] for q in pic['parts']))
    out = Path(out)
    (out / 'days.json').write_text('[\n' + ',\n'.join(json.dumps(d, ensure_ascii=False) for d, _ in got) + '\n]\n')
    (out / 'day_pictures.json').write_text(json.dumps({d['id']: q for d, q in got}, separators=(',', ':'), ensure_ascii=False))


if __name__ == '__main__':
    main()
