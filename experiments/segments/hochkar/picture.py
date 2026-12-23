"""One before/after picture of Hochkar for a phone.

    python experiments/segments/hochkar/picture.py BEFORE_JSON AFTER_JSON OUT_PNG "BEFORE TITLE" "AFTER TITLE" [LON,LAT,NUMBER ...]

The two JSON files come from cut.py. One colour per segment, dark outline, thin lines for the recorded tracks, a
500 m bar, the same frame every time. Each LON,LAT,NUMBER puts a numbered mark on both maps. With --counts first,
each segment shows how many runs count for it. Needs matplotlib."""
import json
import sys

import matplotlib
import numpy as np

matplotlib.use('Agg')
import matplotlib.pyplot as plt  # noqa: E402
from matplotlib.patches import PathPatch  # noqa: E402
from matplotlib.path import Path  # noqa: E402

FRAME = (14.9080, 47.7100, 14.9315, 47.7236)   # lon, lat of two corners
COLOURS = ['#4e9af1', '#f2a33a', '#57b86b', '#e2676b', '#a57be0', '#3fbfc1', '#d9c43c', '#e98ac0', '#9bb04a', '#c98a5a',
           '#7a8fd6', '#6fd19a']


def rings(g):
    for poly in [g['coordinates']] if g['type'] == 'Polygon' else g['coordinates']:
        pts, codes = [], []
        for r in poly:
            pts += r
            codes += [Path.MOVETO] + [Path.LINETO] * (len(r) - 2) + [Path.CLOSEPOLY]
        yield Path(np.array(pts), codes)


def colour(feats):
    """A colour per segment that its near neighbours do not have."""
    c = np.array([f['properties']['c'] for f in feats])
    got = []
    for i in range(len(feats)):
        near = np.argsort(np.hypot(*((c[:i] - c[i]) * (0.67, 1)).T))[:8] if i else []
        used = [got[k] for k in near]
        got.append(min(range(len(COLOURS)), key=lambda k: (used.count(k), (k * 5 + i) % len(COLOURS))))
    return [COLOURS[k] for k in got]


def draw(ax, data, title, marks, counts=False):
    for f, col in zip(data['segments'], colour(data['segments'])):
        for p in rings(f['geometry']):
            ax.add_patch(PathPatch(p, facecolor=col, edgecolor='#141a26', lw=1.1, zorder=2))
    for line in data['passes']:
        ax.plot(*np.array(line).T, color='#141a26', lw=.35, alpha=.6, zorder=3)
    kx = np.cos(np.radians(FRAME[1]))
    for f in data.get('arrows', []):
        p, (x, y) = f['properties'], f['geometry']['coordinates']
        t = np.radians(p['b'])
        dx, dy = np.sin(t) * 45 / 111320 / kx, np.cos(t) * 45 / 110540
        style = dict(arrowstyle='<|-|>' if p['k'] == '2' else '-|>', color='#141a26', lw=1.8, mutation_scale=13)
        ax.annotate('', (x + dx, y + dy), (x - dx, y - dy), arrowprops=style, zorder=5)
    for f in data['segments'] if counts else []:
        p = f['properties']
        ax.text(*p['c'], str(p['passes']), fontsize=13, weight='bold', ha='center', va='center', color='#141a26', zorder=6,
                bbox=dict(boxstyle='round,pad=.15', fc='white', ec='none', alpha=.8))
    for x, y, n in marks:
        ax.plot(x, y, 'o', ms=27, mfc='none', mec='#d7262b', mew=3, zorder=6)
        ax.annotate(n, (x, y), (15, 15), textcoords='offset points', fontsize=17, weight='bold', color='#d7262b', zorder=7)
    n = [f['properties'] for f in data['segments']]
    ax.set_title(f'{title}\n{len(n)} segments · median {np.median([p["len"] for p in n]):.0f} m · '
                 f'{sum(p["len"] < 150 for p in n)} under 150 m · {sum(p["passes"] <= 2 for p in n)} with 1–2 runs',
                 fontsize=16, loc='left', color='#141a26')
    x0, y0 = FRAME[0] + .0072, FRAME[1] + .0004
    ax.plot([x0, x0 + 500 / 111320 / kx], [y0, y0], color='#141a26', lw=4)
    ax.text(x0 + .0005, y0 + .0001, '500 m', fontsize=13)
    ax.set_xlim(FRAME[0], FRAME[2])
    ax.set_ylim(FRAME[1], FRAME[3])
    ax.set_aspect(1 / kx)
    ax.set_xticks([])
    ax.set_yticks([])


def main():
    counts = sys.argv[1] == '--counts'
    before, after, out, t1, t2, *marks = sys.argv[1 + counts:]
    marks = [(float(x), float(y), n) for x, y, n in (m.split(',') for m in marks)]
    fig, axes = plt.subplots(2, 1, figsize=(10.8, 20.4), facecolor='white', constrained_layout=True)
    for ax, f, t in zip(axes, (before, after), (t1, t2)):
        draw(ax, json.load(open(f)), t, marks, counts)
    fig.savefig(out, dpi=100)


if __name__ == '__main__':
    main()
