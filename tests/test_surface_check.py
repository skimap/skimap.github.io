import numpy as np

from tests.test_surface_correct import fixture, truth_z
from tools.surface.area import M_LAT, M_LON, Points, split_areas, to_xy
from tools.surface.check import drop_one, stability, tilt_flips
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
