import json
from pathlib import Path

import numpy as np
import pytest

from tools import towns as tw
from tools.stage_cache import sources_of
from tools.towns import Town, add_towns, load_towns, nearby, save_towns, tiles_around, town_names, towns_of

KM = 1 / tw.KM_PER_DEG  # degrees of latitude


def town(name, km, big=False, people=100, *others):
    """A town so many km north of 47, 12."""
    return Town(47 + km * KM, 12.0, big, people, (name, *others))


def joined(tmp_path, areas, towns, runs=(), more=()):
    a, r = tmp_path / 'areas.json', tmp_path / 'eu_all_runs.geojsonl'
    a.write_text(json.dumps({'areas': areas, 'more': list(more)}))
    r.write_text(''.join(json.dumps({'type': 'Feature', 'properties': {'id': 'r', 'area': area},
                                     'geometry': {'type': 'LineString', 'coordinates': line}}) + '\n' for area, line in runs))
    n = add_towns(a, r, towns)
    doc = json.loads(a.read_text(encoding='utf-8'))
    return n, {x['id']: x.get('towns') for x in doc['areas'] + doc['more']}


AREA = {'id': 'a', 'name': 'Alpe', 'lat': 47.0, 'lon': 12.0}


def test_the_three_nearest_and_the_two_largest(tmp_path):
    towns = [town('Near', 1), town('Second', 2), town('Third', 3), town('Fourth', 4), town('Fifth', 5, people=9000),
             town('Market', 9, big=True, people=3000), town('City', 14, big=True, people=50000)]
    n, got = joined(tmp_path, [AREA], towns)
    # a town goes before a village that claims more people: many villages carry a guessed number
    assert n == 1 and got['a'] == [[1.0, 'Near'], [2.0, 'Second'], [3.0, 'Third'], [9.0, 'Market'], [14.0, 'City']]


def test_a_town_both_near_and_large_is_there_once(tmp_path):
    _, got = joined(tmp_path, [AREA], [town('City', 1, big=True, people=9), town('Village', 2)])
    assert got['a'] == [[1.0, 'City'], [2.0, 'Village']]


def test_no_town_beyond_the_limit(tmp_path):
    n, got = joined(tmp_path, [AREA], [town('Far', tw.NEAR_KM + 0.2, big=True)])
    assert n == 0 and got == {'a': None}


def test_measured_from_the_slopes_not_the_centre(tmp_path):
    far = town('Kitzbühel', 20, big=True)
    line = [[12.0, 47.0], [12.0, 47 + 19 * KM]]
    assert joined(tmp_path, [AREA], [far])[1]['a'] is None
    assert joined(tmp_path, [AREA], [far], runs=[('a', line)])[1]['a'] == [[1.0, 'Kitzbühel']]
    assert joined(tmp_path, [AREA], [far], runs=[('b', line), (None, line)])[1]['a'] is None  # another area's slopes


def test_an_area_without_slopes_of_its_own_is_measured_from_its_centre(tmp_path):
    more = {'id': 'm', 'name': 'Val Gardena', 'lat': 47.0, 'lon': 12.0, 'tracked': True}
    assert joined(tmp_path, [], [town('Ortisei', 5)], more=[more]) == (1, {'m': [[5.0, 'Ortisei']]})


def test_an_area_without_a_name_has_towns_too(tmp_path):  # it is called after one
    assert joined(tmp_path, [{**AREA, 'name': None}], [town('Near', 1)]) == (1, {'a': [[1.0, 'Near']]})


def test_east_and_west_are_measured_at_the_latitude(tmp_path):
    towns = [Town(68.0, 20.0 + 14 * KM / 0.3746, False, 1, ('East',)), Town(68.0, 20.0 - 16 * KM / 0.3746, False, 1, ('West',))]
    _, got = joined(tmp_path, [{**AREA, 'lat': 68.0, 'lon': 20.0}], towns)
    assert got['a'] == [[14.0, 'East']]


def test_names_in_two_languages_and_in_ours():
    assert town_names({'name': 'Wien', 'name:hu': 'Bécs', 'name:en': 'Vienna', 'name:de': 'Wien'}) == ('Wien', 'Bécs', 'Vienna')
    assert town_names({'name': 'Sëlva/Wolkenstein', 'name:de': 'Wolkenstein'}) == ('Sëlva', 'Wolkenstein')
    assert town_names({'name': 'Bolzano - Bozen'}) == ('Bolzano', 'Bozen')
    assert town_names({'name': 'Baden-Baden'}) == ('Baden-Baden',)
    assert town_names({'name': 'A|b\tc'}) == ('A b c',) and town_names({}) == ()


def test_other_names_are_written_after_the_local_one(tmp_path):
    _, got = joined(tmp_path, [AREA], [town('Wien', 1, True, 5, 'Bécs')])
    assert got['a'] == [[1.0, 'Wien', 'Bécs']]


def test_the_list_reads_back_and_does_not_depend_on_the_order(tmp_path):
    a, b = Town(47.1234, 12.5, True, 5, ('Wien', 'Bécs')), Town(46.0, 11.0, False, 0, ('Eplény',))
    save_towns([a, b, a], tmp_path / '1')
    save_towns([b, a], tmp_path / '2')
    assert load_towns(tmp_path / '1') == [b, a]
    assert (tmp_path / '1').read_bytes() == (tmp_path / '2').read_bytes()


def test_the_towns_of_a_tile():
    def place(kind, at, **props):
        return {'properties': {'kind_detail': kind, 'name': 'X', **props}, 'geometry': {'type': 'Point', 'coordinates': at}}
    got = towns_of([place('town', [2048, 0], population=7), place('village', [0, 2048]), place('hamlet', [1, 1]),
                    place('village', [4096, 5]), place('village', [-1, 5]), place('city', [5, 5], name=None)], 1, 0, 1)
    assert got == [Town(85.0511, 90.0, True, 7, ('X',)), Town(66.5133, 0.0, False, 0, ('X',))]


def test_the_tiles_around_an_area_hold_its_surroundings():
    tiles = tiles_around(np.array([[12.0, 47.0]]))
    assert tw.tile_of(12.0, 47.0, tw.ZOOM) in tiles and tw.tile_of(12.25, 47.17, tw.ZOOM) in tiles
    assert tw.tile_of(12.5, 47.0, tw.ZOOM) not in tiles


def test_the_europe_stage_does_not_depend_on_the_towns():
    """Its cache key is made of the files it runs: with this one among them a new list would compute Europe again."""
    assert Path(tw.__file__) not in sources_of('tools.europe', 'tools.build_hillshade')


@pytest.mark.parametrize('lat, lon, name', [(47.2097, 17.93, 'Eplény'), (47.08, 14.07, 'Murau'),
                                            (47.7987, 18.9912, 'Visegrád'), (46.55, 11.7, 'Ortisei')])
def test_the_list_has_the_towns_that_were_asked_for(lat, lon, name):
    """Síaréna Vibe Park and Kreischberg; then two that the tiles of a lower zoom leave out."""
    towns = load_towns()
    found = nearby(np.array([[lon, lat]]), towns, np.array([t.lon for t in towns]), np.array([t.lat for t in towns]))
    assert name in [n for t in found for n in t[1:]]
