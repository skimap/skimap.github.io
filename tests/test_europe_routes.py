import hashlib
import json
import math
import shutil
from pathlib import Path

import pytest

from tools import europe_routes
from tools.europe_routes import (area_docs, build_eu_routes, height_profile, prune_area_routes,
                                 upload_area_routes)
from tools.stage_cache import StageCache
from tools.upload_r2 import LocalClient

M_LAT = 1 / 111194.9
LAT0, LON0 = 47.2, 12.7
SKI, LIFT = 1, 0


def pt(x, y, z=None):
    p = [LON0 + x * M_LAT / math.cos(math.radians(LAT0)), LAT0 + y * M_LAT]
    return p if z is None else p + [z]


def kr(rid, pts, area='A', ref=None, name=None, diff='easy'):
    """A run as europe.keep_run returns it; pts are (x, y, z) metres."""
    return {'id': rid, 'name': name, 'ref': ref, 'diff': diff, 'area': area, 'c': [pt(*p) for p in pts]}


def lf(lid, a, b, areas=('A',)):
    return {'id': lid, 'name': lid, 'type': 'chair_lift', 'areas': list(areas), 'c': [pt(*a), pt(*b)]}


def speed(grade):
    return 5.0


def test_height_profile_gives_grade_per_ten_metres():
    # 100 m straight south with 10 m of fall: 10 % everywhere
    prof = height_profile([pt(0, 100, 2000), pt(0, 0, 1990)])
    assert 9 <= len(prof) <= 11 and all(abs(v - 10.0) < 0.3 for v in prof)


def test_height_profile_treats_a_climb_as_flat():
    prof = height_profile([pt(0, 0, 1990), pt(0, 100, 2000)])
    assert prof and all(v == 0.0 for v in prof)


def test_height_profile_is_none_where_there_are_no_heights():
    # heights only on the first 100 m of 200 m
    prof = height_profile([pt(0, 200, 2010), pt(0, 100, 2000), pt(0, 0)])
    assert prof[0] is not None and prof[-1] is None
    prof = height_profile([pt(0, 100), pt(0, 0)])
    assert len(prof) >= 10 and set(prof) == {None}


def test_area_docs_groups_by_area_skips_and_marks_ski_edges_estimated():
    runs = [kr('r1', [(0, 300, 2300), (100, 150, 2150), (50, 0, 2000)], area='A', ref='1'),
            kr('r2', [(200, 500, 2500), (0, 300, 2300)], area='A', ref='2'),
            kr('r3', [(0, 300, 2300), (0, 0, 2000)], area='B'),
            kr('r4', [(0, 300, 2300), (0, 0, 2000)], area='C')]
    lifts = [lf('L1', (-300, 0), (0, 300), areas=('A', 'B')), lf('L2', (0, 0), (0, 300), areas=('C',))]
    docs = area_docs(runs, lifts, speed, skip={'C'})
    assert set(docs) == {'A', 'B'}
    for doc in docs.values():
        assert doc['format'] == 2
        ski = [e for e in doc['edges'] if e[2] == SKI]
        assert ski and all(e[5] == 1 for e in ski)
    names = lambda d: [r[0] for r in d['runs']]  # noqa: E731
    assert 'L1' in names(docs['A']) and 'L1' in names(docs['B'])  # a lift with two areas is in both
    assert 'L2' not in names(docs['A']) + names(docs['B'])
    assert any(e[2] == LIFT for e in docs['B']['edges'])


def test_area_docs_tell_the_steepest_100_m_from_the_slopes_own_heights():
    runs = [kr('r1', [(0, 600, 2240), (0, 300, 2180), (0, 200, 2130), (0, 0, 2090)])]
    e, = [e for e in area_docs(runs, [], speed, skip=set())['A']['edges'] if e[2] == 1]
    assert e[4] == 20.0 and e[10] == pytest.approx(50, abs=1) and e[11] == pytest.approx(300, abs=10)


def test_area_docs_mark_a_lift_that_takes_people_back():
    lifts = [{**lf('L1', (-300, 0), (0, 300)), 'back': True}, lf('L2', (0, 0), (0, 300))]
    runs = area_docs([kr('r', [(0, 300, 1900), (0, 0, 1800)])], lifts, speed, skip=set())['A']['runs']
    assert [len(r) for r in runs] == [2, 3, 2]


def test_area_docs_grades_come_from_the_run_heights():
    steep = kr('r1', [(0, 200, 2200), (0, 0, 2100)], diff='easy')   # 50 %
    (doc,) = area_docs([steep], [], speed, skip=set()).values()
    (e,) = [e for e in doc['edges'] if e[2] == SKI]
    assert 45 <= e[4] <= 55


def test_a_run_drawn_uphill_is_routed_downhill_with_a_positive_grade():
    up = kr('r1', [(0, 0, 1900), (0, 200, 2000)])   # drawn bottom to top
    (doc,) = area_docs([up], [], speed, skip=set()).values()
    (e,) = [e for e in doc['edges'] if e[2] == SKI]
    top, bottom = doc['nodes'][e[0]], doc['nodes'][e[1]]
    assert top[1] > bottom[1] and 45 <= e[4] <= 55


