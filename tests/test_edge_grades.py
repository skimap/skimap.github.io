import numpy as np

from tools.edge_grades import climb_edge, dem_steepness, grade_edge, speed_model
from tools.network import NetEdge, Span
from tools.rungroups import M_PER_DEG as M_LAT

LON0, LAT0 = 10.0, 47.0


def north(m):
    return LAT0 + m / M_LAT


def edge(spans=None, reverse=False, flat=False):
    coords = [[LON0, north(0)], [LON0, north(100)]]
    return NetEdge(0, 1, 1, coords[::-1] if reverse else coords, 0,
                   spans or [Span('p', 0, 100)], flat=flat, reverse=reverse)


def plane(percent):
    """Heights rising `percent` per metre east."""
    def h(lon, lat):
        east = (np.asarray(lon) - LON0) * M_LAT * np.cos(np.radians(np.asarray(lat)))
        return 1500 + east * percent / 100
    return h


def test_fully_measured():
    assert grade_edge(edge(), {'p': [20.0] * 11}, {'p': 'easy'}, None) == (20.0, False)


def test_measured_beats_the_sign():
    assert grade_edge(edge(), {'p': [20.0] * 11}, {'p': 'intermediate'}, plane(40)) == (20.0, False)


def test_unmeasured_terrain_gentler_than_sign():
    assert grade_edge(edge(), {}, {'p': 'intermediate'}, plane(15)) == (25.1, True)


def test_unmeasured_terrain_steeper_than_sign():
    assert grade_edge(edge(), {'p': [None] * 11}, {'p': 'easy'}, plane(32)) == (32.0, True)


def test_no_terrain_no_sign():
    assert grade_edge(edge(), {}, {'p': None}, None) == (None, True)


def test_sign_alone_without_terrain():
    assert grade_edge(edge(), {}, {'p': 'advanced'}, None) == (40.1, True)


def test_overlap_takes_the_strictest_sign():
    e = edge([Span('p', 0, 100), Span('q', 0, 100)])
    assert grade_edge(e, {}, {'p': 'easy', 'q': 'advanced'}, plane(10)) == (40.1, True)


def test_half_measured():
    prof = [10.0] * 5 + [None] * 6
    typ, est = grade_edge(edge(), {'p': prof}, {'p': 'easy'}, plane(30))
    assert est is True and typ == 30.0


def test_reversed_edge_reads_the_profile_backwards():
    prof = [10.0] * 5 + [30.0] * 6          # first half gentle, second half steep along the piece
    assert grade_edge(edge(), {'p': prof}, {}, None)[0] == 30.0
    # 80th percentile of a reversed walk is the same set of samples; a span holding only the
    # steep half shows the direction handling
    steep = edge([Span('p', 50, 100)], reverse=True, flat=True)
    assert grade_edge(steep, {'p': prof}, {}, None) == (30.0, False)
    gentle = edge([Span('p', 0, 50)], reverse=True, flat=True)
    assert grade_edge(gentle, {'p': prof}, {}, None) == (10.0, False)


def test_dem_steepness_on_a_plane():
    lon = np.array([LON0, LON0 + 0.001])
    lat = np.array([LAT0, LAT0 + 0.001])
    assert np.allclose(dem_steepness(lon, lat, plane(20)), 20.0, atol=0.1)


def test_dem_steepness_nan_where_unknown():
    out = dem_steepness(np.array([LON0]), np.array([LAT0]), lambda lo, la: np.full(lo.shape, np.nan))
    assert np.isnan(out).all()


def descent(grade, speed, n=1):
    """A 100 m descent at `speed` m/s whose profile falls `grade` %."""
    track = [(LON0, north(0)), (LON0, north(100))]
    prof = [[0, 2000, 0], [50, 2000 - grade / 2, 0], [100, 2000 - grade, 0]]
    return [{'id': 1, 'dur': 100 / speed, 'track': track, 'prof': prof} for _ in range(n)]


def test_speed_model_bins():
    speed = speed_model(descent(10, 8, 40) + descent(30, 12, 40))
    assert round(speed(10), 3) == 8 and round(speed(30), 3) == 12


def test_thin_bin_borrows_from_neighbour():
    speed = speed_model(descent(12, 8, 25) + descent(17, 20, 3))
    assert round(speed(17), 3) == 8


def test_overall_median_for_unknown_grade():
    speed = speed_model(descent(10, 8, 40) + descent(30, 12, 40))
    assert 8 <= speed(None) <= 12


def test_too_few_descents_fall_back():
    speed = speed_model(descent(10, 8, 19))
    assert speed(10) == 6.0 and speed(None) == 6.0


def test_climbs_count_as_flat_in_the_typical_grade():
    assert grade_edge(edge(), {'p': [-20.0] * 11}, {'p': 'easy'}, None) == (0.0, False)


def test_climb_edge_adds_up_the_metres_climbed():
    profiles = {'p': [10.0] * 3 + [-8.0] * 5 + [10.0] * 3}  # 50 m at 8 %
    assert abs(climb_edge(edge(), profiles) - 4.0) < 1e-9
    assert climb_edge(edge(), {'p': [10.0] * 11}) == 0
    assert climb_edge(edge(), {}) == 0 and climb_edge(NetEdge(0, 1, 1, edge().coords, 0, []), profiles) == 0
    assert climb_edge(edge(), {'p': [None] * 11}) == 0
