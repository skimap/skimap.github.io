import json
import re

from tools.resorts import SHORT, build_resorts, slugs

M = 1 / 111_320  # degrees of latitude in a metre
LON, LAT = 14.0, 47.0


def piece(rid, x, name, diff='easy', ref=None):
    """A run going down (south) for 1000 m, x metres east."""
    lon = LON + x * M / 0.682
    return {'type': 'Feature', 'properties': {'id': rid, 'name': name, 'ref': ref, 'difficulty': diff, 'area': 'pass'},
            'geometry': {'type': 'LineString', 'coordinates': [[lon, LAT], [lon, LAT - 1000 * M]]}}


def section(x, y, run, avg=20.0, top=25.0, **over):
    return {'avg': avg, 'max': top, 'len': 200, 'rough': False, 'passes': 2, 'c': [LON + x * M / 0.682, LAT - y * M],
            'run': run, 'signed': 0, 'measured': 0, 'verdict': 'within', 'd': [0, 1], **over}


DESCENTS = [{'id': 0, 'file': 'a.gpx', 'season': 2025}, {'id': 1, 'file': 'b.gpx', 'season': 2027}, {'id': 2, 'file': 'b.gpx'}]


def drawn(x, top, bottom):
    """A drawn stretch of slope, 20 m wide, x metres east."""
    w, e = (LON + (x + d) * M / 0.682 for d in (-10, 10))
    s, n = LAT - bottom * M, LAT - top * M
    return {'type': 'Feature', 'properties': {'id': f'd{x}-{top}'},
            'geometry': {'type': 'Polygon', 'coordinates': [[[w, s], [e, s], [e, n], [w, n], [w, s]]]}}


def build(tmp_path, pieces, sections, own, areas=None, countries=None, slopes=(), runs=None, given=None):
    def put(name, doc):
        p = tmp_path / name
        p.write_text(json.dumps(doc), encoding='utf-8')
        return p
    names = areas or {a: a.title() for a in own.values()}
    out = build_resorts(
        put('segments.json', sections), put('runs.geojson', {'features': pieces}), put('descents.json', DESCENTS),
        put('tracked.json', {'areas': {a: {'name': n, 'bbox': [0, 0, 1, 1]} for a, n in names.items()}, 'runs': runs or {}, 'own': own}),
        put('areas.json', {'areas': [{'id': a, 'country': c} for a, c in (countries or {}).items()]}), tmp_path / 'resorts.json',
        put_lines(tmp_path, slopes), given, tmp_path / 'ids.json')
    doc = json.loads(out.read_text(encoding='utf-8'))
    assert doc['format'] == 1
    return {r['id']: r for r in doc['resorts']}


def put_lines(tmp_path, features):
    if features is None:
        return None
    p = tmp_path / 'drawn.geojsonl'
    p.write_text(''.join(json.dumps(f) + '\n' for f in features), encoding='utf-8')
    return p


def test_a_run_of_a_resort_from_its_sections(tmp_path):
    got = build(tmp_path, [piece('p1', 0, 'Blaue', ref='1'), piece('p2', 500, 'Rote', 'intermediate')],
                {'s1': section(0, 200, '1 · Blaue', 20, 24, len=300),
                 's2': section(5, 600, '1 · Blaue', 32, 38, len=100, verdict='steeper')},
                {'p1': 'hoch', 'p2': 'hoch'}, countries={'hoch': 'AT'})
    r = got['hoch']
    assert (r['name'], r['slug'], r['country']) == ('Hoch', 'hoch', 'AT')
    assert r['marked'] == 2                      # Rote has no recording
    assert (r['recordings'], r['last']) == (2, 2027)
    assert r['runs'] == [{'name': '1 · Blaue', 'signed': 0, 'len': 400, 'avg': 23, 'max': 38, 'sections': 2,
                          'steeper': 1, 'rec': 2, 'at': 's2', 'c': section(5, 600, '')['c']}]
    x, y = r['missing'][0].pop('c')              # the middle of its line
    assert abs(x - (LON + 500 * M / 0.682)) < 1e-5 and abs(y - (LAT - 500 * M)) < 1e-5
    assert r['missing'] == [{'name': 'Rote', 'signed': 1}]
    w, s, e, n = r['box']
    assert w < LON < e and s < LAT - 600 * M and n > LAT - 200 * M


def test_sections_go_to_the_smallest_area_of_the_run_beside_them(tmp_path):
    """Two resorts of one pass have a run of the same name: the nearer one counts."""
    got = build(tmp_path, [piece('p1', 0, 'Tal'), piece('p2', 3000, 'Tal')],
                {'a': section(10, 500, 'Tal'), 'b': section(2990, 500, 'Tal'), 'c': section(2990, 800, 'Tal')},
                {'p1': 'west', 'p2': 'east'})
    assert {i: r['runs'][0]['sections'] for i, r in got.items()} == {'west': 1, 'east': 2}


