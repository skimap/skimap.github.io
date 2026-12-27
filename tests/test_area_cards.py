import json

from tools.area_cards import build_cards, card, card_hashes, mark_cards, prune_cards, upload_cards
from tools.upload_r2 import LocalClient

M = 1 / 111_195  # degrees of latitude in a metre


def run(rid, name=None, ref=None, diff='easy', x=0.0, top=2000.0, drop=200.0, metres=1000, area='a'):
    """Straight down to the south, x degrees east."""
    return {'id': rid, 'name': name, 'ref': ref, 'diff': diff, 'area': area,
            'c': [[11 + x, 47 - k * metres / 10 * M, top - k * drop / 10] for k in range(11)]}


def test_a_card_lists_the_named_runs_as_steep_as_the_terrain():
    got = card('a', [run('1', 'Tal', '5'), run('2', 'Tal', '5', top=1800, metres=500, drop=200), run('3', 'Zirbe', diff='advanced', x=.01), run('4', x=.02)])
    assert [r['name'] for r in got['runs']] == ['5 · Tal', 'Zirbe']  # the nameless link beside them is left out
    tal = got['runs'][0]
    assert (tal['signed'], tal['avg'], tal['max'], tal['drop'], tal['at']) == (0, 27, 40, 400, '1')
    assert abs(tal['len'] - 1500) < 5 and tal['c'][0] == 11 and abs(tal['c'][1] - (47 - 500 * M)) < 1e-4
    assert got['runs'][1]['signed'] == 2
    assert got['box'] == [11, round(47 - 1000 * M, 5), 11.02, 47]


def test_where_no_run_has_a_name_all_are_listed():
    got = card('a', [run('1'), run('2', x=.01, diff=None)])
    assert [(r['name'], r['signed']) for r in got['runs']] == [(None, 0), (None, None)]


def test_a_cliff_in_the_terrain_model_is_no_steepness():
    r = card('a', [run('1', 'Wand', drop=1500)])['runs'][0]
    assert (r['avg'], r['max']) == (100, None)


def test_runs_without_heights_make_no_card():
    flat = run('1', 'Tal')
    flat['c'] = [p[:2] for p in flat['c']]
    assert card('a', [flat]) is None


def test_only_new_cards_are_uploaded_and_only_named_ones_stay(tmp_path):
    runs = tmp_path / 'runs.jsonl'
    runs.write_text(''.join(json.dumps(r) + '\n' for r in (run('1', 'Tal'), run('2', 'Berg', area='b'), run('3', 'Hang', area='c'))))
    index = json.loads(build_cards(runs, {'a', 'b'}, tmp_path / 'cards').read_text())
    assert set(index) == {'a', 'b'} and index['a'][1] == 1  # c is recorded
    doc = {'areas': [{'id': 'a'}, {'id': 'b'}, {'id': 'c'}]}
    mark_cards(doc['areas'], index)
    assert 'card' not in doc['areas'][2] and card_hashes(doc) == {index['a'][0], index['b'][0]}
    client = LocalClient(tmp_path / 'bucket')
    assert upload_cards(client, 'b', tmp_path / 'cards', card_hashes(doc)) == 2
    assert upload_cards(client, 'b', tmp_path / 'cards', card_hashes(doc)) == 0
    assert json.loads((tmp_path / 'bucket' / 'cards' / 'eu' / f'{index["a"][0]}.json').read_text())['id'] == 'a'
    assert prune_cards(client, 'b', {index['a'][0]}) == 1
    assert [p.stem for p in (tmp_path / 'bucket' / 'cards' / 'eu').iterdir()] == [index['a'][0]]
