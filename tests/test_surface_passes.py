"""Which passes count for a segment (junction decision 9)."""
from types import SimpleNamespace

import numpy as np

from tests.test_surface_segments import CFG, ribbon, run
from tools.surface.area import Area
from tools.surface.correct import Correction
from tools.surface.passes import covering_passes

CELL = 3.0
LENGTH = 300.0
# one segment: a 30 m wide band going south from y = 300 to y = 0, x = 0 in the middle
S = SimpleNamespace(x0=-150.0, y0=-150.0, cell=CELL)
LABELS = np.full((200, 100), -1)
LABELS[50:150, 45:55] = 0
LINE = np.array([[0.0, LENGTH], [0.0, 0.0]])


def track(p, q, step=5.0):
    p, q = np.array(p, float), np.array(q, float)
    n = int(np.hypot(*(q - p)) // step) + 1
    return p + np.linspace(0, 1, n)[:, None] * (q - p)


def count(tracks, kind='run', grade=(), times=True, unreliable=()):
    """covering_passes of the band for these tracks; grade[k] is the height pass k loses per metre."""
    along = [np.r_[0.0, np.cumsum(np.hypot(*np.diff(x, axis=0).T))] for x in tracks]
    xy, al = np.concatenate(tracks), np.concatenate(along)
    pid = np.concatenate([np.full(len(x), k + 1) for k, x in enumerate(tracks)])
    z = 2000.0 - al * np.array(grade or [0.2] * len(tracks))[pid - 1]
    a = Area('t', 12.0, 47.0, xy, z, al / 8.0 if times else np.full(len(al), np.nan), pid,
             np.zeros_like(xy), al)
    c = Correction(z, ~np.isin(pid, unreliable), {}, 0.0)
    return covering_passes(a, c, LABELS, S, [SimpleNamespace(kind=kind)], [LINE], CFG)[0]


FULL = track((0, 320), (0, -20))
MOUTH = track((0, 320), (0, 250))  # 50 of 300 m
ACROSS = track((-60, 150), (60, 150))
MOST = track((3, 200), (3, -20))  # two thirds
HALF_NOT = track((-3, 320), (-3, 190))


def test_a_pass_over_the_mouth_or_across_is_not_counted():
    got = count([FULL, MOUTH, ACROSS])
    assert got.ids == [1]


def test_a_pass_over_most_of_it_is_counted_and_under_half_is_not():
    assert count([FULL, MOST, HALF_NOT]).ids == [1, 2]


def test_when_none_reaches_half_the_longest_one_counts():
    got = count([MOUTH, HALF_NOT, ACROSS])
    assert got.ids == [2] and len(got.secs) == len(got.steep) == 1


def test_a_two_way_link_counts_both_ways():
    back = FULL[::-1]
    assert count([FULL, back]).ids == [1]
    got = count([FULL, back], kind='link')
    assert got.ids == [1, 2] and all(abs(v - 0.2) < 0.01 for v in got.steep)


def test_a_hub_counts_thirty_metres_whatever_the_heading():
    # walked inside, 6 m around included: 326, 40 (across) and 25 m
    assert count([FULL, ACROSS, track((0, 320), (0, 280))], kind='hub').ids == [1, 2]


def test_the_steepness_is_each_pass_on_its_own_track():
    got = count([FULL, MOST], grade=[0.1, 0.3])
    assert np.allclose(got.steep, [0.1, 0.3])


def test_unreliable_passes_count_only_when_there_is_no_other():
    assert count([FULL, FULL + [3, 0]], unreliable=[2]).ids == [1]
    assert count([MOUTH, FULL], unreliable=[2]).ids == [1]
    got = count([FULL], unreliable=[1])
    assert got.ids == [1] and np.isnan(got.steep[0])


def test_times_cover_most_of_the_segment_and_need_timestamps():
    got = count([FULL, track((3, 170), (3, -20))])  # 57 %: counted, not timed
    assert got.ids == [1, 2] and abs(got.secs[0] - 300 / 8) < 3 and np.isnan(got.secs[1])
    got = count([FULL, MOST], times=False)
    assert got.ids == [1, 2] and np.isnan(got.secs).all()


def test_the_segment_counts_lists_and_averages_the_same_passes():
    a, c, s, sh = ribbon([(0, .20)])
    for k, g in enumerate((0.17, 0.19, 0.26)):
        q = a.pass_id == k
        c.z[q] = 2000.0 - g * a.along[q]
    segs, _ = run((a, c, s, sh))
    sg = segs[0]
    assert sg.passes == 3 and sg.descents == [0, 1, 2] and abs(sg.avg - 0.19) < 0.005
    assert 0.17 <= sg.avg <= 0.26 and sg.steepest >= sg.avg
    assert sg.kind == 'run' and sg.line[0, 1] > sg.line[-1, 1]  # the line runs the way they ski: south


def test_the_centre_line_follows_the_skiers_not_the_heights():
    a, c, s, sh = ribbon([(0, .20)])
    s.hy[:] = 1.0  # north, although the north end is the high one
    segs, _ = run((a, c, s, sh))
    assert segs[0].line[0, 1] < segs[0].line[-1, 1]


def test_an_uphill_segment_counts_the_same_way_and_stays_negative():
    segs, _ = run(ribbon([(0, .15), (300, -.06), (360, .15)], times=False))
    rise = next(g for g in segs if g.up is not None)
    assert rise.passes == 3 and rise.avg < 0 and rise.time_s is None


def test_sparse_points_are_read_as_the_line_between_them():
    sparse = track((0, 320), (0, -20), step=45.0)  # further apart than half the chord
    short = track((3, 320), (3, -20), step=45.0)[:5]  # down to y = 140: over half
    assert count([sparse, short]).ids == [1, 2]


def test_a_long_hole_in_a_pass_is_not_filled():
    holed = np.concatenate([track((0, 320), (0, 280)), track((0, 20), (0, -20))])
    assert count([FULL, holed]).ids == [1]
