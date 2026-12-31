from tools.rungroups import RunGroup, group_runs, run_label, size_key

M = 1 / 111195  # about one metre in degrees of latitude


def feat(pid, metres, area='a', ref=None, name=None, diff=None):
    return {'type': 'Feature', 'properties': {'id': pid, 'area': area, 'ref': ref, 'name': name, 'difficulty': diff},
            'geometry': {'type': 'LineString', 'coordinates': [[10, 46], [10, 46 + metres * M]]}}


def test_run_label():
    assert run_label('18', 'Märchenwald') == '18 · Märchenwald'
    assert run_label('18', None) == '18'
    assert run_label(None, 'X') == 'X'
    assert run_label(None, None) is None
    assert run_label('18', '18') == '18'


def test_same_area_and_ref_join_and_sum():
    groups, pg = group_runs([feat('p1', 100, ref='18'), feat('p2', 200, ref='18')])
    assert len(groups) == 1
    assert groups[0].pieces == ['p1', 'p2'] and groups[0].label == '18'
    assert abs(groups[0].length_m - 300) < 1
    assert pg == {'p1': [0], 'p2': [0]}


def test_other_area_is_other_group():
    groups, _ = group_runs([feat('p1', 100, 'a', '18'), feat('p2', 100, 'b', '18')])
    assert len(groups) == 2


def test_multi_ref_piece_in_both_groups():
    groups, pg = group_runs([feat('p1', 100, ref='5;18'), feat('p2', 100, ref='18')])
    assert sorted(g.ref for g in groups) == ['18', '5']
    assert len(pg['p1']) == 2 and len(pg['p2']) == 1


def test_unnamed_pieces_stay_apart():
    groups, _ = group_runs([feat('p1', 100), feat('p2', 100)])
    assert len(groups) == 2 and groups[0].label is None


def test_grade_of_longest_share():
    groups, _ = group_runs([feat('p1', 300, ref='7', diff='intermediate'), feat('p2', 100, ref='7', diff='easy')])
    assert groups[0].grade == 1


def test_size_key():
    big = RunGroup(1, None, None, None, None, [], 2000)
    small = RunGroup(0, None, None, None, None, [], 500)
    assert sorted([small, big], key=size_key) == [big, small]
    a = RunGroup(0, None, None, None, None, [], 500, passes=1)
    b = RunGroup(1, None, None, None, None, [], 500, passes=5)
    assert sorted([a, b], key=size_key) == [b, a]


def test_arealess_same_ref_far_apart_are_two_groups():
    far = feat('p2', 100, area=None, ref='1')
    far['geometry']['coordinates'] = [[11.5, 46], [11.5, 46.001]]  # about 100 km east
    groups, _ = group_runs([feat('p1', 100, area=None, ref='1'), far])
    assert len(groups) == 2


def test_arealess_touching_pieces_join():
    b = feat('p2', 100, area=None, ref='1')
    b['geometry']['coordinates'] = [[10, 46 + 100 * M], [10, 46 + 200 * M]]
    groups, _ = group_runs([feat('p1', 100, area=None, ref='1'), b])
    assert len(groups) == 1


def _chain():
    out = {}
    for pid, k in (('A', 0), ('B', 1), ('C', 2)):
        f = feat(pid, 100, area=None, ref='1')
        f['geometry']['coordinates'] = [[10, 46 + 100 * k * M], [10, 46 + 100 * (k + 1) * M]]
        out[pid] = f
    return out


def test_arealess_chain_is_order_independent():
    ch = _chain()
    for order in ('ACB', 'CAB', 'ABC'):
        groups, _ = group_runs([ch[c] for c in order])
        assert len(groups) == 1 and abs(groups[0].length_m - 300) < 1


def test_comma_joined_refs_split():  # C2: OpenSkiData joins refs with ", "
    groups, pg = group_runs([feat('p1', 100, ref='5, 18'), feat('p2', 100, ref='18'), feat('p3', 100, ref='5')])
    assert sorted(g.ref for g in groups) == ['18', '5']
    assert len(pg['p1']) == 2 and len(pg['p2']) == 1 and len(pg['p3']) == 1
    assert {g.ref: round(g.length_m) for g in groups} == {'18': 200, '5': 200}


def test_circuit_names_in_ref_are_not_refs():
    p = feat('p1', 100, ref='The Challenge, Leogang-Runde, 222', name='Sonnkogelabfahrt')
    q = feat('p2', 100, ref='The Challenge, Leogang-Runde', name='Spielberghaus')
    groups, pg = group_runs([p, q])
    assert [g.ref for g in groups if g.ref] == ['222']
    assert len(pg['p1']) == 1 and len(pg['p2']) == 1
    # the circuit-only piece falls back to its name; it does not make a "The Challenge" run
    assert sorted(g.label for g in groups) == ['222 · Sonnkogelabfahrt', 'Spielberghaus']


