"""Drop-one-pass stability and segment lengths of the lab resorts.

    python experiments/segments/stability.py WORK KEY... [--set name=value] [--workers N]

WORK holds the pickles of lab.py. Each area is cut from all its passes, then from a crop around each of up
to 15 passes with and without that pass, all as tools/surface/check.py does (the surface is refitted)."""
import argparse
import json
from pathlib import Path

import numpy as np

from lab import load  # also puts the repo on the path
from tools.surface import check
from tools.tilemath import load_config

SHORT_M = 150.0


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('work', type=Path)
    ap.add_argument('keys', nargs='+')
    ap.add_argument('--set', action='append', default=[], metavar='NAME=VALUE', help='change a surface setting')
    ap.add_argument('--workers', type=int, default=1)
    args = ap.parse_args()
    cfg = load_config()['surface']
    for item in args.set:
        name, value = item.split('=', 1)
        cfg[name] = json.loads(value)
    for key in args.keys:
        deltas, lengths = [], []
        for a, *_ in load(args.work, key):
            _, s, segs, _ = check.chain(a, cfg)
            lengths += [sg.length_m for sg in segs]
            cases = check.area_cases(a, cfg, workers=args.workers, fsegs=check._seg_dicts(a, s, segs, float(a.lat0)))
            deltas += [c['delta'] for c in cases]
        d, lengths = np.array(deltas), np.array(lengths)
        stable = f'{100 * np.mean(d < check.STABLE_DELTA):.1f}% ({int((d < check.STABLE_DELTA).sum())})' if len(d) else 'n/a'
        median = f'{np.median(lengths):.0f} m' if len(lengths) else 'n/a'
        print(f'{key} {" ".join(args.set)}: stable {stable} of {len(d)} segment cases, vanished {int(np.isinf(d).sum())}, '
              f'moved over 5 points {int((d > 0.05).sum())}; {len(lengths)} segments, median {median}, '
              f'{int((lengths < SHORT_M).sum())} under {SHORT_M:.0f} m', flush=True)


if __name__ == '__main__':
    main()
