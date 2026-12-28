"""Junctions, travel direction and flat hubs (tools/surface/junctions.py and its use in cut_segments)."""
from dataclasses import replace
from functools import lru_cache
from types import SimpleNamespace

import numpy as np
import pytest

from tests.test_surface_grid import CFG, build
from tools.surface.export import arrow_features, segment_features, segment_stats
from tools.surface.grid import fit_surface
from tools.surface import junctions, segments
from tools.surface.junctions import Junction, find_arms, unhook
from tools.surface.officials import OfficialRun, match_segments
from tools.surface.segments import (_face_arms, _grow, _junction_names, _no_blobs, _no_pockets, _split_apart,
                                    cut_segments)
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
    above = at(s, labels, 0, 200)  # the trunk is cut at the crossing, and the junction named on both halves
    assert above != mid and junction_names([segs[above]]) & junction_names([segs[mid]])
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
    _, s, segs, labels, _ = run([p for line in FOUR for p in bundle(*line, offs=WIDE)], cone)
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


def test_two_lines_that_cross_on_flat_ground_leave_no_pocket():
    _, s, segs, labels, _ = run(bundle((-250, 0), (250, 0), offs=(-3, 0, 3)) + bundle((0, 250), (0, -250)), flat)
    assert all(sg.kind != 'hub' for sg in segs)
    assert np.bincount(labels[labels >= 0]).min() >= segments.POCKET_CELLS


def test_a_short_side_arm_smaller_than_a_pocket_joins_its_neighbour_and_the_others_stay():
    labels = np.full((120, 60), -1)
    labels[:, 10:30] = 0
    labels[50:62, 10:25] = 1    # 180 cells, 45 m, what is left of a longer arm
    labels[:, 30:32] = 2        # 240 cells, 360 m long
    labels[:15, 50:60] = 3      # alone
    labels[90:102, 10:25] = 4   # a climb
    labels[10:22, 10:25] = 5    # cut out of the arm around it by steepness
    want = np.where(labels == 1, 0, labels)
    pieces = [(k, 0.0, m, ()) for k, m in ((0, 360.0), (1, 155.0), (2, 360.0), (3, 45.0), (4, 45.0), (0, 45.0))]
    _no_pockets(labels, pieces, set(), np.where(labels == 4, -.1, .2), 40)
    assert np.array_equal(labels, want)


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
    a, s, segs, labels, _ = run([p for line in FOUR for p in bundle(*line, offs=WIDE)], cone)
    st = segment_stats(a, segs, {})
    hub = next(sg for sg in segs if sg.kind == 'hub')
    assert st[hub.id]['kind'] == 'hub' and st[hub.id]['max'] is None and st[hub.id]['fall'] is None
    assert all('kind' not in st[sg.id] for sg in segs if sg.kind == 'run')
    arrows = arrow_features(a, segs, labels, None)
    marked = {f['properties']['id'] for f in segment_features(a, segs, labels, s) if f['properties'].get('f')}
    assert marked == {sg.id for sg in segs if sg.kind == 'hub'}  # the map gives flat ground its own look
    assert {f['properties']['id'] for f in arrows} == {sg.id for sg in segs if sg is not hub}
    assert all(f['properties']['k'] == 'a' and f['properties']['len'] > 0 for f in arrows)
    a, s, segs, labels, _ = run(bundle((-200, 0), (200, 0)) + bundle((200, 0), (-200, 0)), flat)
    f, = arrow_features(a, segs, labels, None)
    assert f['properties']['k'] == '2' and segment_stats(a, segs, {})[segs[0].id]['kind'] == 'link'


def test_two_bundles_head_on_at_a_flat_base_give_a_hub():
    def bowl(x, y):  # a flat base 100 m long between two slopes
        return 2000 + 0.2 * np.maximum(np.abs(x) - 50, 0)
    west = [track((-250, 0), (30, 0), off=o) for o in (-18, -9, 0, 9, 18)]
    east = [track((250, 0), (-30, 0), off=o) for o in (-18, -9, 0, 9, 18)]
    a, s, segs, labels, _ = run(west + east, bowl)
    hub, = [sg for sg in segs if sg.kind == 'hub']
    assert len(segs) == 3 and all(hub.ends[0] in sg.ends for sg in segs)
    assert at(s, labels, -200, 0) != at(s, labels, 200, 0)


