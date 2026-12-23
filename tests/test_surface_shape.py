import numpy as np
from scipy import ndimage

from tests.test_surface_grid import CFG, build, downhill_south, line
from tools.surface.area import to_xy
from tools.surface.grid import Surface, fit_surface
from tools.surface.shape import streamline


def synthetic(rng):
    """A covered ribbon with 5% holes and a 40-cell island, on a 100x100 plane grid."""
    ny = nx = 100
    covered = np.zeros((ny, nx), bool)
    covered[:, 30:70] = True
    ribbon_core = np.zeros_like(covered)
    ribbon_core[10:90, 38:62] = True
    covered &= ~(rng.random((ny, nx)) < 0.05)
    island = np.zeros_like(covered)
    island[40:48, 5:10] = True
    covered |= island
    shape = (ny, nx)
    full = lambda v: np.where(covered, v, np.nan)  # noqa: E731
    s = Surface(0.0, 0.0, 3.0, shape, full(2000.0), full(0.0), full(0.2), full(0.0), full(-1.0),
                full(0.2), full(0.0), np.where(covered, 8, 0).astype(np.int32), covered.copy(),
                covered.copy())
    return s, ribbon_core, island


def fake_a():
    a, _ = build([line(0, 0, -30)], downhill_south)
    return a


def test_holes_and_specks_are_cleaned():
    s, ribbon_core, island = synthetic(np.random.default_rng(1))
    sh = streamline(s, CFG, None, fake_a())
    assert sh.mask[ribbon_core].all() and not sh.mask[island].any()


def test_smoothed_steepness_on_a_plane_stays_flat():
    a, c = build([line(x, 300.0, -300.0) for x in np.linspace(-8, 8, 10)], downhill_south)
    s = fit_surface(a, c, CFG)
    sh = streamline(s, CFG, None, a)
    v = sh.steep[sh.mask]
    assert np.isfinite(v).sum() > 100
    assert np.nanstd(v) < 0.005 and abs(np.nanmedian(v) - 0.2) < 0.01
    assert np.nanstd(sh.z[sh.mask]) > 10  # height follows the slope, not flattened
    assert abs(np.nanmedian(sh.tilt)) < 0.01
    assert np.isnan(sh.steep[~sh.mask]).all() and np.isnan(sh.tilt[~sh.mask]).all()


def test_edge_is_soft():
    s, _, _ = synthetic(np.random.default_rng(2))
    sh = streamline(s, CFG, None, fake_a())
    assert sh.edge.max() > 0.95 and sh.edge.min() < 0.05
    dist = ndimage.distance_transform_edt(sh.mask) + ndimage.distance_transform_edt(~sh.mask)
    soft = (sh.edge > 0.1) & (sh.edge < 0.9)
    assert soft.any() and (dist[soft] <= 3.0 + 1e-9).all()


def test_thin_where_fewer_than_three_passes():
    s, ribbon_core, _ = synthetic(np.random.default_rng(3))
    s.passes[:, 50:] = 2
    sh = streamline(s, CFG, None, fake_a())
    left = np.zeros_like(ribbon_core)
    left[10:90, 38:44] = True
    right = np.zeros_like(ribbon_core)
    right[10:90, 56:62] = True
    assert not sh.thin[left].any() and sh.thin[right].all()


def test_dem_fill_only_where_no_reliable_heights():
    left = [line(x, 300.0, -300.0) for x in np.linspace(-40, -20, 8)]
    right = [line(x, 300.0, -300.0) for x in np.linspace(20, 40, 4)]
    a, c = build(left + right, downhill_south, unreliable=range(8, 12))
    s = fit_surface(a, c, CFG)

    def dem(lon, lat):
        xy = to_xy(a, lon, lat)
        return downhill_south(xy[..., 0], xy[..., 1])

    sh = streamline(s, CFG, dem, a)
    xs = s.x0 + (np.arange(s.shape[1]) + 0.5) * s.cell
    ys = s.y0 + (np.arange(s.shape[0]) + 0.5) * s.cell
    X, Y = np.meshgrid(xs, ys)
    right_core = (X > 25) & (X < 35) & (np.abs(Y) < 200)
    left_core = (X > -35) & (X < -25) & (np.abs(Y) < 200)
    assert sh.dem_fill[right_core].all() and not sh.dem_fill[left_core].any()
    assert abs(np.nanmedian(sh.steep[right_core]) - 0.20) < 0.01
    assert sh.thin[right_core].all()
    # without a terrain model the same cells are thin and have no steepness
    sh0 = streamline(s, CFG, None, a)
    assert not sh0.dem_fill.any() and sh0.thin[right_core].all()
    assert np.isnan(sh0.steep[right_core]).all()


