import json
import math
from pathlib import Path

import pytest

from tests.test_surface_profiles import _area, _line, _shaped
from tools.routes import build_routes, typical_grade
from tools.surface.profiles import run_profiles

M_LAT = 1 / 111194.9  # degrees of latitude per metre
LAT0, LON0 = 47.2, 12.7
SKI, LIFT, WALK = 1, 0, 2


def pt(x, y):
    """Metres east / north of the origin as [lon, lat]."""
    return [LON0 + x * M_LAT / math.cos(math.radians(LAT0)), LAT0 + y * M_LAT]


def lift(name, kind, bottom, top):
    return {'type': 'Feature', 'properties': {'name': name, 'liftType': kind, 'id': name},
            'geometry': {'type': 'LineString', 'coordinates': [pt(*bottom), pt(*top)]}}


def run(pid, pts, ref=None, name=None, difficulty='easy'):
    return {'type': 'Feature', 'properties': {'id': pid, 'ref': ref, 'name': name, 'area': 'A',
                                              'difficulty': difficulty},
            'geometry': {'type': 'LineString', 'coordinates': [pt(*p) for p in pts]}}


def make(tmp_path, lifts=(), runs=(), descents=(), profiles=None, heights=None):
    """descents: [(id, dur, [(x, y), ...][, prof])] -> build_routes output as a dict."""
    csv = ['d,lon,lat,ele,t']
    meta = []
    for d, dur, pts, *prof in descents:
        csv += [f'{d},{pt(*p)[0]},{pt(*p)[1]},1500,{i}' for i, p in enumerate(pts)]
        m = {'id': d, 'dur': dur}
        if prof:
            m['prof'] = prof[0]
        meta.append(m)
    (tmp_path / 'points.csv').write_text('\n'.join(csv) + '\n')
    (tmp_path / 'descents.json').write_text(json.dumps(meta))
    (tmp_path / 'lifts.geojson').write_text(json.dumps({'type': 'FeatureCollection', 'features': list(lifts)}))
    (tmp_path / 'runs.geojson').write_text(json.dumps({'type': 'FeatureCollection', 'features': list(runs)}))
    prof_path = None
    if profiles is not None:
        prof_path = tmp_path / 'run_profiles.json'
        prof_path.write_text(json.dumps(profiles))
    out = build_routes(tmp_path / 'points.csv', tmp_path / 'descents.json', tmp_path / 'lifts.geojson',
                       tmp_path / 'runs.geojson', prof_path, tmp_path / 'routes.json', heights)
    assert out == tmp_path / 'routes.json'
    return json.loads(out.read_text())


def of_kind(r, kind):
    return [e for e in r['edges'] if e[2] == kind]


def plane(percent):
    """Heights falling `percent` per metre north."""
    return lambda lon, lat: 2000 - (lat - LAT0) / M_LAT * percent / 100


def test_format_2_shape(tmp_path):
    r = make(tmp_path, [lift('A', 'gondola', (-1000, 0), (0, 660))],
             [run('r', [(50.123, 600.456), (50.3, 0.7)], ref='1')])
    assert r['format'] == 2 and 'ids' not in r
    assert all(len(e) in {WALK: (8,), LIFT: (9,), SKI: (9, 12)}[e[2]] and 0 <= e[0] < len(r['nodes']) and 0 <= e[1] < len(r['nodes']) for e in r['edges'])
    assert all(isinstance(e[3], int) for e in r['edges'])
    assert all(len(str(c).split('.')[-1]) <= 5 for g in r['geoms'] for p in g for c in p)
    assert all(len(str(c).split('.')[-1]) <= 5 for p in r['nodes'] for c in p)
    assert {e[2] for e in r['edges']} == {LIFT, SKI, WALK}


def test_ski_edge_time_from_speed_model(tmp_path):
    track = [(0, 600), (0, 0)]
    descents = [(i, 60, track, slope((600, 20))) for i in range(25)]  # 600 m in 60 s at 20 %: 10 m/s
    r = make(tmp_path, [], [run('r', [(0, 600), (0, 0)])], descents, profiles={'r': [20.0] * 61})
    (e,) = of_kind(r, SKI)
    assert e[3] == 60 and e[4] == 20.0 and e[5] == 0