def test_a_two_way_corridor_stays_a_link_and_is_no_hub():
    _, _, segs, _, _ = run(bundle((-200, 0), (200, 0)) + bundle((200, 0), (-200, 0)), flat)
    assert [sg.kind for sg in segs] == ['link']


def tilted(x, y):  # 20 % down to the south, and 8 % falling to the west: a southbound skier's right
    return 2000 + 0.2 * y + 0.08 * x


def test_passes_both_ways_leave_the_tilt_of_the_way_most_ski():
    down = [track(*TRUNK, off=o) for o in (-6, -2, 2, 6)]
    back = [track((0, -300), (0, 300), off=o) for o in (-4, 0, 4)]
    a, c, s, sh = shaped(down + back, tilted)
    segs, labels = cut_segments(a, c, s, sh, CFG)
    for sg in segs:
        assert sg.kind == 'run' and sg.up is None and abs(heads(sg) - 180) < 5
        assert abs(sg.tilt - .08) < .01 and abs(sg.fall - 270) < 5 and abs(sg.steepest - .2) < .02
    inside = labels >= 0
    assert np.nanmin(s.along[inside]) > 0 and abs(np.nanmedian(sh.tilt[inside]) - .08) < .01
    assert np.isfinite(sh.steep[inside]).mean() > .9 and np.nanmin(sh.steep[inside]) > 0
    assert not any(sg.rough for sg in segs)


@pytest.mark.parametrize('line, zfun', [
    (TRUNK, tilted),
    (((0, 250), (0, 50), (15, 15), (50, 0), (250, 0)), lambda x, y: 2000 + 0.2 * y - 0.2 * x),
])
def test_one_direction_only_gives_the_numbers_of_the_mean_heading(monkeypatch, line, zfun):
    def numbers():
        _, _, segs, _, _ = run(bundle(*line), zfun)
        return [(sg.avg, sg.steepest, sg.tilt, sg.length_m) for sg in segs]
    got = numbers()
    monkeypatch.setattr(segments, '_face_arms', lambda *_: None)
    want = numbers()
    assert len(got) == len(want)
    for g, w in zip(got, want):
        assert g[0] == pytest.approx(w[0], abs=.002) and g[1] == pytest.approx(w[1], abs=.002)
        assert (g[2] is None) == (w[2] is None) and (g[2] is None or g[2] == pytest.approx(w[2], abs=.002))
        assert g[3] == w[3]


def test_a_hook_at_an_end_of_a_line_is_cut_off_and_a_bend_is_not():
    straight = np.stack([np.zeros(30), 5.0 * np.arange(30)], axis=1)
    hook = np.array([(-14.0, 14), (-10, 10.5), (-7, 7), (-3.5, 3.5)])
    got = unhook(np.concatenate([hook, straight]))
    assert np.allclose(got, straight[-len(got):]) and len(got) >= 29
    got = unhook(np.concatenate([straight, (hook * (1, -1) + straight[-1])[::-1]]))
    assert np.allclose(got, straight[:len(got)]) and len(got) >= 29
    t = np.linspace(0, np.pi / 2, 40)
    bend = 120 * np.stack([np.cos(t), np.sin(t)], axis=1)
    assert len(unhook(bend)) == len(bend)


def test_ground_without_a_pass_gets_a_line_as_long_as_it_is():
    a, c, s, sh = shaped(bundle(*TRUNK))
    mask = np.zeros_like(sh.mask)
    mask[5:110, 2:6] = True  # nobody skis this strip beside the track
    got = find_arms(a, c, s, replace(sh, mask=mask), CFG)
    arm, = got.arms
    assert (len(arm.path) - 1) * 5.0 > 250
    assert np.allclose(np.hypot(*np.diff(arm.path, axis=0).T), 5.0)


def test_junctions_share_a_name_only_when_they_share_an_arm():
    def j(x, trunk, side):
        return Junction(x, 0.0, trunk, side, 2, 60.0, 0.0, True)
    assert _junction_names('t', [j(0, 0, 1), j(20, 2, 3)], 40, 0) == ['t-j0', 't-j1']
    assert _junction_names('t', [j(0, 0, 1), j(20, 0, 3), j(30, 4, 3)], 40, 0) == ['t-j0'] * 3