def test_what_is_no_slope_does_not_count(tmp_path):
    got = build(tmp_path, [piece('p1', 0, 'Tal')],
                {'ok': section(0, 100, 'Tal'), 'link': section(0, 200, 'Tal', kind='link'), 'hub': section(0, 300, 'Tal', kind='hub'),
                 'none': section(0, 400, 'Tal', avg=None), 'far': section(900, 500, 'Tal'), 'nameless': section(0, 600, None)},
                {'p1': 'hoch'})
    assert got['hoch']['runs'][0]['sections'] == 1


def test_rough_sections_count_only_where_there_is_nothing_better(tmp_path):
    runs = [piece('p1', 0, 'Tal'), piece('p2', 500, 'Berg')]
    got = build(tmp_path, runs, {'a': section(0, 100, 'Tal', 10, 12), 'b': section(0, 400, 'Tal', 40, 60, rough=True, verdict='steeper'),
                                 'c': section(500, 400, 'Berg', 30, 35, rough=True, verdict='steeper')}, {'p1': 'hoch', 'p2': 'hoch'})
    by = {r['name']: r for r in got['hoch']['runs']}
    assert (by['Tal']['max'], 'rough' in by['Tal']) == (12, False)
    assert (by['Berg']['max'], by['Berg']['rough']) == (35, True)
    # the map gives no verdict on them either (showVerdict in the app)
    assert (by['Tal']['steeper'], by['Berg']['steeper']) == (0, 0)


def test_the_missing_runs_and_the_recorded_ones_are_the_marked_ones(tmp_path):
    pieces = [piece('p1', 0, 'Tal', ref='2'), piece('p2', 500, 'Zirbe', ref='10'), piece('p3', 900, 'Alm', ref='9'),
              piece('p4', 1300, 'Alm', ref='9'), piece('p5', 1700, None), piece('p6', 5000, 'Fern')]
    got = build(tmp_path, pieces, {'a': section(0, 100, '2 · Tal')}, {f'p{i}': 'hoch' for i in range(1, 6)} | {'p6': 'west'})
    r = got['hoch']
    assert [m['name'] for m in r['missing']] == ['9 · Alm', '10 · Zirbe']     # in the order of the numbers, once each
    assert r['marked'] == len(r['runs']) + len(r['missing']) + len(r['beside'])


def test_a_run_that_is_mostly_under_a_drawn_slope_is_not_missing(tmp_path):
    """Its sections may carry the name of the run beside it; somebody has recorded it all the same."""
    pieces = [piece(f'p{x}', x, f'Hang {x}') for x in (0, 500, 1000, 1500)]
    got = build(tmp_path, pieces, {'a': section(0, 100, 'Hang 0')}, {f'p{x}': 'hoch' for x in (0, 500, 1000, 1500)},
                slopes=[drawn(500, 0, 1000), drawn(1000, 0, 600), drawn(1500, 0, 400)])
    assert [m['name'] for m in got['hoch']['missing']] == ['Hang 1500']
    assert got['hoch']['marked'] == 4
    assert got['hoch']['beside'] == [0, 0]       # their colours


def test_a_way_without_a_colour_is_no_marked_run_unless_it_is_recorded(tmp_path):
    pieces = [piece('p1', 0, 'Tal'), piece('p2', 500, 'Parkplatzzufahrt', None), piece('p3', 900, 'Skiweg', None)]
    r = build(tmp_path, pieces, {'a': section(0, 100, 'Tal'), 'b': section(900, 100, 'Skiweg', signed=None)}, {f'p{i}': 'hoch' for i in (1, 2, 3)})['hoch']
    assert (r['marked'], r['missing'], len(r['runs'])) == (2, [], 2)


def test_a_pass_is_not_said_to_miss_anything(tmp_path):
    """Most of its runs belong to its resorts: what is left says nothing about the whole."""
    pieces, sections = [piece('p1', 0, 'Blaue'), piece('p2', 500, 'Rote')], {'s': section(0, 200, 'Blaue')}
    assert 'pass' not in (r := build(tmp_path, pieces, sections, {'p1': 'hoch', 'p2': 'hoch'}, runs={'hoch': 3})['hoch']) and len(r['missing']) == 1
    r = build(tmp_path, pieces, sections, {'p1': 'hoch', 'p2': 'hoch'}, runs={'hoch': 40})['hoch']
    assert r['pass'] is True and 'missing' not in r and 'beside' not in r and len(r['runs']) == 1


