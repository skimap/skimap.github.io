import io
import json

import numpy as np

from tools import fetch_runs
from tools.surface.area import Area, to_xy
from tools.surface.grid import Surface
from tools.surface.officials import Match, OfficialRun, load_runs, match_segments, read_runs, verdict
from tools.surface.segments import Segment

CFG = {'run_match_m': 20, 'run_match_share': 0.3}
NY, NX, CELL = 100, 60, 3.0


def surface(z=None):
    full = lambda v: np.full((NY, NX), v, float)  # noqa: E731
    zz = full(1000.0) if z is None else z
    return Surface(0.0, 0.0, CELL, (NY, NX), zz, full(0), full(0), full(0), full(0), full(0),
                   full(0), np.zeros((NY, NX), int), np.ones((NY, NX), bool), np.ones((NY, NX), bool))


def seg(sid, rows, col):
    """A one-cell-wide segment in column col, over the given rows."""
    cells = np.array([r * NX + col for r in rows])
    return Segment(sid, cells, 0, 0, 0, 0, 0, None, False, 0, 180.0, None, ('a', 'b'), None, (0, 0))


def vline(x, name='r', rid='1', grade=1):
    return OfficialRun(rid, name, grade, np.array([[x, 0.0], [x, NY * CELL]]))


def cell_x(col):
    return (col + 0.5) * CELL


def test_segment_takes_the_run_it_overlaps_most():
    s = surface()
    sg = seg('a-0', range(10, 30), 10)
    near = vline(cell_x(10) + 5, rid='near')
    far = OfficialRun('far', None, None, np.array([[cell_x(10), 10 * CELL], [cell_x(10), 20 * CELL]]))
    m = match_segments([sg], None, s, [far, near], CFG)['a-0']
    assert m.run.id == 'near' and m.k == 1 and m.n == 1


def test_match_tie_and_none():
    s = surface()
    sg = seg('a-0', range(10, 60), 10)
    r1, r2 = vline(cell_x(10), rid='b'), vline(cell_x(10), rid='a')
    assert match_segments([sg], None, s, [r1, r2], CFG)['a-0'].run.id == 'a'
    # a run that covers only the top 20% of the segment is below the share
    short = OfficialRun('s', None, None, np.array([[cell_x(10), 10 * CELL], [cell_x(10), 14 * CELL]]))
    m = match_segments([sg], None, s, [short], CFG)['a-0']
    assert m.run is None and m.k is None and m.n is None
    assert match_segments([sg], None, s, [], CFG)['a-0'].run is None


def test_a_run_the_whole_way_down_names_a_segment_too_wide_for_the_share():
    s = surface()
    rows, cols = np.mgrid[10:60, 0:NX]  # 150 m long and 180 m wide: 40 m beside a run is 22 % of it
    sg = seg('a-0', [], 0)
    sg.cells, sg.length_m, sg.width_m = (rows * NX + cols).ravel(), 150.0, 180.0
    half = OfficialRun('half', None, 1, np.array([[cell_x(30), 10 * CELL], [cell_x(30), 30 * CELL]]))
    assert match_segments([sg], None, s, [vline(cell_x(30))], CFG)['a-0'].run.id == '1'
    assert match_segments([sg], None, s, [half], CFG)['a-0'].run is None
    sg.kind = 'hub'
    assert match_segments([sg], None, s, [vline(cell_x(30))], CFG)['a-0'].run is None


def test_numbering_from_the_top():
    z = np.full((NY, NX), 1000.0)
    z[10:30, 10] = 1500.0   # middle
    z[40:60, 10] = 1800.0   # top
    z[70:90, 10] = np.where(np.arange(20) % 2, np.nan, 1200.0)  # NaN-safe, lowest
    s = surface(z)
    segs = [seg('a-0', range(10, 30), 10), seg('a-1', range(40, 60), 10), seg('a-2', range(70, 90), 10)]
    out = match_segments(segs, None, s, [vline(cell_x(10))], CFG)
    assert [out[k].k for k in ('a-1', 'a-0', 'a-2')] == [1, 2, 3]
    assert all(m.n == 3 for m in out.values())


def test_verdicts():
    assert verdict(2, 1, .45) == ('steeper', 1) and verdict(2, 0, .45) == ('steeper', 2)
    assert verdict(0, 1, .2) == ('within', 0) and verdict(1, 1, .3) == ('within', 0)
    assert verdict(1, None, .3) is None


