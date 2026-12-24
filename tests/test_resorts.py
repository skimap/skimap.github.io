import json

from tools.resorts import build_resorts, slugs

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


def build(tmp_path, pieces, sections, own, areas=None, countries=None):
    def put(name, doc):
        p = tmp_path / name
        p.write_text(json.dumps(doc), encoding='utf-8')
        return p
    names = areas or {a: a.title() for a in own.values()}
    out = build_resorts(
        put('segments.json', sections), put('runs.geojson', {'features': pieces}), put('descents.json', DESCENTS),
        put('tracked.json', {'areas': {a: {'name': n, 'bbox': [0, 0, 1, 1]} for a, n in names.items()}, 'runs': {}, 'own': own}),
        put('areas.json', {'areas': [{'id': a, 'country': c} for a, c in (countries or {}).items()]}), tmp_path / 'resorts.json')
    doc = json.loads(out.read_text(encoding='utf-8'))
    assert doc['format'] == 1
    return {r['id']: r for r in doc['resorts']}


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


def test_a_run_of_no_tracked_area_has_no_page(tmp_path):
    assert build(tmp_path, [piece('p1', 0, 'Tal')], {'a': section(0, 100, 'Tal')}, {}, areas={'hoch': 'Hoch'}) == {}
    assert build(tmp_path, [piece('p1', 0, 'Tal')], {'a': section(0, 100, 'Tal')}, {'p1': 'other'}, areas={'hoch': 'Hoch'}) == {}


def test_every_page_has_an_address_of_its_own():
    assert slugs({'1': ('Val Gardena, Gröden, Gherdëina', 'IT'), '2': ('Štrbské Pleso', 'SK'), '3': ('Štrbské Pleso', 'SK'),
                  '4': ('Sípark Mátraszentistván', 'HU'), '5': ('Kaprun - Kitzsteinhorn/Maiskogel', 'AT'), '6': ('Арена', None)}) == {
        '1': 'val-gardena', '2': 'strbske-pleso', '3': 'strbske-pleso-2', '4': 'sipark-matraszentistvan',
        '5': 'kaprun-kitzsteinhorn-maiskogel', '6': 'terep'}
