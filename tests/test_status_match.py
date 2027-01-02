import json
from datetime import date

import pytest

from tools.area_cards import prune_cards, upload_cards
from tools.europe import lift_mark
from tools.status_match import build_status, mark_status, match, name_runs, status_hashes
from tools.status_names import Hours, Resort, Thing, fold, hub_hours, load_names, resort_of, save_names, winter_hours
from tools.upload_r2 import LocalClient

M = 1 / 111_195  # degrees of latitude in a metre


def lift(lid, lo=1000.0, hi=1400.0, length=1200.0, name=None, ref=None, areas=('a',)):
    return {'id': lid * 40, 'name': name, 'ref': ref, 'areas': list(areas), 'len': length, 'lo': lo, 'hi': hi, 'at': [11.0, 47.0]}


def run(rid, top=2000.0, drop=200.0, metres=1000, name=None, ref=None, area='a'):
    return {'id': rid * 40, 'name': name, 'ref': ref, 'diff': 'easy', 'area': area,
            'c': [[11, 47 - k * metres / 10 * M, top - k * drop / 10] for k in range(11)]}


def resort(lifts=(), slopes=(), key='at/x'):
    return Resort(key, 'X', 47.0, 11.0, 'https://x.at', list(lifts), list(slopes))


def one(doc):
    return doc['a']['resorts'][0]


def test_a_lift_is_found_by_its_measures_whatever_it_is_called():
    got = match([resort([Thing('8er Sommerberg', (1200, 1000, 1400))])], [], [lift('1', name='Sommerbergbahn'), lift('2', hi=1450.0)])
    assert one(got)['lifts'] == {'8er Sommerberg': ['1' * 10]}
    assert (one(got)['key'], one(got)['site']) == ('at/x', 'https://x.at')
    assert one(got)['spots'] == {'8er Sommerberg': [11.0, 47.0]}


def test_of_two_equal_lifts_the_name_decides_and_without_one_neither_is_taken():
    twins = [lift('1', name='Kitzlift 1'), lift('2', name='Kitzlift 2')]
    named, other = Thing('Kitzlift 2', (1200, 1000, 1400)), Thing('Schlepper', (1200, 1000, 1400))
    assert one(match([resort([named, other])], [], twins))['lifts'] == {'Kitzlift 2': ['2' * 10]}


def test_a_lift_edited_since_is_still_found_by_name_and_about_the_same_measures():
    moved = [lift('1', lo=1008.0, length=1260.0, name='Almbahn')]
    assert one(match([resort([Thing('Almbahn', (1200, 1000, 1400))])], [], moved))['lifts'] == {'Almbahn': ['1' * 10]}
    assert match([resort([Thing('Bergbahn', (1200, 1000, 1400))])], [], moved) == {}
    assert match([resort([Thing('Almbahn', (2000, 1000, 1400))])], [], moved) == {}  # another lift of that name


def test_a_slope_of_several_pieces_is_found_by_its_number():
    pieces = [run('1', name='Olperer', ref='9'), run('2', top=1800.0, drop=100.0, metres=500, ref='9;10'), run('3', ref='10', drop=50.0)]
    slope = Thing('9 Olperer 1', (1530, 1700, 2000))
    assert one(match([resort(slopes=[slope])], pieces, []))['slopes'] == {'9 Olperer 1': ['1' * 10, '2' * 10]}


def test_an_edited_slope_is_found_by_its_number_and_its_name_where_the_map_has_them_apart():
    def ties(name, ref='13'):
        got = match([resort(slopes=[Thing(name, (1050, 1808, 2008))])], [run('1', name='Krefelderpiste', ref=ref)], [])
        return one(got)['slopes'] if got else {}
    assert ties('13 Krefelderpiste') == {'13 Krefelderpiste': ['1' * 10]}
    assert ties('13 • Krefelderpiste') == {'13 • Krefelderpiste': ['1' * 10]}
    assert ties('13 Krefelderpiste', ref='14') == {}  # the same name with another number is another slope
    assert ties('Alte Krefelderpiste') == {}