def test_every_side_arm_of_an_x_ends_on_a_name_another_segment_has():
    _, _, segs, _, _ = run(bundle((-120, 300), (120, -300)) + bundle((120, 300), (-120, -300)))
    for sg in segs:
        for name in sg.ends:
            if '-j' in name:
                assert sum(name in o.ends for o in segs) >= 2, (sg.id, name)


def test_a_junction_that_does_not_cut_the_trunk_is_named_on_it():
    side = bundle((220, -100), (60, -220), (0, -280), (0, -300), offs=(-4, 0, 4))
    a, s, segs, labels, _ = run(bundle(*TRUNK, offs=WIDE) + side)
    trunk = segs[at(s, labels, 0, 100)]
    name, = junction_names(segs)
    assert name in trunk.ends and name in segs[at(s, labels, 150, -148)].ends


def test_a_lobe_on_a_corner_goes_to_the_neighbour_and_a_narrow_place_stays():
    labels = np.full((30, 40), -1)
    labels[5:20, 5:20] = 0  # a hub
    labels[5:20, 25:35] = 1
    labels[20:24, 20:25] = 0  # 5 x 4 cells on the hub's corner
    labels[24:29, 18:30] = 1  # which the neighbour borders
    want = labels.copy()
    want[20:24, 20:25] = 1
    _no_blobs(labels)
    assert np.array_equal(labels, want)
    labels = np.full((30, 40), -1)
    labels[5:25, 5:20] = 0
    labels[14:16, 20:26] = 0  # a 2 cell neck at the mask's edge, with a lobe beyond it
    labels[11:19, 26:32] = 0
    labels[25:29, 5:20] = 1
    want = labels.copy()
    _no_blobs(labels)
    assert np.array_equal(labels, want)


def test_a_thin_spike_along_a_flat_area_goes_to_the_flat_area():
    labels = np.full((50, 60), -1)
    labels[20:40, 5:30] = 0
    labels[5:20, 5:30] = 1  # the slope that comes in from below
    want = labels.copy()
    labels[20:32, 27:30] = 1  # its spike up the flat area's side: 12 cells long, 3 wide at the foot, no neck
    labels[28:32, 27] = 0
    _no_blobs(labels)
    assert (labels == want).mean() > 0.997  # at most the foot's corner cells stay rounded
    # a narrow slope that borders another only at its end keeps its cells
    labels = np.full((50, 60), -1)
    labels[5:20, 5:30] = 1
    labels[20:35, 15:18] = 1
    labels[35:45, 5:30] = 0
    want = labels.copy()
    _no_blobs(labels)
    assert np.array_equal(labels, want)


def test_a_strip_between_two_other_slopes_goes_to_them():
    labels = np.full((80, 90), -1)
    labels[5:75, 5:42] = 0
    labels[5:75, 42:80] = 1
    want = labels.copy()
    labels[35:42, 25:42] = 1  # 21 m wide, 51 m into the slope beside it
    _no_blobs(labels)
    assert (labels == want).mean() > 0.995
    # the same strip over open snow borders nothing else, and a slope narrow all along has no strips
    labels = np.full((80, 90), -1)
    labels[5:75, 42:80] = 1
    labels[35:42, 25:42] = 1
    labels[5:75, 82:89] = 0
    want = labels.copy()
    _no_blobs(labels)
    assert np.array_equal(labels, want)


def test_skiers_near_the_slope_beside_do_not_cut_a_strip_out_of_it():
    left = [track((x, 600), (x, 0)) for x in range(-20, 21, 5)]
    right = [track((x, 600), (x, 0)) for x in range(70, 131, 10)]
    near = [track((70, 600), (70, 350), (x, 325), (x, 285), (70, 260), (70, 0)) for x in (38, 54)]
    _, s, segs, labels, _ = run(left + right + near)
    assert {at(s, labels, 100, y) for y in range(100, 501, 10)} == {at(s, labels, 100, 300)}
    assert at(s, labels, 0, 300) != at(s, labels, 100, 300)


