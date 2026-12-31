import numpy as np
import pytest

from tools.edge_grades import (climb_edge, dem_steepness, grade_edge, keep_still, speed_model, speed_table, steepest_part,
                                table_speed)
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


def test_the_speed_table_answers_as_the_model_rounded():
    model = speed_model(descent(3, 4.123456, 30) + descent(8, 7.7, 25) + descent(22, 11.31, 40) + descent(31, 9.9, 3))
    table = speed_table(model)
    assert table['format'] == 1 and len(table['bins']) == 40
    speed = table_speed(table)
    for g in (None, 0, 7, 23, 199):
        assert speed(g) == round(model(g), 3)
    assert speed(1000) == table['bins'][-1] and speed(-3) == table['bins'][0]


def table(overall=10.0, **bins):
    values = [10.0] * 40
    for k, v in bins.items():
        values[int(k[1:])] = v
    return {'format': 1, 'overall': overall, 'bins': values}


def test_keep_still_holds_a_time_that_moves_by_five_percent_or_less():
    old = table()
    out = keep_still(table(overall=10.4, b3=10.4, b4=11.0, b5=9.6, b6=9.0), old)
    assert out == table(b4=11.0, b6=9.0)
    assert keep_still(table(overall=11.0), old)['overall'] == 11.0


def test_keep_still_adds_drift_up_against_the_published_value():
    published = table()
    published = keep_still(table(b3=10.3), published)
    assert published['bins'][3] == 10.0
    assert keep_still(table(b3=10.6), published)['bins'][3] == 10.6


@pytest.mark.parametrize('old', [
    None, [], {**table(), 'format': 2}, {**table(), 'bins': [10.0] * 39}, {**table(), 'bins': None},
    table(b7=0.0), table(b7=-10.0), table(b7=float('nan')), table(b7=float('inf')), table(b7='10'),
    table(overall=None), table(overall=True),
])
def test_keep_still_ignores_a_table_it_cannot_read(old):
    new = table(overall=10.1, b0=10.1)
    assert keep_still(new, old) == new


def long_edge(metres=300, reverse=False):
    coords = [[LON0, north(0)], [LON0, north(metres)]]
    return NetEdge(0, 1, 1, coords[::-1] if reverse else coords, 0, [Span('p', 0, metres)], flat=False, reverse=reverse)


def test_steepest_part_is_the_steepest_100_m_and_where_it_begins():
    prof = [20.0] * 12 + [48.0] * 10 + [20.0] * 9
    assert steepest_part(long_edge(), {'p': prof}, None) == (48.0, 120)


def test_a_spike_is_spread_over_100_m():
    prof = [20.0] * 12 + [120.0] + [20.0] * 18
    assert steepest_part(long_edge(), {'p': prof}, None)[0] == 30.0


def test_steepest_part_of_an_edge_against_its_piece_is_counted_from_its_own_start():
    prof = [20.0] * 5 + [48.0] * 10 + [20.0] * 16
    grade, start = steepest_part(long_edge(reverse=True), {'p': prof}, None)
    assert grade == pytest.approx(48, abs=3) and start == pytest.approx(150, abs=10)


def test_steepest_part_reads_the_terrain_along_the_line_not_across_it():
    def down_north(lon, lat):
        return 1500 - (np.asarray(lat) - LAT0) * M_LAT * 0.3
    assert steepest_part(long_edge(), {}, down_north) == (30.0, 0)
    assert steepest_part(long_edge(), {}, plane(60))[0] == 0.0  # a traverse


def test_measured_goes_before_the_terrain_in_the_steepest_part():
    def down_north(lon, lat):
        return 1500 - (np.asarray(lat) - LAT0) * M_LAT * 0.5
    prof = [20.0] * 16 + [None] * 15
    assert steepest_part(long_edge(), {'p': prof}, down_north) == (50.0, 160)


def test_no_steepest_part_without_100_known_metres():
    assert steepest_part(long_edge(90), {'p': [30.0] * 10}, None) is None
    assert steepest_part(long_edge(), {}, None) is None
    assert steepest_part(long_edge(), {'p': [30.0] * 9 + [None] + [30.0] * 9 + [None] * 12}, None) is None
    nowhere = lambda lon, lat: np.full(np.shape(lon), np.nan)
    assert steepest_part(long_edge(), {}, nowhere) is None