def test_a_rise_on_an_edge_takes_longer(tmp_path):
    track = [(0, 600), (0, 0)]
    descents = [(i, 60, track, slope((600, 20))) for i in range(25)]  # 10 m/s at 20 %
    profile = [20.0] * 30 + [-10.0] * 10 + [20.0] * 21  # 100 m climbing at 10 %
    r = make(tmp_path, [], [run('r', [(0, 600), (0, 0)])], descents, profiles={'r': profile})
    (e,) = of_kind(r, SKI)
    assert e[3] == 110 and e[4] == 20.0  # 60 s and 5 s per metre climbed


def test_runs_table_labels_and_lifts(tmp_path):
    r = make(tmp_path, [lift('Lift A', 'chair_lift', (-1000, 0), (0, 600))],
             [run('r', [(50, 600), (50, 0)], ref='18', name='Märchenwald', difficulty='intermediate')])
    (ski,) = of_kind(r, SKI)
    (lf,) = of_kind(r, LIFT)
    assert r['runs'][ski[6]] == ['18 · Märchenwald', 1]
    assert r['runs'][lf[6]] == ['Lift A', None]
    assert len(r['runs']) == 2
    walks = of_kind(r, WALK)
    assert walks and all(w[6] == -1 for w in walks)


def test_a_lift_that_links_two_slopes_is_marked_as_taking_people_back(tmp_path):
    link = lift('Link', 'chair_lift', (0, 0), (0, 600))
    link['properties']['back'] = True
    r = make(tmp_path, [link, lift('Up', 'chair_lift', (0, 0), (600, 0)), lift('Cabin', 'gondola', (0, 0), (-600, 0))])
    assert r['runs'] == [['Link', None, 1], ['Up', None], ['Cabin', None, 1]]


def test_lift_end_beyond_join_reached_by_walk(tmp_path):
    r = make(tmp_path, [lift('A', 'chair_lift', (-1000, 0), (0, 600))], [run('r', [(50, 600), (50, 0)])])
    walks = of_kind(r, WALK)
    assert len(walks) == 2 and [w[3] for w in walks] == [50, 50]
    assert (walks[0][0], walks[0][1]) == (walks[1][1], walks[1][0])


def test_unrecorded_resort_routes_blue_on_estimates(tmp_path):
    r = make(tmp_path, [], [run('r', [(0, 600), (0, 0)])], heights=plane(-12))  # rises 12 % going north
    (e,) = of_kind(r, SKI)
    assert e[4] == 12.0 and e[5] == 1 and e[3] == 100  # 600 m at the 6 m/s fallback


def test_dem_failure_falls_back_to_signs(tmp_path, capsys):
    def boom(lon, lat):
        raise OSError('tile server down')
    r = make(tmp_path, [], [run('r', [(0, 600), (0, 0)], difficulty='advanced')], heights=boom)
    (e,) = of_kind(r, SKI)
    assert e[4] == 40.1 and e[5] == 1
    assert 'terrain model' in capsys.readouterr().err


def test_walks_skip_pairs_a_ski_edge_joins(tmp_path):
    r = make(tmp_path, [], [run('r', [(0, 100), (0, 0)])])  # ends 100 m apart, joined by the run
    assert len(of_kind(r, SKI)) == 1 and of_kind(r, WALK) == []


def test_no_walk_between_nodes_of_one_run(tmp_path):
    # a run cut in two by a crossing run: A, B, C are 70 m apart along it; A-C would be an uphill shortcut
    main = run('m', [(0, 140), (0, 0)], ref='M')
    cross = run('c', [(-20, 70), (20, 70)], ref='C')
    r = make(tmp_path, [], [main, cross])
    a = [n for n, p in enumerate(r['nodes']) if abs(p[1] - pt(0, 140)[1]) < 1e-4][0]
    c = [n for n, p in enumerate(r['nodes']) if abs(p[1] - pt(0, 0)[1]) < 1e-4][0]
    assert not [w for w in of_kind(r, WALK) if {w[0], w[1]} == {a, c}]


def test_walk_between_different_runs(tmp_path):
    r = make(tmp_path, [], [run('x', [(0, 600), (0, 0)], ref='X'), run('y', [(80, 600), (80, 0)], ref='Y')])
    ends = {(w[0], w[1]) for w in of_kind(r, WALK)}
    assert len(ends) == 4 and all((b, a) in ends for a, b in ends)


