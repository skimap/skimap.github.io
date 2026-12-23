"""Scores junction methods against the E0 answers, the same way for every method.

A method is find(a, z, mask, x0, y0, cell, cfg, runs) -> (n, 2) junction points in the area's local metres.
The E0 drafts were made from pairs of passes, so methods that work from pairs or sets of passes are favoured.
Only the tuning resorts can be scored; final.py alone may open the kept-back ones.

    python score.py WORK RUNS_GEOJSON OUT_DIR      the two baseline rows and the picture of the streams rules
"""
import json
import sys
import time
from pathlib import Path

import numpy as np

import lab
import streams
from draft_places import RESORTS
from passes import Frame
from tools.surface import segments
from tools.surface.area import to_lonlat
from tools.surface.officials import load_runs, read_runs
from tools.tilemath import load_config

E0 = Path(__file__).resolve().parent / 'e0'
NEAR_M = 40.0
TUNE = ('hochkar', 'kreischberg')


def frame(key):
    return Frame(RESORTS[key][1], RESORTS[key][2])


def allow(key, final=False):
    if RESORTS[key][4] != 'tune' and not final:
        raise PermissionError(f'{key} is kept back for the final score (final.py --yes-spend-the-final-score)')


def places(key, final=False):
    """The places with a yes or no answer. Unsure, unanswered and disputed places are left out."""
    allow(key, final)
    got = json.loads((E0 / 'answers.json').read_text())
    out = []
    for p in json.loads((E0 / 'places.json').read_text()):
        if not p['id'].startswith(key + '-'):
            continue
        a, b = got['a'].get(p['id']), got['b'].get(p['id'])
        if not a or a['a'] == 'unsure' or (b and b['a'] != a['a']):
            continue
        out.append({**p, 'answer': a['a']})
    return out


def score(points, key, final=False):
    """points: (n, 2) lon, lat. A point counts for the nearest scored place within 40 m, a place once."""
    want = places(key, final)
    f = frame(key)
    pts = f.xy(np.asarray(points, float).reshape(-1, 2))
    xy = f.xy([[p['lon'], p['lat']] for p in want])
    d = np.hypot(*(pts[:, None] - xy[None]).T).T      # points x places
    hit = {int(np.argmin(row)) for row in d if row.min(initial=np.inf) <= NEAR_M}
    yes = [i for i, p in enumerate(want) if p['answer'] == 'yes']
    found = [want[i]['id'] for i in yes if i in hit]
    false = [want[i]['id'] for i in sorted(hit) if want[i]['answer'] == 'no']
    return {'n': len(pts), 'hits': len(found), 'yes': len(yes), 'false': len(false),
            'recall': len(found) / len(yes) if yes else None,
            'precision': len(found) / (len(found) + len(false)) if hit else None,
            'found': found, 'wrong': false,
            'missed': [want[i]['id'] for i in yes if i not in hit]}


def run(find, key, work, runs=None, cfg=None, final=False):
    """(points lon lat, seconds) of a method over all areas of a resort."""
    allow(key, final)
    out, took = [], 0.0
    feed = read_runs(runs) if runs else None
    for a, c, s, sh in lab.load(work, key):
        near = load_runs(feed, a) if feed else None
        z = np.where(c.reliable, c.z, np.nan)
        t = time.time()
        pts = np.asarray(find(a, z, sh.mask, s.x0, s.y0, s.cell, cfg, near), float).reshape(-1, 2)
        took += time.time() - t
        out.append(np.stack(to_lonlat(a, pts[:, 0], pts[:, 1]), 1))
    return np.vstack(out) if out else np.zeros((0, 2)), took


def stream_rules(a, z, mask, x0, y0, cell, cfg=None, runs=None):
    """The baseline: valid junctions of the stream rules."""
    return [(j.x, j.y) for j in streams.find(a, z, mask, x0, y0, cell, cfg, runs)[1] if j.valid]


def forks(key, work, final=False):
    """Today's build: the forks of the skeleton of the skied area."""
    allow(key, final)
    cfg = load_config()['surface']
    out, took = [], 0.0
    for a, c, s, sh in lab.load(work, key):
        t = time.time()
        got, _ = segments.cut_segments(a, c, s, sh, cfg)
        took += time.time() - t
        pts = np.array([xy for g in got for end, xy in zip(g.ends, g.end_xy) if '-j' in end], float).reshape(-1, 2)
        out.append(np.stack(to_lonlat(a, pts[:, 0], pts[:, 1]), 1))
    return np.vstack(out), took


