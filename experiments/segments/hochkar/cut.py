"""Cut Hochkar with the code of the checkout this is run from, for picture.py.

    PYTHONPATH=CHECKOUT python experiments/segments/hochkar/cut.py HOCHKAR_CSV RUNS_GEOJSON LIFTS_GEOJSON OUT_JSON

HOCHKAR_CSV comes from `lab.py prepare`: the passes rebuilt from the public map files. OUT_JSON holds the
segments (GeoJSON features with their numbers) and the passes, so a before and an after differ by the method only."""
import inspect
import json
import sys
from dataclasses import replace
from pathlib import Path

import numpy as np

from tools.surface import export
from tools.surface.area import load_points, split_areas, to_lonlat
from tools.surface.correct import correct_heights
from tools.surface.divide import divide, read_lifts
from tools.surface.grid import fit_surface
from tools.surface.officials import load_runs, match_segments, read_runs
from tools.surface.segments import cut_segments
from tools.surface.shape import streamline
from tools.tilemath import load_config


def main():
    points, runs, lifts, out = sys.argv[1:5]
    cfg = load_config()['surface']
    all_runs = read_runs(runs)
    surface_lifts = read_lifts(Path(lifts)) if cfg.get('divide') or cfg.get('lift_splits') else []
    feats, arrows, lines = [], [], []
    for a in split_areas(load_points(Path(points)), cfg):
        c = correct_heights(a, cfg, None)
        s = fit_surface(a, c, cfg)
        sh = streamline(s, cfg, None, a)
        rl = load_runs(all_runs, a)
        sh = replace(sh, mask=divide(a, c, s, sh, rl, surface_lifts, cfg).mask)
        more = {'official': rl} if 'official' in inspect.signature(cut_segments).parameters else {}
        segs, labels = cut_segments(a, c, s, sh, cfg, **more)
        stats = export.segment_stats(a, segs, match_segments(segs, labels, s, rl, cfg))
        for f in export.segment_features(a, segs, labels, sh):
            f['properties'] = {'id': f['properties']['id'], **stats[f['properties']['id']]}
            feats.append(f)
        if hasattr(export, 'arrow_features'):
            arrows += export.arrow_features(a, segs, labels, sh)
        lon, lat = to_lonlat(a, a.xy[:, 0], a.xy[:, 1])
        for d in np.unique(a.pass_id):
            m = a.pass_id == d
            lines.append([[round(float(x), 6), round(float(y), 6)] for x, y in zip(lon[m], lat[m])])
    Path(out).write_text(json.dumps({'segments': feats, 'arrows': arrows, 'passes': lines}))
    n = [f['properties'] for f in feats]
    print(f'{len(n)} segments, median {np.median([p["len"] for p in n]):.0f} m, under 150 m {sum(p["len"] < 150 for p in n)}, '
          f'1-2 passes {sum(p["passes"] <= 2 for p in n)}')


if __name__ == '__main__':
    main()
