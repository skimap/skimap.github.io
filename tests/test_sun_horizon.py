import math

import numpy as np
import pytest

from tools.sun_horizon import (DIRS, FAR_M, Grid, aspect_deg, horizon_angles, near_ground,
                               ray_distances)


def make_grid(fn, half=25000, step=30.0):
    k = int(round(half / step))
    xs = step * np.arange(-k, k + 1)          # a cell centre sits exactly on the origin
    X, Y = np.meshgrid(xs, xs)
    z = np.vectorize(fn, otypes=[float])(X, Y)
    return Grid(z=z, x0=-k * step, y0=-k * step, step=step)


def test_flat_ground_has_no_horizon():
    g = make_grid(lambda x, y: 1500.0)
    assert horizon_angles(0, 0, g, near_ground(g)).tolist() == [0.0] * DIRS


def test_wall_to_the_south_blocks_a_low_sun_only():
    g = make_grid(lambda x, y: 1500.0 + (100.0 if y < -500 else 0.0))      # 100 m wall 500 m south
    h = horizon_angles(0, 0, g, near_ground(g))
    assert h[16] == pytest.approx(math.degrees(math.atan(100 / 500)), abs=0.7)   # south is index 16
    assert h[0] == 0.0                                                            # north is open
    assert 5.0 < h[16] < 15.0                                                     # a 5 deg sun is blocked, a 15 deg sun is not


def test_trees_count_near_field_only_and_not_within_10_m():
    flat = make_grid(lambda x, y: 1500.0, half=2000)
    tree = lambda d: make_grid(lambda x, y: 20.0 if abs(x) < 15 and abs(y - d) < 15 else 0.0, half=2000, step=10.0)
    h50 = horizon_angles(0, 0, flat, near_ground(flat), tree(50))
    assert h50[0] == pytest.approx(math.degrees(math.atan(20 / 40)), abs=2.0)    # 26.6 deg: the tree block spans y 35..65, first full-height cell is at y = 40
    assert horizon_angles(0, 0, flat, near_ground(flat), tree(5))[0] == 0.0      # within 10 m: ignored
    assert horizon_angles(0, 0, flat, near_ground(flat), tree(400))[0] == 0.0    # beyond 300 m: canopy ignored


def test_narrow_spike_is_filtered_near_but_counts_far():
    spike = lambda d: make_grid(lambda x, y: 1500.0 + (60.0 if abs(x) < 15 and abs(y - d) < 15 else 0.0), half=2000)
    near, far = spike(100), spike(400)
    assert horizon_angles(0, 0, near, near_ground(near))[0] == 0.0               # a 30 m wide spike inside 300 m
    assert horizon_angles(0, 0, far, near_ground(far))[0] == pytest.approx(math.degrees(math.atan(60 / 400)), abs=1.0)


def test_nan_height_at_the_sample_gives_none():                                  # a sample over sea
    g = make_grid(lambda x, y: float('nan') if abs(x) < 40 and abs(y) < 40 else 1500.0, half=2000)
    assert horizon_angles(0, 0, g, near_ground(g)) is None


def test_ray_distances_shape():
    d = ray_distances()
    assert d[0] == 10 and d[-1] == FAR_M and (np.diff(d) > 0).all() and len(d) < 400


def test_aspect_plane_falling_east_faces_90_and_flat_is_none():
    slope = make_grid(lambda x, y: 1500.0 - 0.3 * x, half=500)                   # 30 % downhill to the east
    assert aspect_deg(slope, 0, 0) == pytest.approx(90.0, abs=1.0)
    assert aspect_deg(make_grid(lambda x, y: 1500.0, half=500), 0, 0) is None


def _ridge(half=2000):
    # a broad 30 m high ridge 150 m south (80 m wide at the top), higher than the 90 m minimum filter can remove
    return make_grid(lambda x, y: 1500.0 + (60.0 if -260 < y < -140 else 0.0), half=half)


def _zero_canopy(half=2000):
    return make_grid(lambda x, y: 0.0, half=half, step=10.0)


def test_zero_canopy_never_lowers_a_near_ridge():
    g = _ridge()
    plain = horizon_angles(0, 0, g, g)
    with_trees = horizon_angles(0, 0, g, near_ground(g), _zero_canopy())
    assert plain[16] > 20.0
    assert (with_trees >= plain - 1e-9).all()


def test_ridge_with_trees_on_top_reads_at_least_the_ridge():
    g = _ridge()
    trees = make_grid(lambda x, y: 20.0 if -260 < y < -140 else 0.0, half=2000, step=10.0)
    plain = horizon_angles(0, 0, g, g)
    assert (horizon_angles(0, 0, g, near_ground(g), trees) >= plain - 1e-9).all()