def test_a_line_with_the_name_of_another_lift_is_left_out_when_this_name_is_there_too():
    a, b = Thing('Lift A', (1200, 1000, 1400)), Thing('Lift B', (900, 1000, 1400))
    other = Thing('Bahn', (700, 1000, 1400))
    swapped = [lift('1', name='Lift B'), lift('2', name='Lift A', length=900.0), lift('3', name='Bahn', length=700.0)]
    assert one(match([resort([a, b, other])], [], swapped))['lifts'] == {'Bahn': ['3' * 10]}
    # nothing else is called so, or the line's name is no other lift's: only spelled otherwise
    assert one(match([resort([a, b])], [], [lift('1', name='Lift B')]))['lifts'] == {'Lift A': ['1' * 10]}
    spelled = [lift('1', name='Der Lift A'), lift('2', name='Lift A', length=900.0)]
    assert one(match([resort([a])], [], spelled))['lifts'] == {'Lift A': ['1' * 10]}


def test_a_name_that_a_resort_has_twice_is_left_out():
    twice = [Thing('Babylift', (1200, 1000, 1400)), Thing('Babylift'), Thing('Bahn', (900, 1000, 1400))]
    assert one(match([resort(twice)], [], [lift('1'), lift('2', length=900.0)]))['lifts'] == {'Bahn': ['2' * 10]}


def test_a_resort_is_on_the_areas_that_hold_half_of_its_lifts_or_half_of_theirs():
    lifts = [lift(str(k), length=1000.0 + 100 * k, areas=('whole', 'left' if k < 4 else 'right')) for k in range(5)] + \
        [lift(str(k), length=1000.0 + 100 * k, areas=('right',)) for k in range(5, 9)]
    mine = [Thing(f'L{k}', (1000 + 100 * k, 1000, 1400)) for k in range(5)]
    got = match([resort(mine)], [], lifts)
    assert set(got) == {'whole', 'left'}
    assert len(got['left']['resorts'][0]['lifts']) == 5


def test_the_length_of_a_lift_counts_its_climb():
    f = {'geometry': {'type': 'LineString', 'coordinates': [[11, 47, 1000], [11, 47 + 300 * M, 1400]]},
         'properties': {'id': 'x', 'name': 'Bahn', 'status': 'operating', 'skiAreas': [{'properties': {'id': 'a'}}]}}
    mark = lift_mark(f)
    assert (round(mark['len']), mark['lo'], mark['hi'], mark['areas'], mark['at']) == (500, 1000, 1400, ['a'], [11, 47])
    f['geometry']['coordinates'] = [[11, 47], [11, 47.1]]
    assert lift_mark(f) is None


WINTER = {'Start': '2026-12-05T00:00:00', 'Stop': '2027-04-04T00:00:00', 'OperationscheduleName': {'en': 'winterseason'},
          'OperationScheduleTime': [{'Start': '08:30:00', 'End': '16:15:00'}]}


def test_the_hours_are_those_of_this_winter_and_the_same_every_day():
    today = date(2026, 12, 28)
    assert winter_hours([WINTER, {**WINTER, 'OperationscheduleName': {'en': 'summerseason'}}], today) == Hours('2026-12-05', '2027-04-04', '08:30', '16:15')
    assert winter_hours([WINTER], date(2027, 5, 1)) is None
    assert winter_hours([{**WINTER, 'OperationScheduleTime': [*WINTER['OperationScheduleTime'], {'Start': '09:00:00', 'End': '16:15:00'}]}], today) is None


