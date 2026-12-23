import numpy as np
from scipy.spatial import cKDTree

from tools.surface.area import Area
from tools.surface.correct import Correction
from tools.surface.grid import fit_surface
from tools.tilemath import load_config

CFG = load_config()['surface']
STEP = 7.0


def line(x, y0, y1):
    """Points every STEP metres along x = const from y0 to y1 (either direction)."""
    n = int(abs(y1 - y0) // STEP) + 1
    return np.full(n, float(x)), y0 + np.sign(y1 - y0) * np.arange(n) * STEP


def build(passes, zfun, unreliable=()):
    """passes: list of (x, y) arrays, one pass each. zfun(x, y) -> height."""
    xy, pid, hd, al = [], [], [], []
    for k, (x, y) in enumerate(passes):
        p = np.stack([x, y], axis=1)
        d = np.diff(p, axis=0)
        d = np.vstack([d, d[-1:]])
        d /= np.hypot(d[:, 0], d[:, 1])[:, None]
        xy.append(p)
        pid.append(np.full(len(x), k))
        hd.append(d)
        al.append(np.r_[0.0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))])
    xy = np.concatenate(xy)
    pid = np.concatenate(pid).astype(np.int64)
    z = zfun(xy[:, 0], xy[:, 1])
    a = Area('t', 12.0, 47.0, xy, z, np.full(len(xy), np.nan), pid,
             np.concatenate(hd), np.concatenate(al))
    c = Correction(z.copy(), ~np.isin(pid, list(unreliable)), {}, 0.0)
    return a, c


OFFS = np.linspace(-8, 8, 10)


def south_passes(offs=OFFS):
    return [line(x, 300.0, -300.0) for x in offs]


def north_passes(offs=OFFS):
    return [line(x, -300.0, 300.0) for x in offs]


def downhill_south(x, y):  # lower to the south
    return 2000 + 0.2 * y


def cell_of(s, x, y):
    return int((y - s.y0) // s.cell), int((x - s.x0) // s.cell)


def centres(s):
    ys = s.y0 + (np.arange(s.shape[0]) + 0.5) * s.cell
    xs = s.x0 + (np.arange(s.shape[1]) + 0.5) * s.cell
    return np.meshgrid(xs, ys)


def test_plane_gives_steepness_down_and_no_tilt():
    a, c = build(south_passes(), downhill_south)
    s = fit_surface(a, c, CFG)
    assert s.fitted.any() and s.cell == 3
    assert np.allclose(np.median(s.along[s.fitted]), 0.20, atol=0.01)
    assert abs(np.median(s.cross[s.fitted])) < 0.01
    assert np.allclose(np.median(s.hy[s.fitted]), -1.0, atol=0.01)
    j, i = cell_of(s, 0, 0)
    assert abs(s.z[j, i] - 2000) < 1.0
    assert s.z.shape == s.gx.shape == s.passes.shape == s.shape


def test_tilt_sign_falls_to_the_right_is_positive():
    # skier faces south, their right is west; ground is lower to the west -> falls right
    a, c = build(south_passes(), lambda x, y: 2000 + 0.2 * y + 0.05 * x)
    s = fit_surface(a, c, CFG)
    assert np.allclose(np.median(s.cross[s.fitted]), 0.05, atol=0.01)
    assert np.allclose(np.median(s.along[s.fitted]), 0.20, atol=0.01)


def test_opposite_directions_get_no_wash():
    same = np.linspace(-2, 2, 5)  # five each way on the same line
    passes = south_passes(same) + north_passes(same)
    a, c = build(passes, downhill_south)
    s = fit_surface(a, c, CFG)
    assert not s.fitted.any() and s.covered.any()
    assert np.isnan(s.z[s.covered]).all()


def test_uphill_cells_are_dropped():
    a, c = build(north_passes(), downhill_south)
    s = fit_surface(a, c, CFG)
    assert not s.fitted.any() and not s.covered.any()


def test_a_gentle_rise_is_kept():
    a, c = build(north_passes(), lambda x, y: 2000.0 + (downhill_south(x, y) - 2000.0) * 0.4)
    s = fit_surface(a, c, CFG)
    assert s.fitted.any() and np.nanmax(s.along) < -0.02


def test_a_climb_the_tracks_do_not_make_is_dropped():
    # the plane through these points rises to the south (-5 %), but every pass goes down
    passes = [line(x, 300.0 - 20 * k, 260.0 - 20 * k) for k in range(25) for x in (-6.0, 0.0, 6.0)]
    a, c = build(passes, downhill_south)
    y = a.xy[:, 1]
    top = 300.0 - 20 * np.repeat(np.arange(25), 3 * 6)[:len(y)]
    c.z[:] = 2000 + 0.05 * (300.0 - top) - 0.02 * (top - y)
    s = fit_surface(a, c, CFG)
    assert s.fitted.any()
    assert not np.nanmin(np.append(s.along, 0.0)) < -0.02


def test_passes_counts_distinct_descents():
    zig = (np.concatenate([line(0, 300, -300)[0]] * 3),
           np.concatenate([line(0, 300, -300)[1], line(0, -300, 300)[1], line(0, 300, -300)[1]]))
    a, c = build(south_passes(OFFS[:9]) + [zig], downhill_south)
    s = fit_surface(a, c, CFG)
    j, i = cell_of(s, 0, 0)
    assert s.passes[j, i] == 10


def test_coverage_ends_14_m_from_points():
    a, c = build(south_passes(), downhill_south)
    s = fit_surface(a, c, CFG)
    X, Y = centres(s)
    d, _ = cKDTree(a.xy).query(np.stack([X.ravel(), Y.ravel()], axis=1))
    d = d.reshape(s.shape)
    assert s.covered[d <= 14 - 1e-6].all()
    assert not s.covered[d > 14 + 1e-6].any()


def test_unreliable_positions_count_for_coverage_and_direction_not_height():
    # a bad-height pass 60 m east: covered, but no reliable heights to fit there
    bad = line(60, 300, -300)
    a, c = build(south_passes() + [bad], downhill_south, unreliable=[10])
    a.z[a.pass_id == 10] += 500
    s = fit_surface(a, c, CFG)
    j, i = cell_of(s, 60, 0)
    assert s.covered[j, i] and not s.fitted[j, i] and np.isnan(s.z[j, i])
    j, i = cell_of(s, 0, 0)
    assert abs(s.z[j, i] - 2000) < 1.0
    # unreliable passes skiing the other way still break direction agreement
    same = np.linspace(-2, 2, 5)
    passes = south_passes(same) + north_passes(same)
    a, c = build(passes, downhill_south, unreliable=range(5, 10))
    s = fit_surface(a, c, CFG)
    assert not s.fitted.any() and s.covered.any()


def test_nan_heights_are_not_used_for_the_fit():
    a, c = build(south_passes(), downhill_south)
    c.z[::3] = np.nan
    s = fit_surface(a, c, CFG)
    assert s.fitted.any() and np.isfinite(s.z[s.fitted]).all()
    assert np.allclose(np.median(s.along[s.fitted]), 0.20, atol=0.01)


def test_single_line_of_points_is_not_fitted():
    x, y = line(0, 300.0, -300.0)
    x = x + np.where(np.arange(len(x)) % 2, 1.2, -1.2)  # one pass, only GPS jitter sideways
    a, c = build([(x, y)], downhill_south)
    s = fit_surface(a, c, CFG)
    assert s.covered.any() and not s.fitted.any()
    assert np.isnan(s.cross[s.covered]).all()