def test_a_large_cut_off_part_is_a_segment_of_its_own_and_a_short_one_joins_its_neighbour():
    labels = np.full((150, 40), -1)
    labels[:100, 5:20] = 0
    labels[120:150, 5:25] = 0  # 90 m long, 600 cells
    labels[:150, 25:35] = 1
    labels[100:120, 25:35] = 1
    s = SimpleNamespace(cell=3.0, x0=0.0, y0=0.0)
    arms = [SimpleNamespace(kind='run', path=np.stack([np.full(91, x), 5.0 * np.arange(91)], 1)) for x in (36, 90)]
    pieces = [(0, 0.0, 450.0, ('a', 'b')), (1, 0.0, 450.0, ('c', 'd'))]
    short = labels.copy()
    _split_apart(labels, pieces, s, arms, 60)
    assert len(pieces) == 3 and (labels[120:150, 5:25] == 2).all() and abs(pieces[2][2] - pieces[2][1] - 90) < 10
    assert abs(pieces[0][2] - 300) < 10
    short[120:150, 25:35] = 1
    short[120:150, 24] = 1
    pieces = pieces[:2]
    _split_apart(short, pieces, s, arms, 120)
    assert len(pieces) == 2 and (short[120:150, 5:24] == 1).all()


def two(*pts, offs=SPREAD):
    return bundle(*pts, offs=offs) + bundle(*pts[::-1], offs=offs)


ARC = [(100 * np.cos(t), 100 * np.sin(t)) for t in np.linspace(0, np.pi, 20)]


@pytest.mark.parametrize('line', [
    ((-200, 0), (0, 0), (0, 200)),
    ((-120, 0), (0, 0), (0, 120)),
    ((-150, 0), (0, 0), (0, 80), (-150, 80)),
    ARC,
], ids=['L', 'small L', 'U', 'half circle'])
def test_a_bent_two_way_corridor_stays_a_link(line):
    _, _, segs, _, _ = run(two(*line), flat)
    assert [sg.kind for sg in segs] == ['link']


def test_a_base_met_head_on_and_crossed_by_one_bundle_is_one_hub():
    def base(x, y):
        return 2000 + 0.2 * np.maximum(np.maximum(np.abs(x), np.abs(y)) - 50, 0)
    west = [track((-250, 0), (30, 0), off=o) for o in (-18, -9, 0, 9, 18)]
    east = [track((250, 0), (-30, 0), off=o) for o in (-18, -9, 0, 9, 18)]
    _, _, segs, _, _ = run(west + east + [track((0, -150), (0, 150), off=o) for o in (-9, 0, 9)], base)
    assert sum(sg.kind == 'hub' for sg in segs) == 1