def test_area_docs_runs_without_heights_still_route():
    run = {**kr('r1', [(0, 200, 0), (0, 0, 0)]), 'c': [pt(0, 200), pt(0, 0)]}
    (doc,) = area_docs([run], [], speed, skip=set()).values()
    assert any(e[2] == SKI and e[5] == 1 for e in doc['edges'])


def _write(path, rows):
    path.write_text(''.join(json.dumps(r) + '\n' for r in rows))
    return path


def _inputs(tmp_path):
    runs = _write(tmp_path / 'runs.jsonl', [
        kr('r1', [(0, 300, 2300), (50, 0, 2000)], area='A'), kr('r2', [(500, 300, 2300), (500, 0, 2000)], area='B')])
    lifts = _write(tmp_path / 'lifts.jsonl', [lf('L1', (-300, 0), (0, 300), areas=('A',))])
    return runs, lifts


def test_build_eu_routes_writes_index_and_content_addressed_files(tmp_path):
    runs, lifts = _inputs(tmp_path)
    index, files = build_eu_routes(runs, lifts, speed, set(), tmp_path / 'out')
    assert index.name == 'routes-eu.json'
    doc = json.loads(index.read_text())
    assert doc['format'] == 1 and [r[0] for r in doc['areas']] == ['A', 'B']
    for aid, w, s, e, n, h in doc['areas']:
        assert w <= e and s < n and len(h) == 16
        assert all(len(str(v).split('.')[-1]) <= 5 for v in (w, s, e, n))
        data = files[h].read_bytes()
        assert hashlib.sha1(data).hexdigest()[:16] == h
        assert json.loads(data)['format'] == 2
    assert doc['areas'][0][1] < LON0 < doc['areas'][0][3]  # the box holds the area's lift and run
    assert set(files) == {r[5] for r in doc['areas']}


def test_build_eu_routes_is_deterministic(tmp_path):
    runs, lifts = _inputs(tmp_path)
    a, _ = build_eu_routes(runs, lifts, speed, set(), tmp_path / 'one')
    b, _ = build_eu_routes(runs, lifts, speed, set(), tmp_path / 'two')
    assert a.read_bytes() == b.read_bytes()


def test_build_eu_routes_skips_tracked_areas(tmp_path):
    runs, lifts = _inputs(tmp_path)
    index, files = build_eu_routes(runs, lifts, speed, {'A'}, tmp_path / 'out')
    assert [r[0] for r in json.loads(index.read_text())['areas']] == ['B'] and len(files) == 1


def _counted(monkeypatch):
    """The areas whose routes are really made, by the first run's id."""
    made, inner = [], europe_routes.routes_doc
    monkeypatch.setattr(europe_routes, 'routes_doc', lambda feats, *a, **k: (
        made.append(feats[0]['properties']['id']), inner(feats, *a, **k))[1])
    return made


def _cached_build(tmp_path, cache, out='cached', made_by='speeds 1'):
    shutil.rmtree(tmp_path / out, ignore_errors=True)
    index, files = build_eu_routes(tmp_path / 'runs.jsonl', tmp_path / 'lifts.jsonl', speed, set(), tmp_path / out,
                                   cache, made_by)
    return index.read_bytes(), {h: p.read_bytes() for h, p in files.items()}


def test_only_the_areas_that_changed_are_made_again(tmp_path, monkeypatch, capsys):
    runs, lifts = _inputs(tmp_path)
    made = _counted(monkeypatch)
    first = _cached_build(tmp_path, StageCache(tmp_path / 'cache'))
    assert made == ['r1', 'r2'] and 'eu routes: 2 areas, 0 from the cache' in capsys.readouterr().out
    made.clear()
    assert _cached_build(tmp_path, StageCache(tmp_path / 'cache')) == first and made == []
    assert 'eu routes: 2 areas, 2 from the cache' in capsys.readouterr().out
    # a new resort in front of the others, and a lift moved in B
    _write(runs, [kr('r0', [(900, 300, 2300), (900, 0, 2000)], area='0'), *map(json.loads, runs.read_text().splitlines())])
    _write(lifts, [*map(json.loads, lifts.read_text().splitlines()), lf('L2', (500, 0), (500, 300), areas=('B',))])
    cache = StageCache(tmp_path / 'cache')
    third = _cached_build(tmp_path, cache)
    assert made == ['r0', 'r2']
    assert third == _cached_build(tmp_path, None, 'uncached')
    assert cache.sweep() == 1 and len(list((tmp_path / 'cache' / 'eu-routes').iterdir())) == 3  # B as it was is gone


def test_other_speeds_make_every_area_again(tmp_path, monkeypatch):
    _inputs(tmp_path)
    made = _counted(monkeypatch)
    _cached_build(tmp_path, StageCache(tmp_path / 'cache'))
    _cached_build(tmp_path, StageCache(tmp_path / 'cache'), made_by='speeds 2')
    assert made == ['r1', 'r2'] * 2


