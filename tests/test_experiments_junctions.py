"""Junction experiments E1, E2 and E9: the scorer and the methods, on synthetic data only."""
import json
import sys
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest
from scipy import ndimage

SEG = Path(__file__).resolve().parents[1] / 'experiments' / 'segments'
sys.path[:0] = [str(SEG), str(SEG / 'e0')]
import score  # noqa: E402


# ---- scorer

def lonlat(x, y):
    """Metres around the Hochkar centre."""
    lon, lat = score.frame('hochkar').lonlat(x, y)
    return lon, lat


@pytest.fixture
def e0(tmp_path, monkeypatch):
    spots = {'01': (0, 0, 'yes'), '02': (200, 0, 'no'), '03': (400, 0, 'unsure'), '04': (600, 0, None),
             '05': (800, 0, 'yes'), '06': (1000, 0, 'yes')}
    places = [{'id': f'hochkar-{k}', 'split': 'tune', 'kind': 'join', 'lon': lonlat(x, y)[0], 'lat': lonlat(x, y)[1]}
              for k, (x, y, _) in spots.items()]
    a = {f'hochkar-{k}': {'a': ans} for k, (_, _, ans) in spots.items() if ans}
    (tmp_path / 'places.json').write_text(json.dumps(places))
    (tmp_path / 'answers.json').write_text(json.dumps({'a': a, 'b': {'hochkar-06': {'a': 'no'}}}))
    monkeypatch.setattr(score, 'E0', tmp_path)


def test_unanswered_unsure_and_disputed_places_are_not_scored(e0):
    assert [p['id'][-2:] for p in score.places('hochkar')] == ['01', '02', '05']


def test_two_points_near_a_place_find_it_once(e0):
    got = score.score([lonlat(10, 0), lonlat(-20, 0)], 'hochkar')
    assert (got['hits'], got['yes'], got['false'], got['n']) == (1, 2, 0, 2)
    assert got['recall'] == .5 and got['precision'] == 1.0


def test_a_point_between_two_places_counts_for_the_nearest_only(tmp_path, monkeypatch):
    spots = {'01': (0, 0), '02': (50, 0)}
    (tmp_path / 'places.json').write_text(json.dumps(
        [{'id': f'hochkar-{k}', 'lon': lonlat(*xy)[0], 'lat': lonlat(*xy)[1]} for k, xy in spots.items()]))
    (tmp_path / 'answers.json').write_text(json.dumps({'a': {f'hochkar-{k}': {'a': 'yes'} for k in spots}, 'b': {}}))
    monkeypatch.setattr(score, 'E0', tmp_path)
    assert score.score([lonlat(20, 0)], 'hochkar')['found'] == ['hochkar-01']    # 20 m and 30 m away
    assert score.score([lonlat(30, 0)], 'hochkar')['found'] == ['hochkar-02']


def test_the_40_m_rule(e0):
    assert score.score([lonlat(39, 0)], 'hochkar')['hits'] == 1
    assert score.score([lonlat(41, 0)], 'hochkar')['hits'] == 0


def test_a_wrong_place_counts_against_precision(e0):
    got = score.score([lonlat(0, 0), lonlat(200, 5), lonlat(400, 0), lonlat(600, 0)], 'hochkar')
    assert (got['false'], got['precision']) == (1, .5)


def test_no_points(e0):
    got = score.score([], 'hochkar')
    assert got['recall'] == 0 and got['precision'] is None


@pytest.mark.parametrize('key', ['kaprun', 'nassfeld'])
def test_kept_back_resorts_are_refused(key):
    with pytest.raises(PermissionError):
        score.places(key)
    with pytest.raises(PermissionError):
        score.score([], key)
    with pytest.raises(PermissionError):
        score.run(None, key, '/nowhere')


def test_final_refuses_without_the_flag(monkeypatch):
    import final
    monkeypatch.setattr(score, 'run', lambda *a, **k: pytest.fail('a resort was loaded'))
    for argv in ([], ['work', 'runs.geojson'], ['work', 'runs.geojson', '--yes']):
        with pytest.raises(SystemExit) as e:
            final.main(argv)
        assert e.value.code not in (0, None)


def test_final_with_the_flag_scores_the_kept_back_resorts_once_each(monkeypatch, capsys):
    import final
    ran = []
    monkeypatch.setattr(score, 'run', lambda find, key, *a, **k: (ran.append((key, k['final'])), ([], 0.0))[1])
    monkeypatch.setattr(score, 'score', lambda pts, key, final=False:
                        {'n': 0, 'hits': 0, 'yes': 0, 'false': 0, 'missed': [], 'wrong': []})
    final.main(['work', 'runs.geojson', final.FLAG])
    assert sorted(ran) == sorted([('kaprun', True), ('nassfeld', True)] * 4)   # baseline and three methods
    assert capsys.readouterr().out.count('\n') == 8


# ---- methods, on synthetic passes