def test_piste_ref_shapes():
    groups, _ = group_runs([feat(f'p{i}', 100, ref=r) for i, r in enumerate(['5a', 'S1', 'B12b', '1;2'])])
    assert sorted(g.ref for g in groups) == ['1', '2', '5a', 'B12b', 'S1']


def test_name_only_piece_folds_into_its_numbered_run():  # I3
    groups, pg = group_runs([feat('p1', 100, ref='5a', name='Safari'), feat('p2', 100, name='Safari')])
    assert len(groups) == 1 and groups[0].label == '5a · Safari'
    assert pg == {'p1': [0], 'p2': [0]} and abs(groups[0].length_m - 200) < 1


def test_name_only_piece_stays_apart_when_ambiguous_or_other_area():
    groups, _ = group_runs([feat('p1', 100, ref='5', name='Safari'), feat('p2', 100, ref='6', name='Safari'),
                            feat('p3', 100, name='Safari'), feat('p4', 100, area='b', name='Safari')])
    assert len(groups) == 4


def test_name_only_arealess_piece_joins_only_a_touching_ref_run():
    near = feat('p2', 100, area=None, name='Safari')
    near['geometry']['coordinates'] = [[10, 46 + 100 * M], [10, 46 + 200 * M]]
    far = feat('p3', 100, area=None, name='Safari')
    far['geometry']['coordinates'] = [[11.5, 46], [11.5, 46.001]]
    groups, pg = group_runs([feat('p1', 100, area=None, ref='5', name='Safari'), near, far])
    assert pg['p1'] == pg['p2'] and pg['p3'] != pg['p1'] and len(groups) == 2


def _label(pieces):
    groups, _ = group_runs(pieces)
    return sorted(g.label for g in groups)


def test_label_is_number_plus_the_most_specific_name():  # I4
    pieces = [feat(f'x{i}', 100, ref=f'{i}', name='The Challenge, Leogang-Runde, Run %d' % i) for i in range(3)]
    pieces.append(feat('y', 100, ref='222', name='The Challenge, Leogang-Runde, Sonnkogelabfahrt'))
    assert _label(pieces)[0] == '0 · Run 0' and '222 · Sonnkogelabfahrt' in _label(pieces)


def test_label_of_a_long_circuit_name():
    long_name = ('Sellaronda Arancione, Sellaronda orange, Sellaronda Verde, Sellaronda green, '
                 'Grande Guerra in senso orario')
    others = [feat(f'o{i}', 100, name='Sellaronda Arancione, Sellaronda orange, Sellaronda Verde, Sellaronda green, Col Rodella %d' % i)
              for i in range(2)]
    labels = _label([feat('p', 100, name=long_name)] + others)
    assert 'Grande Guerra in senso orario' in labels and all(len(l) < 40 for l in labels)


def test_label_without_comma_is_unchanged():
    assert _label([feat('p', 100, ref='18', name='Märchenwald')]) == ['18 · Märchenwald']


def test_a_stretch_shared_by_runs_does_not_give_one_the_name_of_the_other():
    # Piancavallo: 6 is the Busa Grande and has more pieces than 11, whose name was therefore the rarer one
    pieces = [feat('a', 900, ref='6', name='Busa Grande'), feat('b', 100, ref='6', name='Busa Grande'),
              feat('c', 900, ref='11', name='Nazionale Bassa'), feat('d', 200, ref='4b', name='Sauc Basso'),
              feat('e', 100, ref='4b', name='Sauc Basso'),
              feat('s', 50, ref='11, 6, 4b', name='Nazionale Bassa, Busa Grande, Sauc Basso')]
    for order in (pieces, pieces[::-1]):
        assert _label(order) == ['11 · Nazionale Bassa', '4b · Sauc Basso', '6 · Busa Grande']


def test_numbers_and_names_of_a_shared_stretch_go_in_pairs():
    assert _label([feat('s', 50, ref='8, 7', name='Sole, Tublat')]) == ['7 · Tublat', '8 · Sole']
    # 'a' is no piste number here, but it has its name in the list like the others
    assert _label([feat('s', 50, ref='4b, a', name='Sauc Basso, Skiweg Sauc'),
                   feat('t', 50, name='Sauc Basso'), feat('u', 50, name='Sauc Basso')])[0] == '4b · Sauc Basso'


def test_names_that_do_not_pair_up_count_only_for_a_run_without_its_own():
    pieces = [feat('a', 100, ref='5', name='Safari'), feat('b', 100, ref='5', name='Safari'),
              feat('s', 50, ref='5, 6', name='Rosa')]
    assert _label(pieces) == ['5 · Safari', '6 · Rosa']


def test_a_circuit_piece_that_joins_a_numbered_run_by_name():
    pieces = [feat('a', 100, ref='4', name='The Challenge, Safari'),
              feat('b', 100, ref='The Challenge, Leogang-Runde', name='The Challenge, Safari')]
    groups, _ = group_runs(pieces)
    assert len(groups) == 1 and groups[0].ref == '4' and len(groups[0].pieces) == 2
