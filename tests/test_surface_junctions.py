"""Junctions, travel direction and flat hubs (tools/surface/junctions.py and its use in cut_segments)."""
from functools import lru_cache

import numpy as np

from tests.test_surface_grid import CFG, build
from tools.surface.export import arrow_features, segment_stats
from tools.surface.grid import fit_surface
from tools.surface.junctions import find_arms
from tools.surface.officials import OfficialRun
from tools.surface.segments import cut_segments
from tools.surface.shape import streamline

SPREAD = (-6, -2, 2, 6)  # metres either side of a line, one pass each


def track(*pts, off=0.0, step=7.0):
    """A pass along the polyline pts, shifted `off` metres to the right of its direction."""
    pts = np.array(pts, float)
    d = np.r_[0.0, np.cumsum(np.hypot(*np.diff(pts, axis=0).T))]
    at = np.arange(0.0, d[-1] + 1e-9, step)
    p = np.stack([np.interp(at, d, pts[:, 0]), np.interp(at, d, pts[:, 1])], axis=1)
    v = np.gradient(p, axis=0)
    v /= np.hypot(*v.T)[:, None]
    p += off * np.stack([v[:, 1], -v[:, 0]], axis=1)
    return p[:, 0], p[:, 1]


def bundle(*pts, offs=SPREAD):
    return [track(*pts, off=o) for o in offs]


def plane(x, y):  # down to the south
    return 2000 + 0.2 * y


def flat(x, y):
    return np.full(np.shape(x), 2000.0)


def shaped(passes, zfun=plane, times=True):
    a, c = build(passes, zfun)
    if not times:
        a.t[:] = np.nan
    s = fit_surface(a, c, CFG)
    return a, c, s, streamline(s, CFG, None, a)


def run(passes, zfun=plane, official=None, times=True, **set_):
    a, c, s, sh = shaped(passes, zfun, times)
    unsure = []
    segs, labels = cut_segments(a, c, s, sh, dict(CFG, **set_), official, unsure)
    for sg in segs:
        assert np.isfinite([sg.length_m, sg.width_m, sg.heading, sg.avg, *sg.centre]).all()
        assert np.isfinite(sg.line).all() and len(sg.cells)
    assert sorted(np.unique(labels[labels >= 0])) == list(range(len(segs)))
    return a, s, segs, labels, unsure


