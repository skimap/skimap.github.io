import json
import math
from pathlib import Path

from tools.routes import build_routes, typical_grade

M_LAT = 1 / 111194.9  # degrees of latitude per metre
LAT0, LON0 = 47.2, 12.7


def dlon(m, lat=LAT0):
    return m * M_LAT / math.cos(math.radians(lat))


def north(m):
    return LAT0 + m * M_LAT


def lift(name, kind, bottom, top):
    return {'type': 'Feature', 'properties': {'name': name, 'liftType': kind, 'id': name},
            'geometry': {'type': 'LineString', 'coordinates': [list(bottom), list(top)]}}


def make(tmp_path, lifts, descents):
    """descents: [(id, dur, max, avg, [(lon, lat), ...][, prof])] -> build_routes output as a dict."""
    csv = ['d,lon,lat,ele,t']
    meta = []
    for d, dur, mx, avg, pts, *prof in descents:
        csv += [f'{d},{lon},{lat},1500,{i}' for i, (lon, lat) in enumerate(pts)]
        m = {'id': d, 'max': mx, 'avg': avg}
        if prof:
            m['prof'] = prof[0]
        if dur is not None:
            m['dur'] = dur
        meta.append(m)
    (tmp_path / 'points.csv').write_text('\n'.join(csv) + '\n')
    (tmp_path / 'descents.json').write_text(json.dumps(meta))
    (tmp_path / 'lifts.geojson').write_text(json.dumps({'type': 'FeatureCollection', 'features': lifts}))
    out = build_routes(tmp_path / 'points.csv', tmp_path / 'descents.json', tmp_path / 'lifts.geojson',
                       tmp_path / 'routes.json')
    assert out == tmp_path / 'routes.json'
    return json.loads(out.read_text())


def edges_of(r, kind):
    ids = r['ids']
    return [(ids[e[0]], ids[e[1]], *e[3:]) for e in r['edges'] if e[2] == kind]


def two_lifts():
    # L0 bottom at the origin, 1000 m north to its top; L1 starts 3 km east, also 1000 m long
    far = dlon(3000)
    return [lift('A', 'gondola', (LON0, LAT0), (LON0, north(1000))),
            lift('B', 'chair_lift', (LON0 + far, LAT0), (LON0 + far, north(1000)))]


def test_descent_snaps_to_lift_top_and_bottom_within_150_m(tmp_path):
    far = dlon(3000)
    start = (LON0 + dlon(120), north(1000))        # 120 m from L0 top
    end = (LON0 + far - dlon(80), LAT0)            # 80 m from L1 bottom
    r = make(tmp_path, two_lifts(), [(0, 300, 30.0, 20.0, [start, (LON0 + far / 2, north(500)), end])])
    ski = edges_of(r, 1)
    assert len(ski) == 1 and ski[0][:2] == ('L0t', 'L1b')
    assert r['ids'][:4] == ['L0b', 'L0t', 'L1b', 'L1t'] and not any(i.startswith('N') for i in r['ids'])


def test_far_descent_ends_cluster_into_nodes(tmp_path):
    lifts = two_lifts()
    far = dlon(1500)
    a, b = (LON0 + far, north(2000)), (LON0 + far + dlon(100), north(2000))   # 400+ m from any lift end
    s = (LON0 + dlon(1500), north(3500))
    r = make(tmp_path, lifts, [(0, 300, 30.0, 20.0, [s, a]), (1, 320, 30.0, 20.0, [s, b])])
    names = [i for i in r['ids'] if i.startswith('N')]
    assert names == ['N0', 'N1']  # one start cluster, one end cluster
    end_node = r['nodes'][r['ids'].index('N1')]
    assert abs(end_node[0] - (a[0] + b[0]) / 2) < 1e-5
    assert len(edges_of(r, 1)) == 1 and edges_of(r, 1)[0][5] == 2


def test_lift_edge_bottom_to_top_with_type_speed(tmp_path):
    f = lambda n, t, m, x: lift(n, t, (LON0 + dlon(x), LAT0), (LON0 + dlon(x), north(m)))
    lifts = [f('chair', 'chair_lift', 1150, 0), f('gond', 'gondola', 1000, 5000),
             f('odd', 'moving_walkway', 1000, 10000)]
    lifts.append({'type': 'Feature', 'properties': {'name': 'x'}, 'geometry': None})
    lifts.append({'type': 'Feature', 'properties': {'name': 'm'},
                  'geometry': {'type': 'MultiLineString', 'coordinates': [[[LON0, LAT0], [LON0, LAT0 + 1]]]}})
    r = make(tmp_path, lifts, [])
    lifts_e = {e[7]: e for e in r['edges'] if e[2] == 0}
    assert lifts_e['chair'][3] == 560 and lifts_e['gond'][3] == 260 and lifts_e['odd'][3] == 60 + 400
    chair = lifts_e['chair']
    assert (r['ids'][chair[0]], r['ids'][chair[1]]) == ('L0b', 'L0t')
    assert chair[4:7] == [None, None, 0]
    assert r['geoms'][chair[8]] == [[LON0, LAT0], [LON0, round(north(1150), 5)]]
    assert len(lifts_e) == 3 and len(r['nodes']) == 6


