from tools.addresses import assign, base_address, seed


def area(aid, name, lon=11.0, lat=47.0, **more):
    return {'id': aid, 'name': name, 'lon': lon, 'lat': lat, **more}


def test_an_address_is_made_of_the_name_or_of_the_town():
    assert base_address(area('a', 'Zermatt - Breuil-Cervinia, Ski Paradise')) == 'zermatt-breuil-cervinia'
    assert base_address(area('a', None, towns=[[0.5, 'Schönau im Schwarzwald']])) == 'terep-schonau-im-schwarzwald'
    assert base_address(area('a', 'Арена', towns=[[0.5, 'Київ'], [3.0, 'Вишків', 'Vyshkiv']])) == 'terep-vyshkiv'
    assert base_address(area('a', None)) == 'terep'
    assert len(base_address(area('a', 'x' * 200))) <= 60


def test_no_two_areas_have_one_address():
    got, _ = assign({}, [area('1', 'Nollen'), area('2', 'Nollen', 12.0), area('3', None, towns=[[1, 'Lipka']]), area('4', None, towns=[[1, 'Lipka']])])
    assert got == {'1': 'nollen', '2': 'nollen-2', '3': 'terep-lipka', '4': 'terep-lipka-2'}
    # what tools/resorts.py calls the Skicircus for short
    assert assign({}, [area('1', 'Saalbach')])[0] == {'1': 'saalbach-2'}


def test_the_recorded_areas_keep_the_addresses_they_had():
    known = seed({}, [{'id': 'z', 'slug': 'strbske-pleso', 'box': [20, 49, 20.2, 49.2]}])
    assert assign(known, [area('a', 'Štrbské Pleso', 20.1, 49.1), area('z', 'Štrbské Pleso', 20.1, 49.1)])[0] == {'a': 'strbske-pleso-2', 'z': 'strbske-pleso'}


def test_an_address_once_given_stays():
    first, kept = assign({}, [area('b', 'Nollen'), area('c', None, 12.0, towns=[[1, 'Lipka']])])
    # a namesake with an earlier id, and a real name for the nameless one
    again, kept = assign(kept, [area('a', 'Nollen', 15.0), area('b', 'Nollen'), area('c', 'Lipka Ski', 12.0)])
    assert again == {**first, 'a': 'nollen-2'}
    # an area that is gone keeps its address from the others
    assert assign(kept, [area('d', 'Nollen', 17.0)])[0] == {'d': 'nollen-3'}


def test_an_area_that_comes_back_under_another_id_has_its_old_address():
    _, kept = assign({}, [area('b', None, towns=[[1, 'Lipka']]), area('c', None, 12.0, towns=[[1, 'Lipka']])])
    got, kept = assign(kept, [area('x', None, 12.01, towns=[[1, 'Lipka']]), area('y', 'Stok', 11.001)])
    assert got == {'x': 'terep-lipka-2', 'y': 'terep-lipka'}
    assert {k: v[0] for k, v in kept.items()} == {'terep-lipka': 'y', 'terep-lipka-2': 'x'}
