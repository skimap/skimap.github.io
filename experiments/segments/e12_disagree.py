"""E12: the places where E1, E2, E9 and the shipped cuts disagree about a junction, with random places mixed in.

A place gathers the points within NEAR_M of each other. One question in five is a random spot on a recorded track
away from every method's points. All four E0 resorts are counted, but only the tuning resorts are asked about:
answers go to tuning, so a kept-back place asked about would be spent. The list is for the Studio editor, who
must not be shown the "random" mark: write it outside the repository.

    python experiments/segments/e12_disagree.py WORK RUNS_GEOJSON OUT_JSON
"""
import json
import sys
from pathlib import Path

import numpy as np

import e1_passset
import e2_layers
import e9_next
from draft_places import RESORTS
from lab import load  # also puts the repo on the path
from tools.surface import segments
from tools.surface.area import to_lonlat
from tools.surface.officials import load_runs, read_runs
from tools.tilemath import load_config

NEAR_M = 40.0
METHODS = ('shipped', 'E1', 'E2', 'E9')


def places(a, c, s, sh, cfg, feed, rng):
    """(all places as sets of methods with their spot, random spots) of one area."""
    near = load_runs(feed, a)
    z = np.where(c.reliable, c.z, np.nan)
    args = (a, z, sh.mask, s.x0, s.y0, s.cell, None, near)
    got = {'E1': e1_passset.find(*args), 'E2': e2_layers.find(*args), 'E9': e9_next.find(*args)}
    shipped, _ = segments.cut_segments(a, c, s, sh, cfg, near)
    got['shipped'] = [xy for g in shipped for end, xy in zip(g.ends, g.end_xy) if '-j' in end]
    out = []
    for name in METHODS:
        for p in np.asarray(got[name], float).reshape(-1, 2):
            for place in out:
                if np.hypot(*(p - place['xy'])) <= NEAR_M:
                    place['by'].add(name)
                    break
            else:
                out.append({'xy': p, 'by': {name}})
    free = a.xy[rng.permutation(len(a.xy))]
    spots = np.array([p['xy'] for p in out]).reshape(-1, 2)
    free = [p for p in free[:2000] if not len(spots) or np.hypot(*(spots - p).T).min() > 2 * NEAR_M]
    return out, free


def main():
    work, runs, out = sys.argv[1:4]
    cfg = load_config()['surface']
    feed = read_runs(runs)
    rng = np.random.default_rng(0)
    listed = []
    print('resort       kept back | places | shipped E1 E2 E9 alone say | all four agree | disagree | random added | questions')
    for key, resort in RESORTS.items():
        kept = resort[4] != 'tune'
        total, agree, odd, spare = [], 0, [], []
        for a, c, s, sh in load(work, key):
            got, free = places(a, c, s, sh, cfg, feed, rng)
            total += got

            def spot(xy, by, a=a):
                lon, lat = to_lonlat(a, *xy)
                return {'resort': key, 'lat': round(float(lat), 5), 'lon': round(float(lon), 5),
                        'junction_by': sorted(by)}

            agree += sum(len(p['by']) == len(METHODS) for p in got)
            odd += [spot(p['xy'], p['by']) for p in got if len(p['by']) < len(METHODS)]
            spare += [spot(p, ()) for p in free]
        # one in five of the questions, so one random for every four disputed
        extra = [{**spare[i], 'random': True} for i in rng.choice(len(spare), min(len(spare), round(len(odd) / 4)), False)]
        asked = odd + extra
        if not kept:
            listed += [asked[i] for i in rng.permutation(len(asked))]   # mixed, so place in the list tells nothing
        alone = ' '.join(str(sum(p['by'] == {m} for p in total)) for m in METHODS)
        print(f'{key:12s} {"yes" if kept else "no":9s} | {len(total):6d} | {alone:26s} | {agree:14d} | {len(odd):8d} | '
              f'{len(extra):12d} | {len(asked)}')
    Path(out).write_text(json.dumps(listed, indent=1))
    print(f'{len(listed)} questions written to {out}')


if __name__ == '__main__':
    main()