def _half_fitted():
    left = [line(x, 300.0, -300.0) for x in np.linspace(-40, -20, 8)]
    right = [line(x, 300.0, -300.0) for x in np.linspace(20, 40, 4)]
    a, c = build(left + right, downhill_south, unreliable=range(8, 12))
    s = fit_surface(a, c, CFG)
    xs = s.x0 + (np.arange(s.shape[1]) + 0.5) * s.cell
    ys = s.y0 + (np.arange(s.shape[0]) + 0.5) * s.cell
    X, Y = np.meshgrid(xs, ys)
    return a, s, X, Y, (X > 25) & (X < 35) & (np.abs(Y) < 200)


def test_dem_heights_are_levelled_to_the_phone_plane():
    a, s, X, Y, right_core = _half_fitted()

    def dem(lon, lat):  # 30 m above the phone heights
        xy = to_xy(a, lon, lat)
        return downhill_south(xy[..., 0], xy[..., 1]) + 30.0

    sh = streamline(s, CFG, dem, a)
    assert sh.dem_fill[right_core].all()
    assert np.abs(sh.z[right_core] - downhill_south(X, Y)[right_core]).max() < 1.0


def test_dem_fill_without_overlap_has_no_height_and_no_contours():
    from tools.surface.export import contour_features
    a, s, X, Y, right_core = _half_fitted()

    def dem(lon, lat):  # the terrain model only knows the unfitted side
        xy = to_xy(a, lon, lat)
        return np.where(xy[..., 0] > 15, downhill_south(xy[..., 0], xy[..., 1]) + 30.0, np.nan)

    sh = streamline(s, CFG, dem, a)
    assert sh.dem_fill[right_core].all() and np.isnan(sh.z[sh.dem_fill]).all()
    assert np.isfinite(sh.steep[right_core]).all()
    for f in contour_features(a, sh, CFG):
        assert (to_xy(a, *np.array(f['geometry']['coordinates']).T)[:, 0] < 20).all()


def test_the_terrain_model_never_says_uphill():
    a, s, X, Y, right_core = _half_fitted()

    def dem(lon, lat):  # rises to the south, the way the passes go
        return 2000.0 - 0.2 * to_xy(a, lon, lat)[..., 1]

    sh = streamline(s, CFG, dem, a)
    assert sh.dem_fill[right_core].all()
    assert (sh.steep[sh.dem_fill] >= 0).all()


def test_dem_levelling_reads_a_bounded_sample(monkeypatch):
    from tools.surface import shape
    monkeypatch.setattr(shape, 'LEVEL_SAMPLE', 50)
    a, s, X, Y, right_core = _half_fitted()
    seen = []

    def dem(lon, lat):
        seen.append(np.size(lon))
        xy = to_xy(a, lon, lat)
        return downhill_south(xy[..., 0], xy[..., 1]) + 5.0

    sh = streamline(s, CFG, dem, a)
    assert min(seen) == 50 and len(seen) == 2
    assert np.abs(sh.z[right_core] - downhill_south(X, Y)[right_core]).max() < 1.0


def test_only_small_holes_are_filled():
    ny = nx = 200
    covered = np.zeros((ny, nx), bool)
    covered[20:180, 20:40] = True      # left ribbon, 60 m wide
    covered[20:180, 120:140] = True    # right ribbon
    covered[20:40, 20:140] = True      # joined at the bottom
    covered[160:180, 20:140] = True    # and at the top: encloses a 200 x 200 m meadow
    meadow = np.zeros_like(covered)
    meadow[45:155, 45:115] = True
    hole = np.zeros_like(covered)
    hole[100:102, 28:31] = True        # a 5-6 cell hole inside the left ribbon
    covered &= ~hole
    s, _, _ = synthetic(np.random.default_rng(4))
    full = lambda v: np.where(covered, v, np.nan)  # noqa: E731
    s = Surface(0.0, 0.0, 3.0, (ny, nx), full(2000.0), full(0.0), full(0.2), full(0.0),
                full(-1.0), full(0.2), full(0.0), np.where(covered, 8, 0).astype(np.int32),
                covered.copy(), covered.copy())
    sh = streamline(s, CFG, None, fake_a())
    assert not sh.mask[meadow].any()
    assert sh.mask[hole].all()