def test_nothing_is_called_missing_without_the_drawn_slopes(tmp_path):
    got = build(tmp_path, [piece('p1', 0, 'Tal'), piece('p2', 500, 'Berg')], {'a': section(0, 100, 'Tal')},
                {'p1': 'hoch', 'p2': 'hoch'}, slopes=None)
    assert 'missing' not in got['hoch']


def test_a_run_of_no_tracked_area_has_no_page(tmp_path):
    assert build(tmp_path, [piece('p1', 0, 'Tal')], {'a': section(0, 100, 'Tal')}, {}, areas={'hoch': 'Hoch'}) == {}
    assert build(tmp_path, [piece('p1', 0, 'Tal')], {'a': section(0, 100, 'Tal')}, {'p1': 'other'}, areas={'hoch': 'Hoch'}) == {}


def test_every_page_has_an_address_of_its_own():
    assert slugs({'1': ('Val Gardena, Gröden, Gherdëina', 'IT'), '2': ('Štrbské Pleso', 'SK'), '3': ('Štrbské Pleso', 'SK'),
                  '4': ('Sípark Mátraszentistván', 'HU'), '5': ('Kaprun - Kitzsteinhorn/Maiskogel', 'AT'), '6': ('Арена', None)}) == {
        '1': 'val-gardena', '2': 'strbske-pleso', '3': 'strbske-pleso-2', '4': 'sipark-matraszentistvan',
        '5': 'kaprun-kitzsteinhorn-maiskogel', '6': 'terep'}


def test_a_long_name_has_a_shorter_address_unless_another_area_has_it(tmp_path):
    def short(names):
        near = [piece(f'p{i}', 0, f'Run {i}') for i in range(len(names))]
        got = build(tmp_path, near, {f's{i}': section(0, 100, f'Run {i}') for i in range(len(names))},
                    {f'p{i}': f'a{i}' for i in range(len(names))}, areas={f'a{i}': n for i, n in enumerate(names)})
        return {r['slug']: r.get('short') for r in got.values()}
    assert short(['Park snow Donovaly', 'Hochkar']) == {'park-snow-donovaly': 'donovaly', 'hochkar': None}
    assert short(['Park snow Donovaly', 'Donovaly']) == {'park-snow-donovaly': None, 'donovaly': None}


def test_every_shorter_address_is_its_own():
    assert len(set(SHORT.values())) == len(SHORT) and not set(SHORT) & set(SHORT.values())
    assert all(re.fullmatch(r'[a-z0-9-]+', s) for s in SHORT.values())


def test_a_maximum_no_slope_can_have_is_not_published():
    from tools.resorts import _run
    def top(*sections):
        return _run('1', [(str(i), {'len': 100, 'avg': a, 'max': m, 'd': list(range(n)), 'c': [12, 47], 'signed': 0})
                          for i, (a, m, n) in enumerate(sections)], {'a'})['max']
    assert top((20, 235, 9)) is None                 # over 100 % whatever the number of recordings
    assert top((20, 235, 9), (18, 30, 9)) == 30      # the next one that can be believed
    assert top((15, 60, 2)) is None and top((15, 60, 9)) == 60  # four times the average: from many recordings only


def test_a_recorded_area_keeps_the_address_it_had_without_recordings(tmp_path):
    got = build(tmp_path, [piece('p1', 0, 'Tal')], {'a': section(0, 100, 'Tal')}, {'p1': 'x'}, areas={'x': 'Hochkar'},
                given={'x': 'hochkar-2', 'other': 'hochkar'})
    assert got['x']['slug'] == 'hochkar-2'
    # and never takes that of another area
    got = build(tmp_path, [piece('p1', 0, 'Tal')], {'a': section(0, 100, 'Tal')}, {'p1': 'abcdefgh'}, areas={'abcdefgh': 'Hochkar'}, given={'other': 'hochkar'})
    assert got['abcdefgh']['slug'] == 'hochkar-abcdef'


def test_the_lines_of_each_run_are_kept_for_the_reported_slopes(tmp_path):
    pieces = [piece('p1', 0, 'Blaue', ref='1'), piece('p2', 0, 'Blaue', ref='1'), piece('p3', 500, 'Rote'), piece('p4', 900, 'Andere')]
    build(tmp_path, pieces, {'s1': section(0, 200, '1 · Blaue')}, {'p1': 'hoch', 'p2': 'hoch', 'p3': 'hoch', 'p4': 'weit'})
    assert json.loads((tmp_path / 'ids.json').read_text()) == {'hoch': {'1 · Blaue': ['p1', 'p2'], 'Rote': ['p3']}}