def test_steeper_needs_the_average_two_points_over_the_signed_limit():
    assert verdict(1, 0, .26) == ('within', 0)    # 1 point over the blue limit of 25%
    assert verdict(1, 0, .28) == ('steeper', 1)   # 3 points over
    assert verdict(2, 1, .41) == ('within', 0) and verdict(2, 1, .43) == ('steeper', 1)
    assert verdict(2, 0, .30) == ('steeper', 1)   # the average has cleared one limit, not two
    assert verdict(2, 0, .43) == ('steeper', 2)
    assert verdict(1, 0, None) is None


def test_load_runs(tmp_path):
    a = Area('k', 10.0, 47.0, np.array([[0.0, 0.0], [100.0, 100.0]]), None, None, None, None, None)
    feats = [
        {'type': 'Feature', 'properties': {'id': 'n', 'name': 'Named', 'ref': '5', 'difficulty': 'advanced'},
         'geometry': {'type': 'LineString', 'coordinates': [[10.0, 47.0], [10.001, 47.001]]}},
        {'type': 'Feature', 'properties': {'id': 'r', 'name': None, 'ref': '7', 'difficulty': None},
         'geometry': {'type': 'LineString', 'coordinates': [[10.0, 47.0], [10.001, 47.0]]}},
        {'type': 'Feature', 'properties': {'id': 'far', 'name': 'Far'},
         'geometry': {'type': 'LineString', 'coordinates': [[11.0, 48.0], [11.001, 48.0]]}},
    ]
    p = tmp_path / 'runs.geojson'
    p.write_text(json.dumps({'type': 'FeatureCollection', 'features': feats}))
    runs = {r.id: r for r in load_runs(p, a)}
    assert set(runs) == {'n', 'r'}
    assert runs['n'].name == 'Named' and runs['n'].grade == 2
    assert runs['r'].name == '7' and runs['r'].grade is None
    assert np.allclose(runs['n'].xy, to_xy(a, [10.0, 10.001], [47.0, 47.001]))


def test_run_without_an_id_does_not_become_the_string_none(tmp_path):
    a = Area('k', 10.0, 47.0, np.array([[0.0, 0.0], [100.0, 100.0]]), None, None, None, None, None)
    feats = [{'type': 'Feature', 'properties': {'name': 'X'},
              'geometry': {'type': 'LineString', 'coordinates': [[10.0, 47.0], [10.001, 47.001]]}},
             {'type': 'Feature', 'properties': {'name': 'Y'},
              'geometry': {'type': 'LineString', 'coordinates': [[10.0, 47.0], [10.001, 47.0]]}}]
    p = tmp_path / 'runs.geojson'
    p.write_text(json.dumps({'type': 'FeatureCollection', 'features': feats}))
    ids = [r.id for r in load_runs(p, a)]
    assert 'None' not in ids and len(set(ids)) == 2


def test_runs_file_is_parsed_once_and_filtered_per_area(tmp_path):
    a = Area('k', 10.0, 47.0, np.array([[0.0, 0.0], [100.0, 100.0]]), None, None, None, None, None)
    far = Area('f', 20.0, 40.0, np.array([[0.0, 0.0], [100.0, 100.0]]), None, None, None, None, None)
    feats = [{'type': 'Feature', 'properties': {'id': 'n', 'difficulty': 'easy'},
              'geometry': {'type': 'LineString', 'coordinates': [[10.0, 47.0], [10.001, 47.001]]}}]
    p = tmp_path / 'runs.geojson'
    p.write_text(json.dumps({'type': 'FeatureCollection', 'features': feats}))
    parsed = read_runs(p)
    assert [r.id for r in load_runs(parsed, a)] == ['n'] and load_runs(parsed, far) == []
    assert [r.id for r in load_runs(p, a)] == ['n']  # a path still works


