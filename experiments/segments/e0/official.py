"""Official runs and lifts near the four resorts, for draft_places.py:

    python official.py RUNS_GEOJSON LIFTS_GEOJSON OSM_JSON      (both from OpenSkiMap)
"""
import json
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))
from tools.geojson_stream import iter_features  # noqa: E402

CENTRES = [(47.717, 14.918), (47.09, 14.07), (47.20, 12.69), (46.57, 13.27)]


def near(c):
    return any(math.hypot((p[1] - la) * 111, (p[0] - lo) * 76) < 9 for p in c[::5] + c[-1:] for la, lo in CENTRES)


def lines(path):
    with open(path, 'rb') as f:
        for v in iter_features(f):
            if v['geometry']['type'] == 'LineString':
                yield v['properties'], [c[:2] for c in v['geometry']['coordinates']]


def main():
    runs, lifts, out = sys.argv[1:4]
    got = {'runs': [{'name': p.get('name') or p.get('ref'), 'diff': p.get('difficulty'), 'c': c}
                    for p, c in lines(runs) if 'downhill' in (p.get('uses') or []) and near(c)],
           'lifts': [{'name': p.get('name'), 'near': True, 'c': c}
                     for p, c in lines(lifts) if p.get('status') in (None, 'operating') and near(c)]}
    Path(out).write_text(json.dumps(got, ensure_ascii=False))
    print(len(got['runs']), 'runs,', len(got['lifts']), 'lifts')


if __name__ == '__main__':
    main()