def row(name, key, got, took):
    pre = f"{got['hits']}/{got['hits'] + got['false']}"
    short = lambda ids: ' '.join(i[-2:] for i in ids) or '-'
    return (f"{name:28s} {key:12s} points {got['n']:4d} recall {got['hits']}/{got['yes']} precision {pre} "
            f"{took:5.1f} s | missed {short(got['missed'])} | wrong {short(got['wrong'])}")


def against_streams(mine, base):
    """What a method and the streams rules find of the 'yes' places, and what their union would give."""
    a, b = set(mine['found']), set(base['found'])
    return (f"both {len(a & b)}, only this {sorted(i[-2:] for i in a - b)}, only streams {sorted(i[-2:] for i in b - a)}")


def picture(out, name, shown, work, final=False):
    """One picture per method, its errors marked. shown: {resort: (points lon lat, score)}."""
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    fig, axes = plt.subplots(1, len(shown), figsize=(9 * len(shown), 10), squeeze=False)
    for ax, (key, (pts, got)) in zip(axes[0], shown.items()):
        f = frame(key)
        for a, *_ in lab.load(work, key):
            ll = np.stack(to_lonlat(a, a.xy[:, 0], a.xy[:, 1]), 1)
            for d in np.unique(a.pass_id):
                ax.plot(*f.xy(ll[a.pass_id == d]).T, color='.6', lw=.3)
        ax.plot(*f.xy(pts).T, 'k+', ms=8, label='point of the method')
        seen = set()
        for p in places(key, final):
            yes, hit = p['answer'] == 'yes', p['id'] in got['found'] + got['wrong']
            label, colour, mark = {(True, True): ('found', 'green', 'o'), (True, False): ('missed', 'red', 's'),
                                   (False, True): ('wrong: not a junction', 'magenta', 'D'),
                                   (False, False): ('rightly left out', 'blue', 'o')}[yes, hit]
            x, y = f.xy([[p['lon'], p['lat']]])[0]
            ax.plot(x, y, mark, ms=13, mfc='none', mec=colour, mew=2, label=None if label in seen else label)
            seen.add(label)
            ax.annotate(f"{p['id'][-2:]} {p['kind']}", (x, y), (7, 7), textcoords='offset points', color=colour, fontsize=9)
        ax.set_aspect('equal')
        ax.set_title(f"{name}, {key}: recall {got['hits']}/{got['yes']}, wrong {got['false']}")
        ax.legend(loc='lower right', fontsize=8)
    fig.tight_layout()
    fig.savefig(out, dpi=90)
    plt.close(fig)


def bench(name, settings, find, work, runs, out, final=False):
    """Every setting on the tuning resorts, then the picture and the comparison for the first one."""
    base = {k: score(run(stream_rules, k, work, runs, final=final)[0], k, final) for k in TUNE}
    for n, cfg in enumerate(settings):
        shown = {}
        for key in TUNE:
            pts, took = run(find, key, work, runs, cfg, final)
            got = score(pts, key, final)
            shown[key] = (pts, got)
            print(row(f'{name} {cfg}' if n else f'{name} chosen', key, got, took))
            if not n:
                both = score(np.vstack([pts, run(stream_rules, key, work, runs, final=final)[0]]), key, final)
                print(f"{'':28s} {key:12s} vs streams: {against_streams(got, base[key])}; union recall "
                      f"{both['hits']}/{both['yes']} precision {both['hits']}/{both['hits'] + both['false']}")
        if not n:
            picture(Path(out) / f'{name}-errors.png', name, shown, work, final)


def main():
    work, runs, out = sys.argv[1:4]
    shown = {}
    for key in TUNE:
        pts, took = forks(key, work)
        print(row('skeleton forks (today)', key, score(pts, key), took))
        pts, took = run(stream_rules, key, work, runs)
        shown[key] = (pts, score(pts, key))
        print(row('streams (valid junctions)', key, shown[key][1], took))
    picture(Path(out) / 'streams-errors.png', 'streams', shown, work)


if __name__ == '__main__':
    main()