def test_an_area_that_fails_is_tried_again_and_one_without_a_way_is_kept(tmp_path, monkeypatch):
    _inputs(tmp_path)
    inner, asked = europe_routes.routes_doc, []

    def routes_doc(feats, *a, **k):
        asked.append(feats[0]['properties']['id'])
        if asked[-1] == 'r1':
            raise ValueError('bad area')
        return {**inner(feats, *a, **k), 'edges': []}

    monkeypatch.setattr(europe_routes, 'routes_doc', routes_doc)
    for _ in range(2):
        index, files = _cached_build(tmp_path, StageCache(tmp_path / 'cache'))
        assert json.loads(index)['areas'] == [] and files == {}
    assert asked == ['r1', 'r2', 'r1']


def test_the_compare_run_makes_every_area_and_names_the_one_that_differs(tmp_path, monkeypatch):
    _inputs(tmp_path)
    _cached_build(tmp_path, StageCache(tmp_path / 'cache'))
    made = _counted(monkeypatch)
    same = StageCache(tmp_path / 'cache', compare=True)
    _cached_build(tmp_path, same)
    assert made == ['r1', 'r2'] and same.differences == []
    counted = europe_routes.routes_doc
    monkeypatch.setattr(europe_routes, 'routes_doc', lambda feats, *a, **k: {
        **counted(feats, *a, **k), **({'extra': 1} if feats[0]['properties']['id'] == 'r2' else {})})
    other = StageCache(tmp_path / 'cache', compare=True)
    _cached_build(tmp_path, other)
    assert other.differences == ['eu-routes B: area.json']


def _files(tmp_path, *hashes):
    out = {}
    for h in hashes:
        p = tmp_path / f'{h}.json'
        p.write_bytes(h.encode())
        out[h] = p
    return out


def test_upload_uploads_only_missing_keys(tmp_path):
    client = LocalClient(tmp_path / 'bucket')
    client.put_object(Bucket='b', Key='routes/eu/aaaa.json', Body=b'old')
    (tmp_path / 'f').mkdir()
    n = upload_area_routes(client, 'b', _files(tmp_path / 'f', 'aaaa', 'bbbb'))
    assert n == 1
    assert (tmp_path / 'bucket/routes/eu/aaaa.json').read_bytes() == b'old'  # not overwritten
    assert (tmp_path / 'bucket/routes/eu/bbbb.json').read_bytes() == b'bbbb'


def test_prune_deletes_keys_not_kept_under_routes_eu_only(tmp_path):
    client = LocalClient(tmp_path / 'bucket')
    for k in ('routes/eu/aaaa.json', 'routes/eu/bbbb.json', 'routes/eu/cccc.json', 'routes.json', 'v/1/routes.json'):
        client.put_object(Bucket='b', Key=k, Body=b'x')
    deleted = prune_area_routes(client, 'b', {'aaaa', 'cccc'})
    assert deleted == ['routes/eu/bbbb.json']
    left = sorted(p.relative_to(tmp_path / 'bucket').as_posix() for p in (tmp_path / 'bucket').rglob('*') if p.is_file())
    assert left == ['routes.json', 'routes/eu/aaaa.json', 'routes/eu/cccc.json', 'v/1/routes.json']


def test_nodes_take_their_heights_from_the_slopes():
    docs = area_docs([kr('r1', [(0, 300, 2300), (0, 0, 2000)])], [lf('L1', (0, 5), (900, 300))], speed, skip=set())
    doc = docs['A']
    by_y = {round((n[1] - LAT0) / M_LAT, -1): z for n, z in zip(doc['nodes'], doc['z']) if n[0] < LON0 + 0.001}
    assert by_y == {300: 2300, 0: pytest.approx(2002, abs=3)}
    assert [z for n, z in zip(doc['nodes'], doc['z']) if n[0] > LON0 + 0.001] == [None]  # the lift's top is at no slope


def test_nodes_have_no_heights_where_the_slopes_have_none():
    doc = area_docs([kr('r1', [(0, 300), (0, 0)])], [], speed, skip=set())['A']
    assert doc['z'] == [None] * len(doc['nodes'])


def test_an_edge_names_its_slope_or_lift():
    doc = area_docs([kr('r1', [(0, 300, 2300), (0, 0, 2000)])], [lf('L1', (0, 0), (0, 300))], speed, skip=set())['A']
    assert {(e[2], *(doc['lines'][i] for i in e[8])) for e in doc['edges']} == {(SKI, 'r1'), (LIFT, 'L1')}


def test_an_ungroomed_route_of_an_area_is_marked():
    doc = area_docs([{**kr('w', [(0, 300, 2300), (0, 0, 2000)]), 'wild': True}, kr('r1', [(400, 300, 2300), (400, 0, 2000)])], [], speed, skip=set())['A']
    assert {doc['lines'][e[8][0]]: e[9:] for e in doc['edges'] if e[2] == SKI} == {'w': [1, 100, 0], 'r1': [0, 100, 0]}