def at(s, labels, x, y):
    return int(labels[int((y - s.y0) // s.cell), int((x - s.x0) // s.cell)])


def junction_names(segs):
    return {e for sg in segs for e in sg.ends if '-j' in e}


def heads(sg):
    """Compass heading of the segment's line, end to end."""
    v = sg.line[-1] - sg.line[0]
    return float(np.degrees(np.arctan2(v[0], v[1])) % 360)


def width_across(s, labels, lab, y):
    row = labels[int((y - s.y0) // s.cell)]
    return float((row == lab).sum() * s.cell)


TRUNK = ((0, 300), (0, -300))
WIDE = (-10, -6, -2, 2, 6, 10)


@lru_cache(maxsize=None)
def t_merge():
    side = bundle((220, 220), (60, 40), (0, -20), (0, -300), offs=(-4, 0, 4))
    return run(bundle(*TRUNK, offs=WIDE) + side)


def test_a_side_arm_that_merges_stops_at_the_trunks_edge_and_the_trunk_keeps_its_width():
    a, s, segs, labels, unsure = t_merge()
    above, below, side = at(s, labels, 0, 150), at(s, labels, 0, -200), at(s, labels, 140, 130)
    assert len(segs) == 3 and len({above, below, side}) == 3
    assert abs(width_across(s, labels, below, -200) - width_across(s, labels, above, 150)) <= 12
    cols = np.nonzero(labels == side)[1]
    assert s.x0 + cols.min() * s.cell > 0  # never past the trunk's far side
    assert not (labels[:, int((0 - s.x0) // s.cell)] == side).any()  # nor over its middle
    node = junction_names(segs)
    assert len(node) == 1 and all(node & set(sg.ends) for sg in segs)
    assert unsure == []


def test_a_split_cuts_the_trunk_and_starts_a_side_arm():
    side = bundle((0, 300), (0, 40), (70, -40), (220, -220), offs=(-4, 0, 4))
    a, s, segs, labels, _ = run(bundle(*TRUNK, offs=WIDE) + side)
    assert len(segs) == 3
    assert len({at(s, labels, 0, 180), at(s, labels, 0, -200), at(s, labels, 160, -150)}) == 3
    assert len(junction_names(segs)) == 1
    trunk = [segs[at(s, labels, 0, y)] for y in (180, -200)]
    assert all(abs(heads(sg) - 180) < 15 for sg in trunk)
    assert set(trunk[0].ends) & set(trunk[1].ends)


def test_a_crossing_leaves_the_trunk_whole_in_width_and_gives_two_side_arms():
    across = bundle((250, 130), (-250, -130), offs=(-4, 0, 4))
    a, s, segs, labels, _ = run(bundle(*TRUNK, offs=WIDE) + across, lambda x, y: 2000 + 0.2 * y + 0.05 * x)
    whole = width_across(s, labels, at(s, labels, 0, 200), 200)
    for y in (45, -45):  # either side of where they cross
        assert width_across(s, labels, at(s, labels, 0, y), y) >= whole - 9
    mid = at(s, labels, 0, -200)
    assert abs(heads(segs[mid]) - 180) < 10
    east, west = at(s, labels, 150, 78), at(s, labels, -150, -78)
    assert len({mid, east, west}) == 3


def test_two_lines_15_m_apart_are_one_segment():
    passes = bundle(*TRUNK, offs=(-10, -9, -8, 7, 8, 9))
    _, _, segs, _, unsure = run(passes)
    assert len(segs) == 1 and not junction_names(segs) and unsure == []


def test_two_lines_with_crossovers_are_one_segment():
    passes = bundle(*TRUNK, offs=(-12, -10, 10, 12))
    passes += [track((-11, 300), (-11, 120), (11, 30), (11, -300)), track((11, 300), (11, -60), (-11, -150), (-11, -300))]
    _, _, segs, _, _ = run(passes)
    assert len(segs) == 1 and not junction_names(segs)


def test_wide_carving_is_one_segment():
    y = np.arange(300.0, -301.0, -5.0)
    passes = [(x + 14 * np.sin(y / 25 + k), y) for k, x in enumerate((-10.0, -5, 0, 5, 10))]
    _, _, segs, _, unsure = run(passes)
    assert len(segs) == 1 and not junction_names(segs) and unsure == []


def test_one_gps_jump_is_no_junction():
    jump = track((0, 300), (0, 60), (40, 40), (0, 20), (0, -300))
    _, _, segs, _, unsure = run(bundle(*TRUNK) + [jump])
    assert len(segs) == 1 and not junction_names(segs) and unsure == []


def test_a_bend_of_90_degrees_is_one_segment():
    bend = [(0, 250), (0, 50), (15, 15), (50, 0), (250, 0)]
    # cut_delta 1: no cut by steepness, which changes a little on the corner of this plane
    _, _, segs, _, unsure = run(bundle(*bend), lambda x, y: 2000 + 0.2 * y - 0.2 * x, cut_delta=1.0)
    assert len(segs) == 1 and not junction_names(segs) and unsure == []


def test_two_directions_on_a_slope_never_share_a_segment():
    down = bundle((-120, 300), (120, -300))
    other = bundle((120, 300), (-120, -300))
    a, s, segs, labels, _ = run(down + other)
    east_going = {at(s, labels, x, -2.5 * x) for x in (-80, 80)}
    west_going = {at(s, labels, x, 2.5 * x) for x in (-80, 80)}
    assert not east_going & west_going
    for n in east_going:
        assert abs(heads(segs[n]) - 158) < 25
    for n in west_going:
        assert abs(heads(segs[n]) - 202) < 25


FOUR = [((-200, 200), (-45, 45), (0, 0), (30, -5)), ((200, 200), (45, 45), (0, 0), (-30, -5)),
        ((-200, -200), (-45, -45), (0, 0), (30, 5)), ((200, -200), (45, -45), (0, 0), (-30, 5))]


def cone(x, y):  # a flat base 60 m across with slopes of 20 % down to it
    return 2000 + 0.2 * np.maximum(np.hypot(x, y) - 60, 0)


def test_a_flat_base_with_four_arrivals_is_one_hub_and_the_arms_end_at_its_edge():
    _, s, segs, labels, _ = run([p for line in FOUR for p in bundle(*line, offs=(-4, 0, 4))], cone)
    hubs = [sg for sg in segs if sg.kind == 'hub']
    assert len(hubs) == 1
    hub = hubs[0]
    assert hub.tilt is None and hub.fall is None and np.isnan(hub.steepest) and hub.passes >= 3
    name = hub.ends[0]
    arms = [sg for sg in segs if sg.kind != 'hub']
    assert len(arms) >= 4
    for x, y in ((-140, 140), (140, 140), (-140, -140), (140, -140)):
        arm = segs[at(s, labels, x, y)]
        assert arm is not hub and name in arm.ends


def test_a_flat_track_skied_one_way_is_no_hub():
    _, _, segs, _, _ = run(bundle((-200, 0), (200, 0)), flat)
    assert [sg.kind for sg in segs] == ['run']


def test_a_flat_track_skied_both_ways_is_one_two_way_link():
    passes = bundle((-200, 0), (200, 0)) + bundle((200, 0), (-200, 0))
    _, _, segs, _, _ = run(passes, flat)
    assert [sg.kind for sg in segs] == ['link']
    sg = segs[0]
    assert sg.tilt is None and sg.fall is None and sg.avg >= 0 and sg.passes == 8


def test_two_junctions_30_m_apart_are_one():
    first = bundle((220, 220), (60, 40), (0, -20), (0, -300), offs=(-4, 0, 4))
    second = bundle((-220, 190), (-60, 10), (0, -50), (0, -300), offs=(-4, 0, 4))
    a, s, segs, labels, _ = run(bundle(*TRUNK, offs=WIDE) + first + second)
    assert len(junction_names(segs)) == 1
    trunk = {at(s, labels, 0, y) for y in (200, 100, -150, -250)}
    assert len(trunk) == 2 and len(segs) == 4


LEAVING = [track((0, 300), (0, 30), (70, -40), (230, -200))]


def test_one_side_pass_without_an_official_run_is_unsure():
    _, _, segs, _, unsure = run(bundle(*TRUNK, offs=WIDE) + LEAVING)
    assert not junction_names(segs)
    assert len(unsure) == 1
    u = unsure[0]
    assert set(u) == {'c', 'angle', 'passes', 'segs'} and u['passes'] == 1 and u['angle'] >= 35
    ids = {sg.id for sg in segs}
    assert len(u['segs']) == 2 and set(u['segs']) <= ids and u['segs'][0] != u['segs'][1]


def test_one_side_pass_on_an_official_run_is_a_junction():
    runs = [OfficialRun('1', 'main', 1, np.array([(0.0, 300.0), (0.0, -300.0)])),
            OfficialRun('2', 'side', 1, np.array([(0.0, 30.0), (70.0, -40.0), (230.0, -200.0)]))]
    _, _, segs, _, unsure = run(bundle(*TRUNK, offs=WIDE) + LEAVING, official=runs)
    assert len(junction_names(segs)) == 1 and unsure == []


def test_a_fork_of_30_degrees_is_unsure():
    side = bundle((0, 300), (0, 80), (160, -200), offs=(-4, 0, 4))
    a, s, segs, labels, unsure = run(bundle(*TRUNK, offs=WIDE) + side)
    assert not junction_names(segs)
    assert len(unsure) == 1 and 25 <= unsure[0]['angle'] < 35
    assert at(s, labels, 0, -200) != at(s, labels, 130, -148)


def test_a_rise_between_two_descents_is_an_uphill_segment_of_the_arm():
    def z(x, y):
        return 2000 + np.where(y > 60, 0.2 * (y - 60), np.where(y > -60, -0.08 * (y - 60), 0.2 * (y + 60) + 9.6))
    _, s, segs, labels, _ = run(bundle(*TRUNK), z)
    up = segs[at(s, labels, 0, 0)]
    assert up.up is not None and up.up > 2 and abs(heads(up) - 180) < 10
    assert segs[at(s, labels, 0, 200)].up is None and segs[at(s, labels, 0, -200)].up is None


def test_one_pass_alone():
    _, _, segs, _, unsure = run([track(*TRUNK)])
    assert len(segs) == 1 and segs[0].passes == 1 and abs(heads(segs[0]) - 180) < 5 and unsure == []


def test_no_times():
    side = bundle((0, 300), (0, 40), (70, -40), (220, -220), offs=(-4, 0, 4))
    _, _, segs, _, _ = run(bundle(*TRUNK, offs=WIDE) + side, times=False)
    assert len(segs) == 3 and all(sg.time_s is None for sg in segs)


def test_the_arms_of_an_area_are_returned_with_their_owner_grid():
    a, c, s, sh = shaped(bundle(*TRUNK))
    got = find_arms(a, c, s, sh, CFG)
    assert len(got.arms) == 1 and got.junctions == [] and got.unsure == []
    assert ((got.owner == 0) == sh.mask).all()
    assert got.arms[0].path[0][1] > got.arms[0].path[-1][1]  # in the direction of travel


def test_with_junctions_off_the_skeleton_cuts():
    side = bundle((0, 300), (0, 80), (160, -200), offs=(-4, 0, 4))
    a, c, s, sh = shaped(bundle(*TRUNK, offs=WIDE) + side)
    segs, _ = cut_segments(a, c, s, sh, dict(CFG, junctions=False))
    assert any('-e' in e for sg in segs for e in sg.ends) and all(sg.kind == 'run' for sg in segs)


def test_a_hub_and_a_link_are_marked_in_the_numbers_and_the_arrows():
    a, s, segs, labels, _ = run([p for line in FOUR for p in bundle(*line, offs=(-4, 0, 4))], cone)
    st = segment_stats(a, segs, {})
    hub = next(sg for sg in segs if sg.kind == 'hub')
    assert st[hub.id]['kind'] == 'hub' and st[hub.id]['max'] is None and st[hub.id]['fall'] is None
    assert all('kind' not in st[sg.id] for sg in segs if sg.kind == 'run')
    arrows = arrow_features(a, segs, labels, None)
    assert {f['properties']['id'] for f in arrows} == {sg.id for sg in segs if sg is not hub}
    assert all(f['properties']['k'] == 'a' and f['properties']['len'] > 0 for f in arrows)
    a, s, segs, labels, _ = run(bundle((-200, 0), (200, 0)) + bundle((200, 0), (-200, 0)), flat)
    f, = arrow_features(a, segs, labels, None)
    assert f['properties']['k'] == '2' and segment_stats(a, segs, {})[segs[0].id]['kind'] == 'link'