def test_ski_edges_aggregate_by_median(tmp_path):
    far = dlon(3000)
    top, bot = (LON0, north(1000)), (LON0 + far, LAT0)
    mid = lambda dy: (LON0 + far / 2, north(500) + dy * M_LAT * 1000)
    descents = [(0, 300, 20.0, 10.0, [top, mid(0), bot]),
                (1, 360, 40.0, 14.0, [top, mid(1), bot]),
                (2, 900, 60.0, 30.0, [top, mid(2), bot])]
    r = make(tmp_path, two_lifts(), descents)
    (e,) = [e for e in r['edges'] if e[2] == 1]
    assert e[3:8] == [360, 40.0, 14.0, 3, None]
    assert r['geoms'][e[8]][1] == [round(mid(1)[0], 5), round(mid(1)[1], 5)]


def test_walk_edges_join_nodes_within_150_m(tmp_path):
    lifts = [lift('A', 'chair_lift', (LON0, LAT0), (LON0, north(1000))),
             lift('B', 'chair_lift', (LON0 + dlon(100), LAT0), (LON0 + dlon(100), north(2000)))]
    r = make(tmp_path, lifts, [])
    walks = edges_of(r, 2)
    assert ('L0b', 'L1b', 100, None, None, 0, None, -1, None) in walks
    assert ('L1b', 'L0b', 100, None, None, 0, None, -1, None) in walks
    assert len(walks) == 2


def test_descent_ending_where_it_started_is_dropped(tmp_path):
    a = (LON0 + dlon(1500), north(2000))  # nowhere near a lift: start and end share one cluster
    r = make(tmp_path, two_lifts(), [(0, 300, 30.0, 20.0, [a, (LON0 + dlon(1900), north(2000)), (a[0] + dlon(60), a[1])])])
    assert edges_of(r, 1) == [] and [i for i in r['ids'] if i[0] == 'N'] == ['N0']


def test_descent_without_duration_is_skipped(tmp_path):
    far = dlon(3000)
    pts = [(LON0, north(1000)), (LON0 + far, LAT0)]
    r = make(tmp_path, two_lifts(), [(0, None, 30.0, 20.0, pts), (1, 0, 30.0, 20.0, pts),
                                     (2, 300, 30.0, 20.0, pts[:1])])
    assert edges_of(r, 1) == []


def test_format_is_compact_and_consistent(tmp_path):
    far = dlon(3000)
    r = make(tmp_path, two_lifts(), [(0, 300, 30.0, 20.0, [(LON0, north(1000)), (LON0 + far, LAT0)])])
    assert r['format'] == 1 and len(r['ids']) == len(r['nodes'])
    assert all(len(e) == 10 and 0 <= e[0] < len(r['nodes']) for e in r['edges'])
    assert all(isinstance(e[3], int) for e in r['edges'])
    assert all(len(str(c).split('.')[-1]) <= 5 for g in r['geoms'] for p in g for c in p)


def slope(*parts, step=10):
    """A descent profile [[dist m, ele m, class], ...] from (length m, grade %) parts, a point every step m."""
    prof, d, ele = [[0, 2000.0, 1]], 0, 2000.0
    for length, grade in parts:
        for _ in range(length // step):
            d += step
            ele -= step * grade / 100
            prof.append([d, round(ele, 1), -1 if grade < 0 else 1])
    return prof


def test_typical_grade_of_an_even_slope_is_its_grade():
    assert typical_grade(slope((600, 30))) == 30.0


def test_typical_grade_ignores_a_short_steep_pitch():
    assert typical_grade(slope((300, 20), (30, 60), (300, 20))) == 20.0


def test_typical_grade_is_the_80th_percentile_by_length():
    # 70 % of the run at 10 %, 30 % at 30 %: four fifths of it is no steeper than 30 %, not 10 %
    assert typical_grade(slope((700, 10), (300, 30))) == 30.0
    assert typical_grade(slope((900, 10), (100, 30))) == 10.0


def test_typical_grade_counts_climbs_as_flat():
    assert typical_grade(slope((100, 20), (900, -5))) == 0.0


def test_typical_grade_of_a_short_or_missing_profile():
    assert typical_grade(slope((30, 25))) == 25.0
    assert typical_grade([]) is None and typical_grade(None) is None


def test_ski_edges_carry_the_median_typical_grade(tmp_path):
    far = dlon(3000)
    top, bot = (LON0, north(1000)), (LON0 + far, LAT0)
    descents = [(0, 300, 60.0, 10.0, [top, bot], slope((600, 18))),
                (1, 360, 70.0, 14.0, [top, bot], slope((600, 22))),
                (2, 900, 80.0, 30.0, [top, bot], slope((600, 35))),
                (3, 400, 90.0, 20.0, [top, bot])]
    r = make(tmp_path, two_lifts(), descents)
    (e,) = [e for e in r['edges'] if e[2] == 1]
    assert e[9] == 22.0
    assert all(e[9] is None for e in r['edges'] if e[2] != 1)