def test_fetch_runs_filters(tmp_path, monkeypatch):
    def line(coords, uses='downhill', status=None, i='x', geom='LineString'):
        return json.dumps({'type': 'Feature', 'properties': {'id': i, 'name': i, 'ref': '1',
                           'difficulty': 'easy', 'uses': [uses], 'status': status, 'extra': 1},
                           'geometry': {'type': geom, 'coordinates': coords}}, separators=(',', ':'))

    near = [[10.0, 47.0], [10.001, 47.0]]
    lines = ['{"type":"FeatureCollection","features":[',
             line([[[10.0, 47.0], [10.1, 47.0], [10.0, 47.0]]], geom='Polygon', i='poly') + ',',
             line(near, uses='skitour', i='uphill') + ',',
             line([[20.0, 40.0], [20.001, 40.0]], i='far') + ',',
             line(near, status='abandoned', i='dead') + ',',
             line(near, i='kept'), ']}']
    data = ('\n'.join(lines) + '\n').encode()
    monkeypatch.delenv('SKIMAP_OSM_DIR', raising=False)
    monkeypatch.setattr('urllib.request.urlopen', lambda req: io.BytesIO(data))
    root = tmp_path / 'r'
    (root / 'frontend' / 'public').mkdir(parents=True)
    (root / 'frontend' / 'public' / 'map_data.json').write_text(json.dumps({'ski_areas': {'A': [47.0, 10.0]}}))
    monkeypatch.setattr(fetch_runs, 'ROOT', str(root))
    out = tmp_path / 'out' / 'runs.geojson'
    monkeypatch.setattr('sys.argv', ['fetch_runs.py', '--out', str(out)])
    fetch_runs.main()
    feats = json.loads(out.read_text())['features']
    assert [f['properties']['id'] for f in feats] == ['kept']
    assert feats[0]['properties'] == {'id': 'kept', 'name': 'kept', 'ref': '1', 'difficulty': 'easy', 'area': None}



def _piece(rid, group, size, x, rows, label):
    y = np.array([[x, rows[0] * CELL], [x, rows[1] * CELL]])
    return OfficialRun(rid, label, 1, y, group, size, label)


def test_junction_bigger_run_wins_when_groups_tie():
    s = surface()
    sg = seg('a-0', range(10, 30), 10)
    x = cell_x(10)
    big, small = (-2000.0, 0, 0), (-600.0, 0, 1)
    runs = [_piece('p5', 1, small, x, (10, 30), '5'),                # covers 100%
            _piece('p18a', 0, big, x, (10, 14), '18 · Märchenwald'),  # the pieces together cover 85%
            _piece('p18b', 0, big, x, (13, 27), '18 · Märchenwald')]
    m = match_segments([sg], None, s, runs, CFG)['a-0']
    assert m.run.label == '18 · Märchenwald' and m.n == 1


def test_clear_winner_beats_the_bigger_run():
    s = surface()
    sg = seg('a-0', range(10, 30), 10)
    x = cell_x(10)
    runs = [_piece('p5', 1, (-600.0, 0, 1), x, (10, 28), '5'),          # 90%
            _piece('p18', 0, (-2000.0, 0, 0), x, (10, 16), '18')]       # 30%
    assert match_segments([sg], None, s, runs, CFG)['a-0'].run.label == '5'


def test_segments_are_numbered_per_group_not_per_piece():
    s = surface(np.repeat(np.linspace(1900, 1000, NY)[:, None], NX, axis=1))
    x = cell_x(10)
    size = (-1000.0, 0, 0)
    runs = [_piece('top', 0, size, x, (0, 50), '7'), _piece('bottom', 0, size, x, (50, 100), '7')]
    segs = [seg('a-0', range(5, 25), 10), seg('a-1', range(40, 60), 10), seg('a-2', range(70, 90), 10)]
    out = match_segments(segs, None, s, runs, CFG)
    assert [out[k].k for k in ('a-0', 'a-1', 'a-2')] == [1, 2, 3] and all(m.n == 3 for m in out.values())


def test_load_runs_gives_each_piece_its_group_and_a_piece_of_two_runs_one_per_group(tmp_path):
    a = Area('k', 10.0, 47.0, np.array([[0.0, 0.0], [100.0, 100.0]]), None, None, None, None, None)

    def f(i, ref, name, end):
        return {'type': 'Feature', 'properties': {'id': i, 'ref': ref, 'name': name, 'area': 'k', 'difficulty': 'easy'},
                'geometry': {'type': 'LineString', 'coordinates': [[10.0, 47.0], [10.0, end]]}}
    feats = [f('a', '18', 'Märchenwald', 47.002), f('b', '18', 'Märchenwald', 47.003), f('c', '5;18', None, 47.001)]
    p = tmp_path / 'runs.geojson'
    p.write_text(json.dumps({'type': 'FeatureCollection', 'features': feats}))
    runs = load_runs(p, a)
    by = {(r.id, r.label) for r in runs}
    assert by == {('a', '18 · Märchenwald'), ('b', '18 · Märchenwald'), ('c', '18 · Märchenwald'), ('c', '5')}
    assert len({r.group for r in runs if r.label == '18 · Märchenwald'}) == 1
    assert next(r for r in runs if r.label == '5').size > next(r for r in runs if r.id == 'a').size
