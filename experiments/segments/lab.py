"""The bench every cutting method runs on: shaped surfaces of the four E0 resorts, cut again and again.

    python experiments/segments/lab.py prepare POINTS_CSV LIVE_TRACKS_PMTILES LIVE_DESCENTS_JSON WORK_DIR

prepare writes WORK_DIR/hochkar.csv (Hochkar's recorded runs, rebuilt from the public map files in the
points.csv format) and WORK_DIR/<resort>.pkl (area, corrected heights, surface, shape) for each resort.
Everything before the cutting is the build's own code, so a method differs from today's in the cutting only.
"""
import json
import pickle
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path[:0] = [str(ROOT), str(HERE / 'e0')]

from draft_places import RESORTS  # noqa: E402
from passes import M, Frame, tile_passes  # noqa: E402
from tools.surface.area import Points, load_points, split_areas  # noqa: E402
from tools.surface.correct import correct_heights  # noqa: E402
from tools.surface.grid import fit_surface  # noqa: E402
from tools.surface.shape import streamline  # noqa: E402
from tools.tilemath import load_config  # noqa: E402


def hochkar_rows(tracks, descents):
    """(d, lon, lat, ele) rows: the lines from tracks.pmtiles, the heights from the descents' profiles."""
    _, lat, lon, radius, _ = RESORTS['hochkar']
    f = Frame(lat, lon)
    prof = {x['id']: np.array(x['prof'], float) for x in json.loads(Path(descents).read_text())}
    out = []
    for p in tile_passes(tracks, f, radius):
        h = prof.get(p['d'])
        if h is None or len(h) < 2:
            continue
        s = np.arange(len(p['xy'])) * 5.0
        z = np.interp(s * h[-1, 0] / max(s[-1], 1.0), h[:, 0], h[:, 1])
        lo, la = f.lonlat(p['xy'][:, 0], p['xy'][:, 1])
        out += [(p['d'], a, b, c) for a, b, c in zip(lo, la, z)]
    return out


def crop(p: Points, key) -> Points:
    """Whole descents whose middle lies in the resort."""
    _, lat, lon, radius, _ = RESORTS[key]
    f = Frame(lat, lon)
    near = np.hypot(*f.xy(np.column_stack([p.lon, p.lat])).T) <= radius
    hit, n = defaultdict(int), defaultdict(int)
    for d, ok in zip(p.d, near):
        n[d] += 1
        hit[d] += ok
    keep = np.isin(p.d, [d for d in n if hit[d] > n[d] / 2])
    return Points(p.d[keep], p.lon[keep], p.lat[keep], p.ele[keep], p.t[keep])


def shaped(points, cfg):
    out = []
    for a in split_areas(points, cfg):
        c = correct_heights(a, cfg, None)
        s = fit_surface(a, c, cfg)
        out.append((a, c, s, streamline(s, cfg, None, a)))
    return out


def load(work, key):
    return pickle.loads((Path(work) / f'{key}.pkl').read_bytes())


def one(args):
    key, src, work, cfg = args
    pts = crop(load_points(src), key)
    got = shaped(pts, cfg)
    (Path(work) / f'{key}.pkl').write_bytes(pickle.dumps(got))
    return f'{key}: {len(np.unique(pts.d))} descents, {len(got)} areas, cells {sum(int(x[3].mask.sum()) for x in got)}'


def main():
    from concurrent.futures import ProcessPoolExecutor
    points, tracks, descents, work = sys.argv[2:6]
    work = Path(work)
    work.mkdir(parents=True, exist_ok=True)
    hoch = work / 'hochkar.csv'
    hoch.write_text('d,lon,lat,ele,t\n' + ''.join(f'{d},{a:.6f},{b:.6f},{c:.1f},\n' for d, a, b, c in hochkar_rows(tracks, descents)))
    cfg = load_config()['surface']
    with ProcessPoolExecutor(4) as pool:
        print('\n'.join(pool.map(one, [(k, hoch if k == 'hochkar' else Path(points), work, cfg) for k in RESORTS])))


if __name__ == '__main__':
    main()
