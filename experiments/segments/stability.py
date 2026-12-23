"""Drop-one-pass stability and segment lengths of the lab resorts.

    python experiments/segments/stability.py WORK KEY... [--set name=value] [--workers N]

WORK holds the pickles of lab.py. Each area is cut from all its passes, then from a crop around each of up
to 15 passes with and without that pass, all as tools/surface/check.py does (the surface is refitted).
cut_penalty counts only with --set best_cuts=true. --keep votes on the cuts and gives each run without
a pass the cuts of the run with it, which then need only vote_keep of the rounds."""
import argparse
from pathlib import Path

import numpy as np

from lab import load  # also puts the repo on the path
from tools.surface import check, segments
from tools.surface.area import to_lonlat
from tools.tilemath import load_config

SHORT_M = 150.0
SAME_LINE_M = 30.0  # a kept cut this far from a stretch's line lies on it

# of the run going on: cuts to keep and cuts made (world metres), its area, the stretch being cut
keep = {'kept': [], 'made': [], 'area': None, 'ref_lat': 0.0, 'line': None, 'matched': 0, 'saved': 0}


def keep_cuts():
    """Wraps the cutting so that it writes down where it cuts and reads keep['kept']. A cut is matched to
    the bin of a new stretch by where it falls along that stretch's line."""
    cut_segments, stretch_cuts, cuts = check.cut_segments, segments._stretch_cuts, segments._cuts

    def of_area(a, *args, **kw):
        keep['area'] = a
        return cut_segments(a, *args, **kw)

    def of_stretch(q, s, sh, rr, cc, cpos, total, length_all, line_of, top, cfg, key):
        line = line_of(0.0, total)
        if np.hypot(*(line[-1] - top)) < np.hypot(*(line[0] - top)):
            line = line[::-1]
        arc = np.r_[0.0, np.cumsum(np.hypot(*np.diff(line, axis=0).T))]
        d = np.linspace(0.0, arc[-1], int(arc[-1]) + 2)
        xy = np.stack([np.interp(d, arc, line[:, k]) for k in (0, 1)], axis=1)
        w = check._world(*to_lonlat(keep['area'], xy[:, 0], xy[:, 1]), keep['ref_lat'])
        keep['line'] = w, d * (length_all / max(arc[-1], 1e-9))
        return stretch_cuts(q, s, sh, rr, cc, cpos, total, length_all, line_of, top, cfg, key)

    def of_bins(steep, tilt, weight, cfg, length_m, votes=None, seed=0):
        w, d = keep['line']
        kept = []
        for p in keep['kept']:
            far = np.hypot(*(w - p).T)
            if far.min() <= SAME_LINE_M:
                kept.append(int(round(d[far.argmin()] / cfg['bin_m'])))
        got = cuts(steep, tilt, weight, cfg, length_m, votes, seed, kept)
        keep['matched'] += len(kept)
        if kept:
            keep['saved'] += len(set(got) - set(cuts(steep, tilt, weight, cfg, length_m, votes, seed)))
        keep['made'] += [w[np.searchsorted(d, min(b * cfg['bin_m'], d[-1]))] for b in got]
        return got

    check.cut_segments, segments._stretch_cuts, segments._cuts = of_area, of_stretch, of_bins


def keeping_drop_case(args):
    """check._drop_case, the run without the pass keeping the cuts of the run with it."""
    pts, drop, cfg, dem, ref_lat, runs, lifts = args
    keep.update(kept=[], made=[], ref_lat=ref_lat)
    base = check._segments(pts, cfg, dem, ref_lat, runs, lifts)
    if not base:
        return []
    keep.update(kept=keep['made'], made=[])
    on = pts.d != drop
    after = check._segments(check.Points(pts.d[on], pts.lon[on], pts.lat[on], pts.ele[on], pts.t[on]),
                            cfg, dem, ref_lat, runs, lifts)
    dp = pts.d == drop
    return check._compare(base, after, check._world(pts.lon[dp], pts.lat[dp], ref_lat), cfg, *check._FULL)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('work', type=Path)
    ap.add_argument('keys', nargs='+')
    ap.add_argument('--set', action='append', default=[], metavar='NAME=VALUE', help='change a surface setting')
    ap.add_argument('--workers', type=int, default=1)
    ap.add_argument('--keep', action='store_true', help='vote, and keep the cuts when a pass is left out')
    args = ap.parse_args()
    cfg = load_config()['surface']
    cfg = check.override(cfg, args.set)
    if args.keep:
        cfg = dict(cfg, vote=True)
        keep_cuts()
    for key in args.keys:
        deltas, lengths = [], []
        for a, *_ in load(args.work, key):
            keep.update(kept=[], made=[], ref_lat=float(a.lat0))
            _, s, segs, _ = check.chain(a, cfg)
            lengths += [sg.length_m for sg in segs]
            if args.keep:
                check._drop_case = keeping_drop_case
            cases = check.area_cases(a, cfg, workers=args.workers, fsegs=check._seg_dicts(a, s, segs, float(a.lat0)))
            deltas += [c['delta'] for c in cases]
        d, lengths = np.array(deltas), np.array(lengths)
        stable = f'{100 * np.mean(d < check.STABLE_DELTA):.1f}% ({int((d < check.STABLE_DELTA).sum())})' if len(d) else 'n/a'
        median = f'{np.median(lengths):.0f} m' if len(lengths) else 'n/a'
        print(f'{key} {" ".join(args.set)}: stable {stable} of {len(d)} segment cases, vanished {int(np.isinf(d).sum())}, '
              f'moved over 5 points {int((d > 0.05).sum())}; {len(lengths)} segments, median {median}, '
              f'{int((lengths < SHORT_M).sum())} under {SHORT_M:.0f} m', flush=True)
        if args.keep:  # counted in this process only
            print(f'{key}: kept cuts matched {keep["matched"]}, cuts that stayed thanks to it {keep["saved"]}')


if __name__ == '__main__':
    main()