def area(*groups, seed=0, width=8.0):
    """groups: (number of passes, corner points). Passes ski the line, side by side, downhill."""
    rng = np.random.default_rng(seed)
    xy, z, who = [], [], []
    k = 0
    for n, pts in groups:
        pts = np.asarray(pts, float)
        d = np.r_[0, np.cumsum(np.hypot(*np.diff(pts, axis=0).T))]
        at = np.arange(0, d[-1], 5.0)
        line = np.stack([np.interp(at, d, pts[:, 0]), np.interp(at, d, pts[:, 1])], 1)
        line = ndimage.gaussian_filter1d(line, 4, axis=0, mode='nearest')
        v = np.gradient(line, axis=0)
        side = np.stack([-v[:, 1], v[:, 0]], 1) / np.hypot(*v.T)[:, None]
        for i in range(n):
            off = (i - (n - 1) / 2) * 3 + rng.normal(0, 1)
            xy.append(line + side * off)
            z.append(2000 - .15 * at)
            who += [k] * len(at)
            k += 1
    xy = np.vstack(xy)
    a = SimpleNamespace(xy=xy, pass_id=np.array(who))
    x0, y0 = xy.min(0) - 30
    nx, ny = ((xy.max(0) - xy.min(0) + 60) / 3).astype(int) + 1
    near = np.zeros((ny, nx), bool)
    near[((xy[:, 1] - y0) / 3).astype(int), ((xy[:, 0] - x0) / 3).astype(int)] = True
    mask = ndimage.distance_transform_edt(~near) * 3 <= width
    return a, np.concatenate(z), mask, x0, y0, 3.0


TRUNK = [(0, 0), (0, -600)]
MERGE = area((5, TRUNK), (4, [(-220, -80), (-30, -270), (0, -320), (0, -600)]))
SPLIT = area((5, TRUNK), (4, [(0, 0), (0, -280), (30, -330), (220, -520)]))
PARALLEL = area((5, TRUNK), (5, [(50, 0), (50, -600)]))
BEND = area((6, [(0, 0), (0, -300), (300, -300)]))
STARTS_MID = area((5, TRUNK), (4, [(8, -300), (8, -600)]))
GENTLE = area((5, TRUNK), (4, [(0, 0), (0, -250), (140, -600)]))


def found(method, got, spot=None, within=60):
    import importlib
    pts = np.array(importlib.import_module(method).find(*got), float).reshape(-1, 2)
    if spot is None:
        return len(pts)
    return bool(len(pts)) and np.hypot(*(pts - spot).T).min() <= within


@pytest.mark.parametrize('method', ['e1_passset', 'e2_layers', 'e9_next'])
def test_a_side_line_that_joins_is_found(method):
    assert found(method, MERGE, (0, -300))


@pytest.mark.parametrize('method', ['e1_passset', 'e2_layers', 'e9_next'])
def test_a_side_line_that_leaves_is_found(method):
    assert found(method, SPLIT, (0, -300))


@pytest.mark.parametrize('method', ['e1_passset', 'e2_layers', 'e9_next'])
@pytest.mark.parametrize('scene', [PARALLEL, BEND], ids=['parallel', 'bend'])
def test_no_junction_where_lines_only_run_side_by_side_or_bend(method, scene):
    assert found(method, scene) == 0


def test_recordings_that_start_mid_slope_are_not_a_join():
    assert found('e1_passset', STARTS_MID) == 0


def test_a_gentle_fork_is_found_by_the_next_steps():
    assert found('e9_next', GENTLE, (20, -300), within=90)


def test_recordings_that_start_mid_slope_are_not_a_join_for_the_next_steps():
    assert found('e9_next', STARTS_MID) == 0


ONE_LEAVES = area((4, TRUNK), (1, [(0, 0), (0, -280), (30, -330), (220, -520)]))
TWO_LEAVE = area((4, TRUNK), (2, [(0, 0), (0, -280), (30, -330), (220, -520)]))


def official(*pts):
    return [SimpleNamespace(id='1', group=None, xy=np.array(pts, float))]


def test_the_next_steps_need_two_passes_each_way():
    assert found('e9_next', ONE_LEAVES) == 0
    assert found('e9_next', TWO_LEAVE, (0, -300))


@pytest.mark.parametrize('scene,side', [
    (area((4, TRUNK), (1, [(-220, -80), (-30, -270), (0, -320), (0, -600)])), [(-220, -80), (-30, -270), (0, -320)]),
    (ONE_LEAVES, [(0, -280), (30, -330), (220, -520)])], ids=['joins', 'leaves'])
def test_one_side_pass_counts_only_on_an_official_run(scene, side):
    import e9_next
    assert len(e9_next.find(*scene)) == 0
    assert len(e9_next.find(*scene, runs=official((900, 0), (900, -600)))) == 0    # a run somewhere else
    pts = np.array(e9_next.find(*scene, runs=official(*side))).reshape(-1, 2)
    assert len(pts) and np.hypot(*(pts - (0, -300)).T).min() <= 90


def test_skiing_across_the_slope_is_not_time_outside_it():
    import e1_passset as e1
    across = np.stack([np.arange(-100.0, 0, 5), np.zeros(20)], 1)    # heading east, already on the slope
    down = np.stack([np.zeros(40), -np.arange(0.0, 200, 5)], 1)
    sm = SimpleNamespace(xy=np.vstack([across, down]), w=np.zeros(60, int),
                         h=np.r_[np.zeros(20), np.full(40, -np.pi / 2)])
    arm = SimpleNamespace(path=down, cells=np.arange(60), at=np.r_[np.zeros(20), np.arange(0.0, 200, 5)])
    (_, _, _, joined, left), = e1.stretches(sm, arm, np.arange(60))
    assert joined is None and left is None