@pytest.mark.parametrize('line', [((-217, 125), (217, -125)), ((-250, 0), (250, 0))], ids=['60', '90'])
def test_passes_crossing_a_trunk_do_not_bend_its_steepness(line):
    def south(x, y):  # one slope, 20 % down to the south
        return 2000 + 0.2 * y
    passes = bundle((0, 300), (0, -300), offs=(-6, -2, 2, 6)) + bundle(*line, offs=(-4, 0, 4))
    a, c, s, sh = shaped(passes, south)
    cut_segments(a, c, s, sh, CFG)
    r, col = int((0 - s.y0) // s.cell), int((0 - s.x0) // s.cell)
    assert s.along[r, col] == pytest.approx(0.2, abs=.005) and s.cross[r, col] == pytest.approx(0, abs=.005)
    assert abs(sh.tilt[r, col]) < .02


def test_a_link_fitted_against_its_line_is_no_climb():
    """A cell of a link whose passes mostly head back along it reads as a climb beyond uphill_max that way."""
    xy = np.stack([np.full(21, 1.5), 5.0 * np.arange(21)], 1)  # the arm runs north
    arm = SimpleNamespace(kind='link', path=xy, cells=np.array([10 * 4]), at=np.array([30.0]))
    s = SimpleNamespace(cell=3.0, x0=0.0, y0=0.0, split=None, passes=np.full((40, 4), 5),
                        along=np.full((40, 4), np.nan), cross=np.zeros((40, 4)), hx=np.zeros((40, 4)),
                        hy=np.full((40, 4), -1.0))
    s.along[10, 0] = 0.2  # 20 % down to the south
    sh = SimpleNamespace(cell=3.0, steep=s.along.copy(), tilt=s.cross.copy(), dem_fill=np.zeros((40, 4), bool),
                         thin=np.zeros((40, 4), bool))
    back = SimpleNamespace(xy=np.array([(1.5, 31.5)]), h=np.array([-np.pi / 2]))
    _face_arms(s, sh, CFG, [arm], back)
    assert s.along[10, 0] == pytest.approx(0.2)


def test_a_segment_given_cells_outside_its_box_is_still_cleaned():
    labels = np.full((60, 60), -1)
    labels[0:20, 0:20] = 0
    labels[40:60, 0:20] = 2  # its box does not reach what it is given below
    labels[20:40, 0:6] = 2
    boxes = [(slice(0, 20), slice(0, 20))]
    _grow(boxes, 0, np.array([30]), np.array([40]))
    assert boxes[0] == (slice(0, 31), slice(0, 41))


BUSY = (-6, -3, 0, 3, 6, 9)


def test_a_bundle_coming_in_at_18_degrees_keeps_its_own_ground():
    t = np.tan(np.radians(18))
    side = bundle((250 * t, 250), (0, 0), (0, -200), offs=(-3, 0, 3))
    _, s, _, labels, _ = run(bundle(*TRUNK, offs=BUSY) + side)
    for y in (90, 130, 180):
        assert at(s, labels, y * t, y) != at(s, labels, 0, y)


def test_a_side_run_leaving_at_25_degrees_starts_at_the_edge_of_the_trunk():
    t = np.tan(np.radians(25))
    side = bundle((0, 300), (0, 0), (300 * t, -300), offs=(-3, 0, 3))
    _, s, _, labels, _ = run(bundle(*TRUNK, offs=BUSY) + side)
    trunk = at(s, labels, 0, -60)
    assert at(s, labels, 12, -60) == trunk and at(s, labels, 60 * t, -60) != trunk


def test_passes_over_120_metres_of_one_slope_are_one_arm():
    y = np.arange(300.0, -301.0, -5.0)
    passes = [(x + 10 * np.sin(y / 8 + 1.7 * k + 2.9 * j), y) for k, x in enumerate(range(-50, 51, 10)) for j in (0, 1)]
    _, _, segs, _, unsure = run(passes)
    assert len(segs) == 1 and not junction_names(segs) and unsure == []


def test_two_official_runs_side_by_side_on_one_wide_field_keep_their_names():
    """Passes fill the ground between two runs 150 m apart. As one segment it would be too wide to lie on either."""
    line = (0, 300), (0, -300)
    passes = bundle(*line) + bundle(*line, offs=range(-15, 196, 15))
    runs = [OfficialRun(name, name, 1, np.array(line, float) + [x, 0.0], n)
            for n, (name, x) in enumerate((('left', 0.0), ('right', -150.0)))]
    _, s, segs, labels, _ = run(passes, official=runs)
    got = match_segments(segs, labels, s, runs, CFG)
    named = [got[segs[at(s, labels, x, 0)].id].run for x in (0, -150)]
    assert [r and r.name for r in named] == ['left', 'right']


def test_the_hook_cut_off_a_line_still_counts_in_the_length(monkeypatch):
    def length():
        _, _, segs, _, _ = run(bundle(*TRUNK), flat)
        return sum(sg.length_m for sg in segs)
    want = length()
    monkeypatch.setattr(junctions, 'unhook', lambda path: path[5:-3])
    assert length() == pytest.approx(want, abs=10)


def test_a_crossing_beside_a_head_on_base_leaves_it_one_whole_hub():
    def base(x, y):
        return 2000 + 0.2 * np.maximum(np.maximum(np.abs(x), np.abs(y)) - 75, 0)
    offs = range(-72, 73, 9)
    head_on = ([track((-250, 0), (60, 0), off=o) for o in offs] + [track((250, 0), (-60, 0), off=o) for o in offs])

    def hubs(passes):
        _, _, segs, _, _ = run(passes, base)
        return [len(sg.cells) for sg in segs if sg.kind == 'hub']

    alone, = hubs(head_on)
    crossed, = hubs(head_on + [track((60, -200), (60, 200), off=o) for o in (-3, 3)])
    assert crossed > 0.85 * alone


def test_wide_turns_about_a_parallel_line_split_a_slope_no_more_than_before():
    def slope(seed):
        y = np.arange(300.0, -301.0, -5.0)
        phase = np.random.default_rng(seed).uniform(0, 2 * np.pi, 10)
        return [(x + 15 * np.sin(2 * np.pi * y / 150 + p), y) for x, p in zip(np.linspace(-30, 30, 10), phase)]

    def segments_over_four_slopes(**set_):
        return sum(len(run(slope(seed), **set_)[2]) for seed in range(4))

    assert segments_over_four_slopes() <= segments_over_four_slopes(parallel_deg=35)


def test_a_short_part_that_joins_one_split_off_before_it():
    labels = np.full((150, 40), -1)
    labels[:80, 0:10] = 0
    labels[100:150, 10:20] = 0  # long cut-off part, becomes segment 2
    labels[:40, 30:40] = 1
    labels[110:120, 20:26] = 1  # short cut-off part whose longest border is with it
    s = SimpleNamespace(cell=3.0, x0=0.0, y0=0.0)
    arms = [SimpleNamespace(kind='run', path=np.stack([np.full(91, x), 5.0 * np.arange(91)], 1)) for x in (15, 105)]
    pieces = [(0, 0.0, 450.0, ('a', 'b')), (1, 0.0, 450.0, ('c', 'd'))]
    _split_apart(labels, pieces, s, arms, 120)
    assert len(pieces) == 3 and (labels[110:120, 20:26] == 2).all()


def test_a_corridor_beside_a_hub_stays_a_link():
    cross = bundle((-60, 0), (60, 0), offs=(-9, -3, 3, 9)) + bundle((0, -60), (0, 60), offs=(-9, -3, 3, 9))
    corridor = two((30, 0), (330, 0))
    _, _, segs, _, _ = run(cross + corridor, flat)
    assert sorted(sg.kind for sg in segs if sg.length_m > 100) == ['link']


def climb_then_flat(tail):
    """200 m down, a 100 m climb, then `tail` m flat, starting 10 m further down than the bins would have it."""
    def z(x, y):
        d = np.asarray(-y, float)
        return 2000 - 0.2 * np.minimum(d, 210) + 0.06 * np.clip(d - 210, 0, 100)
    return run(bundle((0, 0), (0, -310 - tail), offs=tuple(range(-45, 46, 6))), z)


def test_a_climb_with_less_than_a_bin_after_it_keeps_the_end():
    # the climb's end fell on the last bin of the arm, 0 m of line after it: ZeroDivisionError
    a, s, segs, labels, _ = climb_then_flat(20)
    assert min(g.length_m for g in segs) >= CFG['bin_m']
    top, climb = sorted(segs, key=lambda g: -g.centre[1])
    assert climb.up is not None and top.up is None
    segment_stats(a, segs, {})


def test_a_flat_end_of_a_bin_or_more_stays_its_own_piece():
    a, s, segs, labels, _ = climb_then_flat(60)
    top, climb, end = sorted(segs, key=lambda g: -g.centre[1])
    assert climb.up is not None and end.up is None and end.length_m >= CFG['bin_m']


@pytest.mark.parametrize('first', [0, 3, 9, 99])
def test_a_tied_vote_for_the_official_run_goes_to_the_bigger_one(first):
    """Two runs along the same way: the longer group wins, whatever numbers the groups have in the whole file."""
    way = np.array([(0.0, 300.0), (0.0, -300.0)])
    small = OfficialRun('1', 'small', 1, way, first, (-600.0, -1, first))
    big = OfficialRun('2', 'big', 1, way + [2.0, 0.0], first + 1, (-900.0, -1, first + 1))
    path = np.column_stack([np.ones(60), np.arange(290.0, -10.0, -5.0)])
    assert junctions.official_lookup([small, big])(path) == first + 1
    assert junctions.official_lookup([big, small])(path) == first + 1