def test_passes_break_ties_between_equal_runs(tmp_path):
    # two parallel runs of equal length 10 m apart; the one skied (22 m from A, 12 m from B) keeps the stretch
    a = run('a', [(0, 600), (0, 0)], ref='A1')
    b = run('b', [(10, 600), (10, 0)], ref='B1')
    r = make(tmp_path, [], [a, b], [(0, 60, [(22, 600), (22, 0)])])
    labels = {r['runs'][e[6]][0] for e in of_kind(r, SKI)}
    assert labels == {'B1'}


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


def test_measured_edge_typ_is_in_percent(tmp_path):
    """A shaped surface with 20 % steepness (a fraction, 0.2) ends as typ 20.0 on the routes edge."""
    a = _area()
    sh = _shaped()
    sh.steep[:] = 0.2
    coords = _line(a, 3.0, 55.0)
    feat = {'type': 'Feature', 'properties': {'id': 'r', 'ref': '1', 'name': None, 'area': 'A',
                                              'difficulty': 'easy'},
            'geometry': {'type': 'LineString', 'coordinates': coords}}
    profiles = run_profiles(a, sh, [feat])
    assert all(v == 20.0 for v in profiles['r'])
    (tmp_path / 'points.csv').write_text('d,lon,lat,ele,t\n')
    (tmp_path / 'descents.json').write_text('[]')
    (tmp_path / 'lifts.geojson').write_text(json.dumps({'type': 'FeatureCollection', 'features': []}))
    (tmp_path / 'runs.geojson').write_text(json.dumps({'type': 'FeatureCollection', 'features': [feat]}))
    (tmp_path / 'run_profiles.json').write_text(json.dumps(profiles))
    out = build_routes(tmp_path / 'points.csv', tmp_path / 'descents.json', tmp_path / 'lifts.geojson',
                       tmp_path / 'runs.geojson', tmp_path / 'run_profiles.json', tmp_path / 'routes.json')
    (e,) = of_kind(json.loads(out.read_text()), SKI)
    assert e[4] == 20.0 and e[5] == 0


GOLDEN_ROUTES = (
    '{"format":2,"nodes":[[12.7,47.2027],[12.70066,47.2],[12.70265,47.2045],[12.69603,47.2]],'
    '"runs":[["1 \\u00b7 Hang",1],["2",0],["A",null,1],["B",null]],'
    '"edges":[[0,1,1,56,25.1,1,0,0,[0]],[2,0,1,49,0.0,1,1,1,[1]],[3,0,0,145,null,0,2,2,[2]],[0,2,0,183,null,0,3,3,[3]]],'
    '"geoms":[[[12.7,47.2027],[12.70132,47.20135],[12.70066,47.2]],'
    '[[12.70265,47.2045],[12.70132,47.20315],[12.7,47.2027]],'
    '[[12.69603,47.2],[12.7,47.2027]],[[12.7,47.2027],[12.70265,47.2045]]],'
    '"z":[null,null,null,null],"lines":["r1","r2","A","B"]}')


def test_routes_json_bytes(tmp_path):
    """The bytes of a whole small file: a change here changes every published route file."""
    make(tmp_path, [lift('A', 'gondola', (-300, 0), (0, 300)), lift('B', 'chair_lift', (0, 300), (200, 500))],
         [run('r1', [(0, 300), (100, 150), (50, 0)], ref='1', name='Hang', difficulty='intermediate'),
          run('r2', [(200, 500), (100, 350), (0, 300)], ref='2', difficulty='easy')],
         descents=[('d1', 60, [(0, 300), (100, 150), (50, 0)])])
    assert (tmp_path / 'routes.json').read_text() == GOLDEN_ROUTES


def _kreuz(lon, lat, n, step=0.00231):
    """n winding slopes side by side, each crossed by traverses; every coordinate is on the half: its sixth decimal is 5."""
    def half(v):
        return round(math.floor(v * 1e5) / 1e5 + 5e-6, 6)

    lines = [[[half(lon + i * step + 0.0004 * math.sin(j * 1.7 + i)), half(lat - j * 0.00031)] for j in range(30)] for i in range(n)]
    lines += [[[half(lon - 0.001), half(lat - 0.0013 * (t + 1))], [half(lon + n * step), half(lat - 0.0013 * (t + 1) - 0.0009)]] for t in range(5)]
    runs = [run(f'{lon}-{i}', [], name=f'{lon}/{i}') for i in range(len(lines))]
    for r, line in zip(runs, lines):
        r['geometry']['coordinates'] = line
    return runs


def _slopes(tmp_path, runs):
    r = make(tmp_path, runs=runs)
    return {json.dumps(r['geoms'][e[7]]) for e in r['edges'] if e[2] == 1}


