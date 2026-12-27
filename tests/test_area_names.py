import json

from tools.area_names import name_areas


def run(tmp_path, areas, names):
    a, n = tmp_path / 'areas.json', tmp_path / 'names.json'
    a.write_text(json.dumps({'areas': areas}), encoding='utf-8')
    n.write_text(json.dumps(names), encoding='utf-8')
    count = name_areas(a, n)
    return count, {x['id']: x['name'] for x in json.loads(a.read_text(encoding='utf-8'))['areas']}


def area(i, lat=47.0, lon=14.0, name=None):
    return {'id': i, 'name': name, 'lat': lat, 'lon': lon}


def wish(i, name, lat=47.0, lon=14.0):
    return {'area': i, 'name': name, 'lat': lat, 'lon': lon}


def test_a_nameless_area_gets_its_name(tmp_path):
    assert run(tmp_path, [area('a'), area('b', 48)], [wish('a', 'Síkfő')]) == (1, {'a': 'Síkfő', 'b': None})


def test_a_name_from_openstreetmap_wins(tmp_path):
    assert run(tmp_path, [area('a', name='Real')], [wish('a', 'Other')]) == (0, {'a': 'Real'})


def test_a_new_id_at_the_same_place_keeps_the_name(tmp_path):
    areas = [area('new', 47.003), area('far', 47.02)]
    assert run(tmp_path, areas, [wish('old', 'Hill')]) == (1, {'new': 'Hill', 'far': None})
    assert run(tmp_path, [area('far', 47.02)], [wish('old', 'Hill')]) == (0, {'far': None})


def test_an_id_elsewhere_than_the_owner_was_shown_is_not_named(tmp_path):
    # the suggestion's place is what the owner sees; its id could be of another ski area
    assert run(tmp_path, [area('a', 60.0)], [wish('a', 'Hill')]) == (0, {'a': None})


def test_a_moved_area_does_not_take_the_name_of_its_neighbour(tmp_path):
    areas = [area('a', 47.0), area('b', 47.004)]
    got = run(tmp_path, areas, [wish('gone', 'Was here', 47.001), wish('a', 'A hill')])
    assert got == (2, {'a': 'A hill', 'b': 'Was here'})
