"""Draft the E0 places: likely junctions, and places that only look like one.

    python draft_places.py POINTS_CSV LIVE_TRACKS_PMTILES OSM_JSON OUT_DIR

Writes OUT_DIR/places.json (to commit: positions, kind and drafted answer only) and OUT_DIR/pictures.json
(for the phone page: tracks, official runs and lifts around each place, never committed).
The draft is made from pairs of passes: where two run together for 60 m and then part (or the other way
round), and by what angle. It is a guess to be corrected by people, not the method under test.
"""
import json
import math
import random
import sys
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree

from passes import STEP, Frame, archive_passes, tile_passes, turn

RESORTS = {  # split: which half of the test a resort belongs to
    'hochkar': ('Hochkar', 47.717, 14.918, 3000, 'tune'),
    'kreischberg': ('Kreischberg', 47.09, 14.07, 5000, 'tune'),
    'kaprun': ('Kaprun, Kitzsteinhorn', 47.20, 12.69, 6000, 'final'),
    'nassfeld': ('Nassfeld', 46.57, 13.27, 6000, 'final'),
}
NEAR, APART, TOGETHER, OWN = 15.0, 40.0, 60.0, 60.0
JUNCTIONS, UNSURE, LOOKALIKES = 12, 2, 8  # per resort at most
BOX = 260.0


def pair_events(passes):
    """(x, y, angle, kind, a, b, rejoined): places where pass a and pass b join or part."""
    xy = np.vstack([p['xy'] for p in passes])
    who = np.concatenate([np.full(len(p['xy']), i) for i, p in enumerate(passes)])
    tree = cKDTree(xy)
    out = []
    for i, p in enumerate(passes):
        hits = tree.query_ball_point(p['xy'], NEAR)
        close = defaultdict(lambda: np.zeros(len(p['xy']), bool))
        idx = np.concatenate([[0], np.cumsum([len(q['xy']) for q in passes])])
        for s, h in enumerate(hits):
            for t in h:
                j = who[t]
                if j != i and turn(p['h'][s], passes[j]['h'][t - idx[j]]) < 30:
                    close[j][s] = True
        for j, on in close.items():
            q = passes[j]
            qt = cKDTree(q['xy'])
            dist, near = qt.query(p['xy'])
            n = len(on)
            run = 0
            for s in range(n):
                run = run + 1 if on[s] else 0
                last = on[s] and (s + 1 >= n or not on[s + 1:s + 5].any())
                if not last or on[max(0, s - int(TOGETHER / STEP)):s + 1].mean() < 0.8 or s * STEP < TOGETHER:
                    continue
                for sign, kind in ((1, 'split'),):
                    out += _parting(p, q, s, near, dist, i, j, kind)
        # joins: the same walk backwards
        for j, on in close.items():
            q = passes[j]
            dist, near = cKDTree(q['xy']).query(p['xy'])
            n = len(on)
            for s in range(n):
                first = on[s] and not on[max(0, s - 4):s].any()
                if not first or (n - s) * STEP < TOGETHER or on[s:s + int(TOGETHER / STEP) + 1].mean() < 0.8:
                    continue
                out += _parting(p, q, s, near, dist, i, j, 'join')
    return out


def _parting(p, q, s, near, dist, i, j, kind):
    d = 1 if kind == 'split' else -1
    k = int(OWN / STEP)
    a, b = s + d * k, near[s] + d * k
    if not (0 <= a < len(p['xy']) and 0 <= b < len(q['xy'])):
        return []  # one of them starts or stops here: not a join
    path = p['xy'][s: s + 6 * k] if d > 0 else p['xy'][max(0, s - 6 * k): s + 1][::-1]
    far = cdist_min(path, q['xy'])
    if far[:4 * k].max(initial=0) < APART:
        return []
    first = int(np.argmax(far >= APART))
    rejoined = bool((far[first:first + int(200 / STEP)] < NEAR).any())
    va, vb = p['xy'][a] - p['xy'][s], q['xy'][b] - q['xy'][near[s]]
    ang = abs((math.degrees(math.atan2(va[0], va[1]) - math.atan2(vb[0], vb[1])) + 180) % 360 - 180)
    x, y = (p['xy'][s] + q['xy'][near[s]]) / 2
    return [(x, y, ang, kind, i, j, rejoined)]


def cdist_min(a, b):
    return cKDTree(b).query(a)[0]