def test_the_hours_go_to_the_lift_of_that_name_in_that_valley():
    items = [{'Detail': {'de': {'Title': 'Fünf Türme'}, 'it': {'Title': '5 Torri'}}, 'OperationSchedule': [WINTER],
              'GpsPoints': {'position': {'Latitude': 46.5, 'Longitude': 12.0}}}]
    hours = hub_hours(items, date(2026, 12, 28))
    row = {'country': 'it', 'id': 'x', 'name': 'X', 'location': {'lat': 46.5, 'lon': 12.1}}
    lifts = [{'name': ' 5  torri', 'map_length_m': None}, {'name': 'Other', 'map_length_m': 900, 'map_bottom_m': 1000, 'map_top_m': 1200}, {'name': 'Gone'}]
    got = resort_of(row, {'lifts': lifts, 'slopes': None}, 'https://x.it', hours)
    assert got.lifts == [Thing('5 torri', None, Hours('2026-12-05', '2027-04-04', '08:30', '16:15')), Thing('Other', (900, 1000, 1200))]
    assert resort_of({**row, 'location': {'lat': 45.0, 'lon': 12.1}}, {'lifts': lifts, 'slopes': []}, '', hours).lifts[0].name == 'Other'
    assert resort_of(row, {'lifts': lifts, 'lifts_from_map': True}, '', hours) is None


def test_the_list_reads_back_as_it_was_written(tmp_path):
    resorts = [resort([Thing('A', (1, 2, 3), Hours('2026-12-05', '2027-04-04', '08:30', '16:15')), Thing('B', None, Hours('1', '2', '3', '4'))], [Thing('S', (4, 5, 6))])]
    save_names(resorts, tmp_path / 'n.tsv.gz')
    assert load_names(tmp_path / 'n.tsv.gz') == resorts


def test_the_list_in_the_repository_is_whole():
    resorts = load_names()
    assert len(resorts) > 700 and sum(len(r.lifts) for r in resorts) > 7000
    assert len({r.key for r in resorts}) == len(resorts)
    assert fold('Schöß-Bahn 1') == 'schossbahn1'


@pytest.fixture
def built(tmp_path):
    (tmp_path / 'runs').write_text(json.dumps(run('5', ref='1')))
    (tmp_path / 'lifts').write_text(json.dumps(lift('1', areas=('a', 'b'))) + '\n')
    index = json.loads(build_status([resort([Thing('Bahn', (1200, 1000, 1400))])], tmp_path / 'runs', tmp_path / 'lifts', tmp_path / 'out').read_text())
    return tmp_path, index


def test_each_area_gets_its_file_and_only_new_ones_are_uploaded(built):
    folder, index = built
    assert set(index) == {'a', 'b'} and index['a'] == index['b']  # the same resort in both: one file
    doc = {'areas': [{'id': 'a'}, {'id': 'c'}], 'more': [{'id': 'b'}]}
    mark_status([*doc['areas'], *doc['more']], index)
    assert 'status' not in doc['areas'][1] and status_hashes(doc) == {index['a']}
    client = LocalClient(folder / 'bucket')
    assert upload_cards(client, 'b', folder / 'out', status_hashes(doc), prefix='status/') == 1
    assert upload_cards(client, 'b', folder / 'out', status_hashes(doc), prefix='status/') == 0
    assert (folder / 'bucket' / 'status' / f'{index["a"]}.json').exists()
    assert prune_cards(client, 'b', set(), prefix='status/') == 1


def test_a_recorded_area_says_what_its_page_calls_a_slope(tmp_path):
    (tmp_path / 'runs').write_text('\n'.join(json.dumps(run(k, ref=ref)) for k, ref in (('1', '9'), ('2', '9;10'), ('3', '7'))))
    (tmp_path / 'lifts').write_text('')
    slopes = [Thing('9 Olperer', (2040, 1800, 2000)), Thing('7', (1020, 1800, 2000))]
    out = tmp_path / 'out'
    index = json.loads(build_status([resort(slopes=slopes)], tmp_path / 'runs', tmp_path / 'lifts', out).read_text())
    ids = {'a': {'10 · Gletscher': ['2' * 40], '9 · Olperer': ['1' * 40, '2' * 40]}, 'elsewhere': {}}
    named = name_runs(out, index, ids)
    assert json.loads((out / f'{named["a"]}.json').read_text())['resorts'][0]['runs'] == {'9 Olperer': ['9 · Olperer', '10 · Gletscher']}
    assert named['a'] != index['a'] and name_runs(out, index, {}) == index
