"""Clipping official runs against drawn segments, on synthetic squares and straight lines."""
import math

import pytest

from tools.clip_runs import Cover, Stretch, line_between

M = 1 / 111_320  # degrees of latitude per metre
LAT, LON = 47.0, 11.0
K = M / math.cos(math.radians(LAT))  # degrees of longitude per metre


def pt(x, y):
    """x metres east and y metres south of the origin."""
    return [LON + x * K, LAT - y * M]


def run(*pts):
    return [pt(*p) for p in pts]


def seg(id, x0, x1, y0, y1):
    ring = [pt(x0, y0), pt(x1, y0), pt(x1, y1), pt(x0, y1), pt(x0, y0)]
    return {'type': 'Feature', 'properties': {'id': id}, 'geometry': {'type': 'Polygon', 'coordinates': [ring]}}


def spans(stretches):
    """(segment id, from, to) in metres south of the origin, for a run going due south from it."""
    return [(s.seg, (LAT - s.coords[0][1]) / M, (LAT - s.coords[-1][1]) / M) for s in stretches]


def check(got, want, tol=3.0):
    assert [g[0] for g in got] == [w[0] for w in want], got
    for (_, a, b), (_, c, d) in zip(got, want):
        assert a == pytest.approx(c, abs=tol) and b == pytest.approx(d, abs=tol), got


SOUTH = run((0, 0), (0, 600))


def test_a_run_half_inside():
    got = Cover([seg('a', -50, 50, 300, 700)]).split(SOUTH)
    check(spans(got), [(None, 0, 315), ('a', 300, 600)])


def test_a_run_crossing_at_90_degrees_keeps_dashes_on_both_sides():
    got = Cover([seg('a', -200, 200, 250, 350)]).split(SOUTH)
    check(spans(got), [(None, 0, 265), ('a', 250, 350), (None, 335, 600)])


def test_a_run_meeting_an_edge_obliquely_is_covered_from_the_edge_on():
    line = run((-300, 0), (0, 300))  # 45 degrees to the segment's west edge
    got = Cover([seg('a', -100, 100, 0, 900)]).split(line)
    assert [s.seg for s in got] == [None, 'a']
    assert got[1].coords[0][0] == pytest.approx(pt(-100, 0)[0], abs=4 * K)


@pytest.mark.parametrize('away, covered', [(15, True), (40, False)])
def test_a_run_beside_a_segment(away, covered):
    got = Cover([seg('a', -100, -away, 0, 600)]).split(SOUTH)
    assert [s.seg for s in got] == (['a'] if covered else [None])


def test_beside_counts_from_40_metres_on():
    long = Cover([seg('a', -100, -15, 200, 300)]).split(SOUTH)
    assert [s.seg for s in long] == [None, 'a', None]
    short = Cover([seg('a', -100, -24, 200, 220)]).split(SOUTH)  # within 25 m for about 30 m
    assert [s.seg for s in short] == [None]


@pytest.mark.parametrize('gap, shown', [(25, False), (35, True), (50, True), (70, True)])
def test_a_gap_between_two_segments(gap, shown):
    got = Cover([seg('a', -50, 50, 0, 300), seg('b', -50, 50, 300 + gap, 600)]).split(SOUTH)
    if shown:
        check(spans(got), [('a', 0, 300), (None, 285, 315 + gap), ('b', 300 + gap, 600)])
    else:  # filled, by the longer neighbour
        check(spans(got), [('a', 0, 325), ('b', 325, 600)])


def test_a_short_gap_takes_the_longer_neighbours_id():
    got = Cover([seg('a', -50, 50, 0, 100), seg('b', -50, 50, 125, 600)]).split(SOUTH)
    check(spans(got), [('a', 0, 100), ('b', 100, 600)])


def test_two_segments_one_after_another():
    got = Cover([seg('a', -50, 50, 0, 300), seg('b', -50, 50, 300, 600)]).split(SOUTH)
    check(spans(got), [('a', 0, 300), ('b', 300, 600)])


def test_a_run_starting_inside():
    got = Cover([seg('a', -50, 50, -100, 200)]).split(SOUTH)
    check(spans(got), [('a', 0, 200), (None, 185, 600)])


def test_a_short_run_with_no_segment_is_never_touched():
    line = run((0, 0), (0, 40))
    for cover in (Cover([]), Cover([seg('a', 500, 600, 0, 100)])):
        (s,) = cover.split(line)
        assert s.seg is None and s.coords == line and s.end == pytest.approx(40, abs=0.1)


def test_a_short_end_of_a_tracked_run_counts_as_covered():
    got = Cover([seg('a', -50, 50, 0, 575)]).split(SOUTH)
    check(spans(got), [('a', 0, 600)])


def test_line_between_keeps_the_vertices_and_drops_the_heights():
    coords = [pt(0, 0) + [2000], pt(0, 100) + [1990], pt(0, 200) + [1980]]
    line = line_between(coords, 50, 150)
    assert len(line) == 3 and all(len(p) == 2 for p in line)
    assert [round((LAT - p[1]) / M) for p in line] == [50, 100, 150]
    assert isinstance(Cover([]).split(coords)[0], Stretch)


def test_beside_two_segments_in_turn_counts_as_one_stretch():
    got = Cover([seg('a', -100, -20, 200, 220), seg('b', -100, -20, 220, 240)]).split(SOUTH)
    assert [s.seg for s in got] == [None, 'a', 'b', None]


def test_a_ragged_edge_does_not_break_a_run_beside_it():
    ragged = [seg(f's{i}', -100, -5 - 15 * (i % 2), 100 + 20 * i, 120 + 20 * i) for i in range(10)]
    got = Cover(ragged).split(SOUTH)
    assert [s.seg for s in got][0] is None and [s.seg for s in got][-1] is None
    assert all(s.seg for s in got[1:-1])


def test_a_shallow_way_in_that_stays_close_for_40_metres_is_covered_before_the_edge():
    line = run((-300, 0), (0, 900))  # about 18 degrees to the edge: 80 m within 25 m of it
    got = Cover([seg('a', -100, 100, 0, 900)]).split(line)
    assert [s.seg for s in got] == [None, 'a']
    assert got[1].coords[0][0] == pytest.approx(pt(-125, 0)[0], abs=4 * K)