def test_a_slope_added_elsewhere_moves_no_other_slope(tmp_path):
    """Every build used to move a few points by a metre: a coordinate on the half between two five-decimal
    values fell to either side, and the plane was laid at the mean of all the runs."""
    here = _kreuz(12.68, 47.2, 60)
    alone = _slopes(tmp_path, here)
    assert len(alone) > 100
    for away in (_kreuz(10.14, 46.54, 5), _kreuz(20.05, 49.12, 40), _kreuz(12.9, 47.21, 1)):
        assert alone - _slopes(tmp_path, here + away) == set()


def test_a_coordinate_on_the_half_rounds_by_its_own_digits():
    from tools.routes import _round
    for v in (14.068155, 47.084995, 11.660375, -111.670775):
        noisy = [[v + d, v - d] for d in (0.0, 3e-13, 2e-12)]
        assert len({tuple(p) for p in _round(noisy)} | {tuple(p[::-1]) for p in _round(noisy)}) == 1


def test_every_node_has_its_height(tmp_path):
    r = make(tmp_path, [], [run('r', [(0, 600), (0, 0)])], heights=plane(-12))
    assert r['z'] == [2072, 2000]


def test_a_node_without_a_height_has_none(tmp_path):
    r = make(tmp_path, [], [run('r', [(0, 600), (0, 0)])])
    assert r['z'] == [None, None]


def test_an_edge_names_the_lines_of_the_map_it_is_made_of(tmp_path):
    long_id, lift_id = 'a' * 40, 'b' * 40
    anon = run('x', [(400, 600), (400, 0)])
    del anon['properties']['id']
    up = lift('L', 'chair_lift', (0, 0), (0, 600))
    up['properties']['id'] = lift_id
    r = make(tmp_path, [up], [run(long_id, [(0, 600), (0, 0)]), anon])
    named = {e[2]: [r['lines'][i] for i in e[8]] for e in r['edges'] if e[2] != WALK and e[6] != 1}
    assert named == {SKI: ['a' * 10], LIFT: ['b' * 10]}
    assert [e[8] for e in of_kind(r, SKI) if r['nodes'][e[0]][0] > LON0 + 0.002] == [[]]


def test_a_stretch_of_two_slopes_names_both(tmp_path):
    r = make(tmp_path, [], [run('long', [(0, 900), (0, 0)]), run('short', [(300, 700), (5, 500), (5, 200), (300, 0)])])
    assert ['long', 'short'] in [sorted(r['lines'][i] for i in e[8]) for e in of_kind(r, SKI)]


def test_a_ski_edge_ends_with_its_steepest_100_m_and_where_they_begin(tmp_path):
    prof = [20.0] * 40 + [48.0] * 10 + [20.0] * 11
    r = make(tmp_path, runs=[run('r', [(0, 600), (0, 0)])], profiles={'r': prof})
    e, = of_kind(r, SKI)
    assert e[4] == 20.0 and e[9:] == [0, 48, 400]


def test_a_ski_edge_with_unknown_heights_has_no_steepest_part(tmp_path):
    e, = of_kind(make(tmp_path, runs=[run('r', [(0, 600), (0, 0)])]), SKI)
    assert len(e) == 9


def test_the_steepest_part_comes_from_the_terrain_model_without_phones(tmp_path):
    e, = of_kind(make(tmp_path, runs=[run('r', [(0, 0), (0, 600)])], heights=plane(30)), SKI)
    assert e[9:] == [0, 30, 0]


def test_an_edge_along_an_ungroomed_route_says_so(tmp_path):
    wild = run('wild', [(600, 600), (600, 0)])
    wild['properties']['wild'] = True
    r = make(tmp_path, [lift('L', 'chair_lift', (0, 0), (0, 600))], [run('groomed', [(0, 600), (0, 0)]), wild])
    assert {tuple(r['lines'][i] for i in e[8]): e[9:] for e in of_kind(r, SKI)} == {('groomed',): [], ('wild',): [1]}
    assert all(len(e) == 9 for e in of_kind(r, LIFT))


def test_an_ungroomed_edge_with_a_steepest_part_has_both(tmp_path):
    wild = run('wild', [(0, 0), (0, 600)])
    wild['properties']['wild'] = True
    e, = of_kind(make(tmp_path, runs=[wild], heights=plane(30)), SKI)
    assert e[9:] == [1, 30, 0]
