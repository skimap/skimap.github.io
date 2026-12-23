"""Which passes count for a segment (junction decision 9)."""
from types import SimpleNamespace

import numpy as np

from tests.test_surface_segments import CFG, ribbon, run
from tools.surface.area import Area
from tools.surface.correct import Correction
from tools.surface.passes import covering_passes
from tools.surface.segments import cut_segments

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


def test_the_steepness_is_each_pass_on_its_own():
    got = count([FULL, MOST], grade=[0.1, 0.3])
    assert np.allclose(got.steep, [0.1, 0.3], atol=0.005)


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
    # the skeleton's line; an arm's line is a pass's own
    segs, _ = cut_segments(a, c, s, sh, dict(CFG, junctions=False))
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


def carving(x=0.0, amp=9.0, wave=40.0, drop=0.3):
    """A pass weaving down the line: its track is 1.4 times the line; it loses `drop` per metre of line."""
    y = np.arange(320.0, -21.0, -1.0)
    xy = np.stack([x + amp * np.sin(2 * np.pi * y / wave), y], axis=1)
    along = np.r_[0.0, np.cumsum(np.hypot(*np.diff(xy, axis=0).T))]
    assert 1.35 < along[-1] / 340 < 1.45
    return xy, along, 2000.0 - drop * (320.0 - y)


def test_a_carving_pass_reads_the_slope_of_the_line_not_of_its_track():
    xy, along, z = carving()
    pid = np.ones(len(z), int)
    a = Area('t', 12.0, 47.0, xy, z, along / 8.0, pid, np.zeros_like(xy), along)
    c = Correction(z, pid == 1, {}, 0.0)
    got = covering_passes(a, c, LABELS, S, [SimpleNamespace(kind='run')], [LINE], CFG)[0]
    assert got.ids == [1] and abs(got.steep[0] - 0.3) < 0.005


def test_a_pass_skiing_it_twice_is_measured_on_one_go():
    up = track((60, -20), (60, 320))  # back up beside the segment
    xy = np.concatenate([FULL, up, FULL])
    along = np.r_[0.0, np.cumsum(np.hypot(*np.diff(xy, axis=0).T))]
    z = np.concatenate([2000 - 0.2 * (320 - FULL[:, 1]), 1932 + 0.2 * (up[:, 1] + 20), 2000 - 0.2 * (320 - FULL[:, 1])])
    pid = np.ones(len(z), int)
    a = Area('t', 12.0, 47.0, xy, z, along / 8.0, pid, np.zeros_like(xy), along)
    c = Correction(z, pid == 1, {}, 0.0)
    got = covering_passes(a, c, LABELS, S, [SimpleNamespace(kind='run')], [LINE], CFG)[0]
    assert abs(got.steep[0] - 0.2) < 0.005 and abs(got.secs[0] - 300 / 8) < 3


def test_there_and_back_on_a_link_is_measured_one_way():
    got = count([np.concatenate([FULL, FULL[-2::-1]])], kind='link', grade=[0.2])
    assert abs(got.steep[0] - 0.2) < 0.005


def with_climbers(main_grade, other):
    """The rise ribbon: passes 0-2 lose main_grade per metre in the middle stretch; `other` extra passes
    (x of each) cross that stretch sideways, heading off the line, and lose -0.06 there (climb)."""
    a, c, s, sh = ribbon([(0, .15), (300, -.06), (360, .15)])
    top = 660.0
    d = top - a.xy[:, 1]
    c.z[:] = 2000.0 - 0.15 * d + (0.15 - main_grade) * np.clip(d - 300, 0, 60)
    xs, zs = [], []
    for k, y in enumerate(other):  # sideways across the rise, which lies at y 300 to 360
        x = np.arange(-18.0, 19.0, 3.0)
        xs.append(np.stack([x, np.full(len(x), y)], axis=1))
        zs.append(1900.0 + 0.3 * (x + 18))
    xy = np.concatenate([a.xy, *xs])
    pid = np.concatenate([a.pass_id, *[np.full(len(x), 3 + k) for k, x in enumerate(xs)]])
    al = np.concatenate([a.along, *[np.arange(len(x)) * 3.0 for x in xs]])
    z = np.concatenate([c.z, *zs])
    a = Area('t', 12.0, 47.0, xy, z, al / 8.0, pid, np.zeros_like(xy), al)
    return a, Correction(z, np.ones(len(z), bool), {}, 0.0), s, sh


def test_a_climb_only_excluded_passes_make_is_not_cut_and_not_painted():
    a, c, s, sh = with_climbers(0.15, (312.0, 321.0, 330.0, 339.0, 348.0))
    segs, _ = run((a, c, s, sh))
    assert len(segs) == 1 and segs[0].up is None
    assert np.nanmin(sh.steep) >= 0 and np.nanmin(s.along) >= 0


def test_a_climb_the_counted_passes_make_stands_whatever_the_others_do():
    a, c, s, sh = with_climbers(-0.06, ())
    cross = [312.0 + 4 * k for k in range(9)]  # more crossing passes than skiing ones, all going down
    a2, c2, _, _ = with_climbers(-0.06, cross)
    c2.z[len(a.z):] = 1900.0 - np.tile(0.3 * np.arange(0.0, 37.0, 3.0), len(cross))
    segs, _ = run((a2, c2, s, sh))
    rise = [g for g in segs if g.up is not None]
    assert len(segs) == 3 and len(rise) == 1 and rise[0].passes == 3 and rise[0].avg < -0.02
