"""E13: do the winters ski a segment in the same place?

A segment's winters are grouped, newest first, into blocks of MIN_PASSES passes or more (the rest joins the oldest
block). Each block gets its own principal curve (e10_centre.py) from the segment's line and every pass heading along
it within REACH_M, so a moved line can be seen. The distance is between the newest and the oldest block's curves,
where both reach.

    python experiments/segments/e13_seasons.py POINTS_CSV DESCENTS_JSON
"""
import json
import sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from scipy.spatial import cKDTree

from e10_centre import TURN, along, principal  # also puts the repo on the path
from tools.surface import check
from tools.surface.area import load_points, split_areas, to_lonlat
from tools.surface.passes import read_passes
from tools.tilemath import load_config

MIN_PASSES = 6
REACH_M = 40.0
MOVED_M = 15.0
NEAR_END_M = 10.0


def blocks(season_of, passes):
    """[[pass ids]] newest first."""
    out, now = [], []
    for year in sorted({season_of[d] for d in passes}, reverse=True):
        now += [d for d in passes if season_of[d] == year]
        if len(now) >= MIN_PASSES:
            out.append(now)
            now = []
    if now and out:
        out[-1] += now
    return out


def area(args):
    """(segments, [(median distance, 90th percentile, lon, lat, passes per block, winters per block)])."""
    a, season_of, cfg = args
    c, s, segs, _ = check.chain(a, cfg)
    q = read_passes(a, c)
    tree = cKDTree(q.xy)
    out = []
    for sg in segs:
        if sg.kind == 'hub' or sg.line is None or len(sg.line) < 2:
            continue
        line = along(sg.line)
        k = np.unique(np.concatenate(tree.query_ball_point(line, REACH_M)).astype(int))
        tangent = np.gradient(line, axis=0)
        tangent /= np.maximum(np.hypot(*tangent.T), 1e-9)[:, None]
        cos = (q.heading[k] * tangent[cKDTree(line).query(q.xy[k])[1]]).sum(1)
        k = k[(np.abs(cos) if sg.kind == 'link' else cos) >= TURN]
        # a pass counts when it skis half of the segment beside it
        near = cKDTree(q.xy[k])
        cover = {}
        for hit in near.query_ball_point(line, REACH_M):
            for d in np.unique(q.pass_id[k[hit]]):
                cover[int(d)] = cover.get(int(d), 0) + 1
        passes = [d for d, n in cover.items() if n >= len(line) / 2 and d in season_of]
        got = blocks(season_of, passes)
        if len(got) < 2:
            out.append(None)
            continue
        one, two = (principal(sg.line, q.xy[k[np.isin(q.pass_id[k], b)]]) for b in (got[0], got[-1]))
        d = cKDTree(along(two, 1.0)).query(one)[0]
        # past the other curve's ends there is nothing to compare with
        end = cKDTree(two[[0, -1]]).query(one)[0]
        d = d[(end > NEAR_END_M) | (d < NEAR_END_M)]
        if not len(d):
            out.append(None)
            continue
        lon, lat = to_lonlat(a, *line[len(line) // 2])
        out.append((float(np.median(d)), float(np.percentile(d, 90)), float(lon), float(lat),
                    [len(b) for b in (got[0], got[-1])],
                    [sorted({season_of[d] for d in b}) for b in (got[0], got[-1])]))
    return out


def main():
    points, descents = sys.argv[1:3]
    cfg = load_config()['surface']
    season_of = {x['id']: x['season'] for x in json.loads(open(descents).read()) if x.get('season')}
    areas = split_areas(load_points(points), cfg)
    whole = len(areas)
    # an area that cannot hold two blocks anywhere has nothing to compare, and cutting it only costs time
    areas = [a for a in areas if len(np.unique(a.pass_id)) >= 2 * MIN_PASSES
             and len({season_of.get(int(d)) for d in a.pass_id}) > 1]
    areas.sort(key=lambda a: -len(a.z))
    with ProcessPoolExecutor(2) as pool:
        got = [r for out in pool.map(area, [(a, season_of, cfg) for a in areas]) for r in out]
    two = [r for r in got if r is not None]
    med, high = (np.array([r[k] for r in two]) for k in (0, 1))
    print(f'{len(areas)} of {whole} areas can hold two blocks, {len(got)} segments there, winters {min(season_of.values())} to {max(season_of.values())}')
    print('segments with two blocks | distance median, 90th | median over 15 m | a tenth or more over 15 m')
    print(f'{len(two):24d} | {np.median(med):.1f} m, {np.percentile(med, 90):.1f} m | {int((med > MOVED_M).sum()):16d} | '
          f'{int((high > MOVED_M).sum())}')
    for r in sorted((r for r in two if r[0] > MOVED_M), reverse=True):
        print(f'  moved {r[0]:4.0f} m at {r[3]:.5f},{r[2]:.5f}: passes {r[4]}, winters {r[5][0]} against {r[5][1]}')


if __name__ == '__main__':
    main()