def crossings(passes):
    """Places where two passes cross at 35 degrees or more, both going on for 60 m on each side."""
    xy = np.vstack([p['xy'] for p in passes])
    who = np.concatenate([np.full(len(p['xy']), i) for i, p in enumerate(passes)])
    at = np.concatenate([np.arange(len(p['xy'])) for p in passes])
    k = int(OWN / STEP)
    out = []
    for a, b in cKDTree(xy).query_pairs(STEP * 0.8):
        i, j = who[a], who[b]
        if i == j:
            continue
        p, q = passes[i], passes[j]
        s, t = at[a], at[b]
        if min(s, t) < k or s + k >= len(p['xy']) or t + k >= len(q['xy']):
            continue
        ang = float(turn(p['h'][s], q['h'][t]))
        if 40 <= ang <= 140 and min(np.hypot(*(p['xy'][s + e * k] - q['xy'][t + e * k])) for e in (-1, 1)) > APART:
            out.append((*xy[a], ang, 'cross', i, j, False))
    return out


def cluster(events, eps=35.0):
    """Greedy groups of events within eps of the group's centre, biggest first."""
    if not events:
        return []
    pts = np.array([e[:2] for e in events])
    tree = cKDTree(pts)
    left = np.ones(len(pts), bool)
    out = []
    while left.any():
        near = [np.array([k for k in n if left[k]]) for n in tree.query_ball_point(pts, eps)]
        best = max(range(len(pts)), key=lambda k: len(near[k]) if left[k] else -1)
        g = near[best]
        left[g] = False
        ev = [events[k] for k in g]
        sides = {e[4] for e in ev} | {e[5] for e in ev}
        out.append({'x': float(np.median(pts[g, 0])), 'y': float(np.median(pts[g, 1])), 'events': ev,
                    'passes': len(sides), 'angle': float(np.median([e[2] for e in ev])),
                    'kind': max({e[3] for e in ev}, key=[e[3] for e in ev].count),
                    'rejoined': float(np.mean([e[6] for e in ev]))})
    return out


def minor(c, passes):
    """How many passes take the thinner arm: the smaller side of the pair graph around the place."""
    odd = defaultdict(set)
    for e in c['events']:
        odd[e[4]].add(e[5])
        odd[e[5]].add(e[4])
    return min(max((len(v) for v in odd.values()), default=0), len(odd) - max((len(v) for v in odd.values()), default=0))


def lookalikes(passes, taken):
    """Bends, wide skiing and parallel lines, away from every place where lines join or part."""
    xy = np.vstack([p['xy'] for p in passes])
    who = np.concatenate([np.full(len(p['xy']), i) for i, p in enumerate(passes)])
    head = np.concatenate([p['h'] for p in passes])
    tree, busy = cKDTree(xy), cKDTree(taken) if len(taken) else None
    out = []
    for i, p in enumerate(passes):
        for s in range(24, len(p['xy']) - 24, 6):
            x, y = p['xy'][s]
            if busy is not None and busy.query((x, y))[0] < 110:
                continue
            here = tree.query_ball_point((x, y), 70)
            others = {int(w) for w in who[here]} - {i}
            bend = float(turn(p['h'][s - 14], p['h'][s + 14]))
            if bend >= 60 and len(others) >= 1:
                out.append((x, y, 'bend', bend + 5 * min(len(others), 6)))
                continue
            # sideways distances of the passes going the same way, on a line across the slope
            h = math.radians(p['h'][s])
            along, side = np.array([math.sin(h), math.cos(h)]), np.array([math.cos(h), -math.sin(h)])
            rel = xy[here] - (x, y)
            row = (np.abs(rel @ along) < 6) & (turn(head[here], p['h'][s]) < 30)
            lat = {}
            for w, v in zip(who[np.array(here)[row]], (rel @ side)[row]):
                lat.setdefault(int(w), float(v))
            v = np.sort(list(lat.values()))
            if len(v) >= 4 and v[-1] - v[0] >= 30 and np.diff(v).max() < 15:
                out.append((x, y, 'wide', v[-1] - v[0]))
            elif len(v) >= 2 and 25 <= np.diff(v).max() <= 60 and bend < 25:
                out.append((x, y, 'parallel', 40 + len(v)))
    return out


def spread(cands, n, chosen, gap=140.0):
    """The best n that keep their distance from each other and from what is already chosen."""
    got = []
    for c in cands:
        if len(got) == n:
            break
        if all(math.hypot(c['x'] - o['x'], c['y'] - o['y']) >= gap for o in chosen + got):
            got.append(c)
    return got


def lift_only(runs, lifts):
    """A test for places at a lift line and at no official run: those passes are rides cut off badly, not skiing."""
    run, lift = cKDTree(np.vstack(runs)), cKDTree(np.vstack(lifts))
    return lambda x, y: lift.query((x, y))[0] < 45 and run.query((x, y))[0] > 45


