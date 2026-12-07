import math

import numpy as np

from tools.network import build_network
from tools.rungroups import group_runs

M_LAT = 1 / 111194.9
LAT0, LON0 = 47.2, 12.7


def pt(x, y):
    """Metres east / north of the origin as [lon, lat]."""
    return [LON0 + x * M_LAT / math.cos(math.radians(LAT0)), LAT0 + y * M_LAT]


def run(pid, pts, ref=None, name=None, area='A'):
    return {'type': 'Feature', 'properties': {'id': pid, 'ref': ref, 'name': name, 'area': area,
                                              'difficulty': 'easy'},
            'geometry': {'type': 'LineString', 'coordinates': [pt(*p) for p in pts]}}


def lift(bottom, top):
    return {'name': 'L', 'type': 'chair_lift', 'coords': [pt(*bottom), pt(*top)]}


def net(features, lifts=(), heights=None):
    groups, pg = group_runs(features)
    return build_network(features, groups, pg, list(lifts), heights)


def height_of_y(fn):
    return lambda lon, lat: fn((np.asarray(lat) - LAT0) / M_LAT)


def ski(n):
    return [e for e in n.edges if e.kind == 1]


def test_t_junction_splits_the_line():
    y = run('y', [(0, 0), (400, 0)], ref='1')
    x = run('x', [(200, 20), (200, 300)], ref='2')
    n = net([y, x])
    assert len(ski(n)) == 3 and len(n.nodes) == 4
    degree = np.bincount([v for e in ski(n) for v in (e.a, e.b)])
    assert sorted(degree) == [1, 1, 1, 3]


def test_crossing_lines_split_at_the_crossing():
    n = net([run('a', [(0, 0), (400, 0)], ref='1'), run('b', [(200, -150), (200, 150)], ref='2')])
    assert len(ski(n)) == 4 and len(n.nodes) == 5


def test_end_beyond_join_stays_apart():
    n = net([run('y', [(0, 0), (400, 0)], ref='1'), run('x', [(200, 40), (200, 300)], ref='2')])
    assert len(ski(n)) == 2 and len(n.nodes) == 4


def test_nodes_merge_within_10_m():
    n = net([run('a', [(0, 0), (0, 200)], ref='1'), run('b', [(6, 0), (300, -200)], ref='2')])
    assert len(n.nodes) == 3


def test_lift_ends_join_the_network():
    r = run('a', [(0, 0), (0, 300)], ref='1')
    n = net([r], [lift((300, -500), (0, -25))])
    assert len(n.nodes) == 3
    [le] = [e for e in n.edges if e.kind == 0]
    assert le.run == 0
    assert n.nodes[le.b][1] < LAT0 + 1e-4 and n.nodes[le.a][0] > LON0  # bottom (east) -> top
    [se] = ski(n)
    assert le.b in (se.a, se.b)


def test_direction_follows_heights_not_drawing():
    n = net([run('a', [(0, 0), (0, 300)], ref='1')], heights=height_of_y(lambda y: 700 + y))
    [e] = ski(n)
    assert not e.flat
    assert n.nodes[e.a][1] > n.nodes[e.b][1]  # drawn south to north, but the ground falls southward


def test_flat_edge_goes_both_ways():
    n = net([run('a', [(0, 0), (0, 300)], ref='1')], heights=height_of_y(lambda y: 1000 - y / 150))
    es = ski(n)
    assert len(es) == 2 and all(e.flat for e in es)
    assert (es[0].a, es[0].b) == (es[1].b, es[1].a)


def test_without_heights_drawing_direction():
    n = net([run('a', [(0, 0), (0, 300)], ref='1')], heights=None)
    [e] = ski(n)
    assert n.nodes[e.a][1] < n.nodes[e.b][1]


def test_overlap_keeps_the_bigger_run():
    big = run('big', [(0, 0), (1500, 0)], ref='18')
    small = run('small', [(500, 400), (550, 100), (600, 8), (800, 8), (850, 100), (900, 400)], ref='5')
    # 5 hugs 18 from x=600 to 800, then leaves
    groups, pg = group_runs([big, small])
    n = build_network([big, small], groups, pg, [], None)
    g18 = next(g.index for g in groups if g.ref == '18')
    g5 = next(g.index for g in groups if g.ref == '5')
    shared = [e for e in ski(n) if len(e.spans) > 1]
    assert len(shared) == 1
    e = shared[0]
    assert e.run == g18 and [s.piece for s in e.spans] == ['big', 'small']
    assert all(abs(c[1] - LAT0) < 1e-9 for c in e.coords)
    assert 190 < e.spans[0].d1 - e.spans[0].d0 < 215
    assert 190 < e.spans[1].d1 - e.spans[1].d0 < 230
    own = [e for e in ski(n) if e.run == g5]
    assert len(own) == 2 and all(len(e.spans) == 1 for e in own)


def test_short_overlap_is_not_merged():
    big = run('big', [(0, 0), (1500, 0)], ref='18')
    small = run('small', [(700, 400), (710, 100), (720, 8), (750, 8), (760, 100), (770, 400)], ref='5')
    n = net([big, small])
    assert all(len(e.spans) == 1 for e in ski(n))


def test_parallel_ways_of_one_run_merge():
    a = run('a', [(0, 0), (300, 0)], ref='7')
    b = run('b', [(0, 10), (300, 10)], ref='7')
    n = net([a, b])
    [e] = ski(n)
    assert sorted(s.piece for s in e.spans) == ['a', 'b']


def ring(pid, r, gap_m):
    n = 60
    pts = [(r * math.cos(2 * math.pi * i / n + 0.1), r * math.sin(2 * math.pi * i / n + 0.1)) for i in range(n + 1)]
    pts[-1] = (pts[0][0] + gap_m, pts[0][1])
    return run(pid, pts, ref='9')


def test_closed_loop_run_is_kept_as_two_edges():
    n = net([ring('r', 48, 5)])
    es = ski(n)
    assert len(es) == 2
    assert es[0].spans[0].d0 == 0 and abs(es[0].spans[0].d1 - es[1].spans[0].d0) < 1e-6
    total = es[1].spans[0].d1
    assert 295 < total < 310 and abs(es[0].spans[0].d1 - total / 2) < 1


def test_tiny_loop_is_dropped():
    assert ski(net([ring('r', 1.3, 1)])) == []
