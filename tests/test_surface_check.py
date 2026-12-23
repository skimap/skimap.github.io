import numpy as np
import pytest

from tests.test_surface_correct import fixture, truth_z
from tools.surface.area import M_LAT, M_LON, Points, split_areas, to_xy
from tools.surface import check
from tools.surface.check import _keys, aggregate, drop_one, stability, tilt_flips
from tools.surface.correct import correct_heights
from tools.tilemath import load_config

CFG = load_config()['surface']
ON = dict(CFG, dem_rescue=True)


def synthetic_points(n_pass=8, seed=0):
    """Noisy passes on a 20% plane, 16 m apart across, every 7 m along."""
    rng = np.random.default_rng(seed)
    lon0, lat0 = 12.0, 47.0
    d, lon, lat, ele, t = [], [], [], [], []
    for k in range(n_pass):
        y = 300.0 - np.arange(int(600 // 7) + 1) * 7.0
        x = np.full(len(y), -8.0 + 16.0 * k / (n_pass - 1))
        lon.append(lon0 + x / (M_LON * np.cos(np.radians(lat0))))
        lat.append(lat0 + y / M_LAT)
        ele.append(2000 + 0.2 * y + rng.normal(0, 1.0, len(y)) + rng.normal(0, 2.0))
        d.append(np.full(len(y), k))
        t.append(np.arange(len(y)) * 2.0)
    cat = np.concatenate
    return Points(cat(d).astype(np.int64), cat(lon), cat(lat), cat(ele), cat(t))


def test_stability_on_synthetic_area_is_small():
    pts = synthetic_points()
    key = split_areas(pts, CFG)[0].key
    deltas = stability(pts, CFG, key)
    assert len(deltas) > 0 and max(deltas) < 0.02


def test_tilt_flip_counts_none_as_no_flip():
    assert tilt_flips(0.08, -0.07) is True
    assert tilt_flips(0.08, 0.02) is False
    assert tilt_flips(0.08, None) is False
    assert tilt_flips(-0.08, -0.01) is False


def test_drop_one_has_no_tilt_cases_on_a_plane_without_tilt():
    cases = drop_one(synthetic_points(), CFG)
    assert cases and all(c['flip'] is None for c in cases)


def fake_dem(a):
    def dem(lon, lat):
        xy = to_xy(a, lon, lat)
        return truth_z(xy[..., 1])
    return dem


def high_pass(drift=0.08):
    return lambda pid, al, z: z + 300 + drift * al if pid == 3 else z


def test_rescue_keeps_a_pass_whose_shape_matches_the_terrain():
    a, truth = fixture(high_pass())
    m = a.pass_id == 3
    assert not correct_heights(a, CFG, fake_dem(a)).reliable[m].any()
    assert not correct_heights(a, ON).reliable[m].any()  # no terrain model given: nothing to test against
    c = correct_heights(a, ON, fake_dem(a))
    assert c.reliable[m].all() and 3 in c.rescued
    assert np.median(np.abs(c.z[m] - truth[m])) < 4 and c.offset[3] > 300


def test_rescue_rejects_a_pass_with_bad_shape():
    rng = np.random.default_rng(1)
    a, _ = fixture(lambda pid, al, z: z + 300 + rng.normal(0, 30, len(z)) if pid == 3 else z)
    m = a.pass_id == 3
    c = correct_heights(a, ON, fake_dem(a))
    assert not c.reliable[m].any() and 3 not in c.rescued


def test_rescue_rejects_a_pass_that_matches_terrain_but_not_its_neighbours():
    # the terrain model is 30 m off here, so a pass lined up with it disagrees with the others
    a, _ = fixture(high_pass())
    base = fake_dem(a)
    c = correct_heights(a, ON, lambda lon, lat: base(lon, lat) + 30)
    assert not c.reliable[a.pass_id == 3].any() and 3 not in c.rescued


# ---- the crop path -------------------------------------------------------------------------

def seg(x0, n=40, avg=0.2, tilt=None, passes=8):
    """A fake segment: n world cells in a column from (x0, 0), 3 m apart."""
    w = np.stack([np.full(n, float(x0)), np.arange(n) * 3.0], axis=1)
    return {'avg': avg, 'tilt': tilt, 'passes': passes, 'w': w}


def lookup(full):
    k = np.concatenate([_keys(f['w']) for f in full])
    s = np.concatenate([np.full(len(f['w']), i) for i, f in enumerate(full)])
    o = np.argsort(k, kind='stable')
    return k[o], s[o]


def test_far_segments_are_not_compared_and_near_ones_are():
    from tools.surface.check import _compare
    near, far = seg(0), seg(1000)
    full = [near, far]
    dropped = np.array([[10.0, 30.0], [10.0, 60.0]])  # 10 m from `near`, 990 m from `far`
    rows = _compare([near, far], [seg(0, avg=0.21), seg(1000)], dropped, CFG, *lookup(full))
    assert [r[0] for r in rows] == [0] and abs(rows[0][1] - 0.01) < 1e-9


def test_a_segment_with_fewer_than_five_passes_is_not_compared():
    from tools.surface.check import _compare
    s = seg(0, passes=4)
    assert _compare([s], [s], np.array([[0.0, 30.0]]), CFG, *lookup([s])) == []


def test_a_segment_that_vanishes_in_the_drop_run_is_unstable():
    from tools.surface.check import _compare
    s = seg(0)
    rows = _compare([s], [seg(500)], np.array([[0.0, 30.0]]), CFG, *lookup([s]))
    assert rows[0][1] == float('inf')
    assert [o["delta"] for o in aggregate(rows, [s])] == [float('inf')]


def test_aggregation_gives_one_value_per_full_segment_with_the_max_over_drops():
    full = [seg(0, tilt=0.08), seg(1000)]
    rows = [(0, 0.004, 0.08, False), (0, 0.015, 0.08, True), (0, 0.001, 0.08, False)]
    out = aggregate(rows, full)
    assert len(out) == 1
    assert out[0]['delta'] == 0.015 and out[0]['flip'] is True
    assert aggregate([(1, 0.01, 0.01, False)], full)[0]['flip'] is None  # |tilt| < 0.05: no tilt case


def long_points():
    """A 2 km plane run of 500 m passes starting every 100 m, so one crop cannot hold all of it."""
    rng = np.random.default_rng(3)
    lon0, lat0 = 12.0, 47.0
    d, lon, lat, ele = [], [], [], []
    for k in range(16):
        y = 2000.0 - 100.0 * k - np.arange(int(500 // 7) + 1) * 7.0
        x = np.full(len(y), -8.0 + 16.0 * (k % 8) / 7)
        lon.append(lon0 + x / (M_LON * np.cos(np.radians(lat0))))
        lat.append(lat0 + y / M_LAT)
        ele.append(2000 + 0.2 * y + rng.normal(0, 1.0, len(y)) + rng.normal(0, 2.0))
        d.append(np.full(len(y), k))
    cat = np.concatenate
    return Points(cat(d).astype(np.int64), cat(lon), cat(lat), cat(ele), np.zeros(len(cat(d))))


def test_a_crop_that_really_crops_still_gives_stable_segments():
    pts = long_points()
    deltas = stability(pts, CFG, max_passes=3)
    assert len(deltas) >= 1 and max(deltas) < 0.02


def test_set_and_seed_reach_the_check(monkeypatch):
    seen = []

    def fake(points, runs, cfg, n_areas, dem, workers, lifts, seed):
        seen.append((cfg['lift_splits'], cfg['cut_delta'], seed))
        return {'delta': [], 'flip': [], 'agree': [], 'unreliable': 0, 'rescued': 0, 'passes': 0, 'lost': 0}

    monkeypatch.setattr(check, 'full_check', fake)
    monkeypatch.setattr(check, 'load_points', lambda path: None)
    check.main(['p.csv', '--no-rescue', '--set', 'lift_splits=false', '--set', 'cut_delta=0.04', '--seed', '3'])
    assert seen == [(False, 0.04, 3)]
    for wrong in ('cut_delt=0.1', 'cut_delta', 'dem_rescue=true'):
        with pytest.raises(SystemExit):
            check.main(['p.csv', '--set', wrong])


def test_no_divide_cuts_along_no_lift_either(monkeypatch):
    seen = []
    monkeypatch.setattr(check, 'load_points', lambda path: None)
    monkeypatch.setattr(check, 'full_check', lambda points, runs, cfg, *a: seen.append(cfg) or {})
    monkeypatch.setattr(check, 'summary', lambda r: dict.fromkeys(
        ('stability', 'tilt', 'verdict'), None) | dict.fromkeys(
        ('cases', 'lost', 'tilt_cases', 'verdict_runs', 'rescued', 'unreliable', 'passes'), 0))
    check.main(['points.csv', '--no-divide', '--no-rescue'])
    assert seen[0]['divide'] is False and seen[0]['lift_splits'] is False