def draft(passes, on_lift):
    events = [e for e in pair_events(passes) + crossings(passes) if not on_lift(e[0], e[1])]
    groups = [g for g in cluster(events) if g['rejoined'] < 0.5]
    for g in groups:
        g['minor'] = minor(g, passes)
    clear = sorted((g for g in groups if g['angle'] >= 35 and g['minor'] >= 2), key=lambda g: -g['minor'])
    vague = [g for g in groups if 18 <= g['angle'] < 35 or (g['angle'] >= 35 and g['minor'] == 1)]
    random.Random(1).shuffle(vague)
    # not only the busiest: every second of the clear ones, then the rest
    clear = clear[::2] + clear[1::2]
    yes = spread(clear, JUNCTIONS, [])
    maybe = spread(vague, UNSURE, yes)
    taken = np.array([[e[0], e[1]] for e in events if e[2] >= 18]).reshape(-1, 2)
    looks = defaultdict(list)
    every = cKDTree(np.array([e[:2] for e in events]))
    for x, y, kind, score in sorted(lookalikes(passes, taken), key=lambda c: -c[3]):
        # lines a little apart may be a gentle fork seen late: ask for more room there
        if on_lift(x, y) or (kind == 'parallel' and every.query((x, y))[0] < 160):
            continue
        looks[kind].append({'x': float(x), 'y': float(y), 'kind': kind})
    no = []
    for kind, n in (('bend', 3), ('wide', 3), ('parallel', 2)):
        no += spread(looks[kind], n, yes + maybe + no)
    for kind in ('wide', 'bend', 'parallel'):
        no += spread(looks[kind], max(0, LOOKALIKES - len(no)), yes + maybe + no)
    return [{**c, 'draft': 'yes'} for c in yes] + [{**c, 'draft': 'unsure'} for c in maybe] + [{**c, 'draft': 'no'} for c in no]


def around(lines, c, half):
    """Parts of the lines inside the square around c, as whole metres from it."""
    out = []
    for ln in lines:
        rel = np.asarray(ln) - (c['x'], c['y'])
        inside = np.abs(rel).max(axis=1) <= half
        run = []
        for r, ok in zip(rel, inside):
            if ok:
                run.append([int(round(r[0])), int(round(r[1]))])
            elif run:
                out.append(run)
                run = []
        if run:
            out.append(run)
    return [r for r in out if len(r) > 1]


def fine(xy, step=10.0):
    d = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(xy, axis=0).T))])
    at = np.arange(0, d[-1] + step, step)
    return np.column_stack([np.interp(at, d, xy[:, 0]), np.interp(at, d, xy[:, 1])])


def official(osm, f):
    return ([(r['name'], r['diff'], fine(f.xy(r['c']))) for r in osm['runs']],
            [fine(f.xy(v['c'])) for v in osm['lifts'] if v['near']])


def resort_draft(key, points, tiles, osm):
    _, lat, lon, radius, _ = RESORTS[key]
    f = Frame(lat, lon)
    passes = tile_passes(tiles, f, radius) if key == 'hochkar' else archive_passes(points, f, radius)
    runs, lifts = official(osm, f)
    got = draft(passes, lift_only([r[2] for r in runs], lifts))
    random.Random(7).shuffle(got)
    return passes, got


def main():
    points, tiles, osm, out = sys.argv[1:5]
    osm = json.loads(Path(osm).read_text())
    places, pictures = [], {}
    with ProcessPoolExecutor() as pool:
        drafts = list(pool.map(resort_draft, RESORTS, [points] * 4, [tiles] * 4, [osm] * 4))
    for (key, (name, lat, lon, radius, split)), (passes, got) in zip(RESORTS.items(), drafts):
        f = Frame(lat, lon)
        print(f'{name}: {len(passes)} passes, '
              + ', '.join(f"{sum(c['draft'] == a for c in got)} {a}" for a in ('yes', 'unsure', 'no')))
        runs, lifts = official(osm, f)
        for n, c in enumerate(got, 1):
            pid = f'{key}-{n:02d}'
            lo, la = f.lonlat(c['x'], c['y'])
            places.append({'id': pid, 'resort': name, 'split': split, 'lat': round(la, 6), 'lon': round(lo, 6),
                           'kind': c['kind'], 'draft': c['draft'], 'passes_on_side_arm': c.get('minor'),
                           'angle': None if 'angle' not in c else round(c['angle'])})
            pictures[pid] = {
                't': [r for p in passes for r in around([p['xy'][::2]], c, BOX)],
                'r': [[nm, df, r] for nm, df, xy in runs for r in around([xy], c, BOX)],
                'l': around(lifts, c, BOX)}
    second = [p for p in places if p['draft'] != 'unsure']
    for p in random.Random(3).sample(second, 11) + [p for p in places if p['draft'] == 'unsure'][:4]:
        p['two_people'] = True
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    (out / 'places.json').write_text('[\n' + ',\n'.join(json.dumps(p, ensure_ascii=False) for p in places) + '\n]\n')
    (out / 'pictures.json').write_text(json.dumps(pictures, separators=(',', ':'), ensure_ascii=False))
    print(len(places), 'places')


if __name__ == '__main__':
    main()
