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
