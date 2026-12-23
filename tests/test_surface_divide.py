import json
import time
from types import SimpleNamespace

import numpy as np
import pytest
from scipy import ndimage

from tools.surface.area import to_lonlat
from tools.surface.divide import (SURFACE_LIFTS, Divided, divide, fill_strips, lift_strips, read_lifts, between_runs, _piece_lengths,
                                  keep_long_cuts, pick_group, run_labels, trim_fringe)
from tools.surface.officials import OfficialRun, _densify, group_key

CELL = 3.0
NY, NX = 240, 120
MIN_SEG = 120.0
N8 = np.ones((3, 3), int)


def ribbon(width=30.0, y0=60.0, y1=660.0, ny=NY, nx=NX):
    ys = (np.arange(ny) + 0.5) * CELL
    xs = (np.arange(nx) + 0.5) * CELL
    X, Y = np.meshgrid(xs, ys)
    return (np.abs(X - nx * CELL / 2) <= width / 2) & (Y >= y0) & (Y <= y1)


def run(rid, pts, group=None, size=(0.0, 0, 0)):
    return OfficialRun(rid, rid, 1, np.asarray(pts, float), group, size)


def line(x, y0, y1):
    return [[x, y0], [x, y1]]


CX = NX * CELL / 2


def pieces(mask):
    return ndimage.label(mask, N8)[1]


def divide_steps(mask, runs):
    labels, _ = run_labels(mask, 0.0, 0.0, CELL, runs, 40.0)
    strip = between_runs(mask, labels)
    return labels, strip, keep_long_cuts(mask, strip, CELL, MIN_SEG)


def test_two_runs_end_to_end_cut_once():
    mask = ribbon()
    runs = [run('A', line(CX, 360, 660)), run('B', line(CX, 60, 360))]
    labels, strip, cuts = divide_steps(mask, runs)
    assert strip.any() and (strip <= mask).all()
    assert pieces(mask) == 1
    assert pieces(mask & ~cuts) == 2
    assert ndimage.label(cuts, N8)[1] == 1
    ys = np.nonzero(cuts)[0] * CELL
    assert 330 <= ys.min() and ys.max() <= 390
    assert np.ptp(np.nonzero(cuts)[0]) <= 3  # about 2 cells wide


def test_side_by_side_runs_cut_lengthwise():
    mask = ribbon(width=90.0)
    runs = [run('L', line(CX - 30, 60, 660)), run('R', line(CX + 30, 60, 660))]
    labels, strip, cuts = divide_steps(mask, runs)
    rest = mask & ~cuts
    lab, n = ndimage.label(rest, N8)
    assert n == 2
    cols = [np.nonzero(lab == k)[1].mean() for k in (1, 2)]
    assert min(cols) < NX / 2 < max(cols)


def test_overlapping_runs_one_label():
    mask = ribbon()
    runs = [run('A', line(CX, 60, 360), size=(0.0, 0, 1)), run('B', line(CX, 60, 360), size=(1.0, 0, 1))]
    labels, strip, cuts = divide_steps(mask, runs)
    assert not strip.any() and not cuts.any()
    assert len(set(labels[labels >= 0].tolist())) == 1


def test_offset_overlap_one_stable_label():
    mask = ribbon(width=30.0)
    runs = [run('A', line(CX, 60, 660), size=(0.0, 0, 1)), run('B', line(CX + 10, 60, 660), size=(1.0, 0, 1))]
    labels, strip, cuts = divide_steps(mask, runs)
    assert not strip.any() and not cuts.any()
    assert len(set(labels[labels >= 0].tolist())) == 1


def test_three_way_junction_keeps_all_long_cuts():
    mask = np.zeros((200, 200), bool)
    mask[90:100, 20:180] = True    # a bar
    mask[100:200, 95:105] = True   # a stem under its middle
    runs = [run('L', [[22 * CELL, 95 * CELL], [95 * CELL, 95 * CELL]]),
            run('R', [[105 * CELL, 95 * CELL], [178 * CELL, 95 * CELL]]),
            run('S', [[100 * CELL, 105 * CELL], [100 * CELL, 198 * CELL]])]
    labels, _ = run_labels(mask, 0.0, 0.0, CELL, runs, 40.0)
    strip = between_runs(mask, labels)
    cuts = keep_long_cuts(mask, strip, CELL, 120.0)
    assert pieces(mask) == 1 and pieces(mask & ~cuts) == 3
    assert (cuts <= strip).all()


def test_two_cuts_in_one_component():
    mask = ribbon(y1=1260.0, ny=480)
    runs = [run('A', line(CX, 60, 460)), run('B', line(CX, 460, 860)), run('C', line(CX, 860, 1260))]
    labels, _ = run_labels(mask, 0.0, 0.0, CELL, runs, 40.0)
    cuts = keep_long_cuts(mask, between_runs(mask, labels), CELL, MIN_SEG)
    assert pieces(mask) == 1 and pieces(mask & ~cuts) == 3
    assert ndimage.label(cuts, N8)[1] == 2


def test_vectorised_labels_match_pick_group():
    rng = np.random.default_rng(3)
    ny, nx = 40, 40
    mask = rng.random((ny, nx)) < 0.8
    runs = []
    for i in range(7):
        pts = rng.random((3, 2)) * [nx * CELL, ny * CELL]
        runs.append(run(f'r{i}', pts, group=i % 4 if i < 6 else None,
                        size=(float(rng.integers(0, 3)), int(rng.integers(0, 2)), 0)))
    reach = 25.0
    labels, keys = run_labels(mask, 0.0, 0.0, CELL, runs, reach)
    groups = {}
    for r in sorted(runs, key=lambda r: r.id):
        groups.setdefault(group_key(r), []).append(r)
    for row, col in zip(*np.nonzero(mask)):
        p = np.array([(col + 0.5) * CELL, (row + 0.5) * CELL])
        found = []
        for rs in groups.values():
            cnts = [(int((np.hypot(*(_densify(r.xy) - p).T) <= reach).sum()), r) for r in rs]
            tot = sum(c for c, _ in cnts)
            top = max(cnts, key=lambda cr: cr[0])  # first piece wins ties
            if tot:
                found.append((tot, top[1].size, top[1].id, top[1]))
        win = pick_group(found)
        want = -1 if win is None else keys.index(group_key(win[3]))
        assert labels[row, col] == want, (row, col)


def test_pieces_of_one_group_do_not_cut():
    mask = ribbon()
    runs = [run('A', line(CX, 360, 660), group=3), run('B', line(CX, 60, 360), group=3)]
    labels, keys = run_labels(mask, 0.0, 0.0, CELL, runs, 40.0)
    assert keys == [3]
    assert not between_runs(mask, labels).any()


def test_short_piece_cut_is_dropped():
    mask = ribbon()
    runs = [run('A', line(CX, 60 + 60, 660)), run('B', line(CX, 60, 60 + 60))]
    labels, strip, cuts = divide_steps(mask, runs)
    assert strip.any()
    assert not cuts.any()


def test_no_runs_no_change():
    mask = ribbon()
    labels, keys = run_labels(mask, 0.0, 0.0, CELL, [], 40.0)
    assert keys == [] and (labels == -1).all()
    assert not between_runs(mask, labels).any()


def test_no_run_never_cuts():
    mask = ribbon()
    labels, _ = run_labels(mask, 0.0, 0.0, CELL, [run('A', line(CX, 60, 200)), run('B', line(CX, 500, 660))], 40.0)
    assert (labels[mask & (np.arange(NY)[:, None] * CELL > 300) & (np.arange(NY)[:, None] * CELL < 420)] == -1).all()
    assert not between_runs(mask, labels).any()


def test_group_key_and_pick_group():
    assert group_key(run('x', line(0, 0, 9))) == ('id', 'x')
    assert group_key(run('x', line(0, 0, 9), group=4)) == 4
    big, small = run('b', line(0, 0, 9), size=(0.0, 0, 1)), run('s', line(0, 0, 9), size=(1.0, 0, 1))
    assert pick_group([]) is None
    f = [(10, small.size, 's', small), (9, big.size, 'b', big)]
    assert pick_group(f)[3] is big
    f = [(10, small.size, 's', small), (5, big.size, 'b', big)]
    assert pick_group(f)[3] is small


def test_timing_big_grid():
    import time
    n = 2000
    mask = np.ones((n, n), bool)
    rng = np.random.default_rng(1)
    runs = []
    for i in range(20):
        a, b = rng.random(2) * n * CELL, rng.random(2) * n * CELL
        runs.append(run(f'r{i}', [[a[0], 0], [b[0], n * CELL]]))
    t0 = time.time()
    labels, _ = run_labels(mask, 0.0, 0.0, CELL, runs, 40.0)
    strip = between_runs(mask, labels)
    keep_long_cuts(mask, strip, CELL, MIN_SEG)
    print('big grid seconds', time.time() - t0)
    assert time.time() - t0 < 30


def test_short_piece_between_long_runs_keeps_one_cut():
    mask = ribbon()
    strip = np.zeros_like(mask)
    strip[100:102] = True   # A | B, A is 240 m long
    strip[118:120] = True   # B | C, B is about 50 m
    strip &= mask
    cuts = keep_long_cuts(mask, strip, CELL, MIN_SEG)
    assert ndimage.label(cuts, N8)[1] == 1
    assert pieces(mask & ~cuts) == 2


def test_diagonal_strip_is_measured_not_short_cut():
    m = np.zeros((60, 60), bool)
    m[np.arange(35), np.arange(35)] = True
    _, length = _piece_lengths(m, CELL, {1: 120.0})
    assert length[1] >= 120.0


# ---- trim_fringe ----
FCFG = {'cell_m': 3, 'thin_passes': 3, 'fringe_ratio': 0.25, 'fringe_m': 25, 'fringe_share': 0.7}


def _grid(ny=200, nx=200):
    return np.zeros((ny, nx), bool), np.zeros((ny, nx), np.float32)


def _fill(mask, passes, r0, r1, c0, c1, n):
    mask[r0:r1, c0:c1] = True
    passes[r0:r1, c0:c1] = n


def test_fringe_beside_a_band_is_trimmed():
    mask, passes = _grid()
    _fill(mask, passes, 40, 160, 80, 94, 12)   # band 42 m wide
    _fill(mask, passes, 40, 160, 94, 101, 1)   # strip 21 m wide, one side
    labels = np.full(mask.shape, -1, np.int32)
    kept, removed = trim_fringe(mask, passes, labels, FCFG)
    assert (kept <= mask).all() and (removed == (mask & ~kept)).all()
    assert (kept[:, 80:94] == mask[:, 80:94]).all()  # band untouched
    strip = np.zeros_like(mask)
    strip[40:160, 94:101] = True
    assert removed[strip].mean() > 0.5  # all but the smoothed edge next to the band
    assert not removed[:, :94].any()
    assert removed[40:160, 97:101].all()


def test_line_of_its_own_is_kept():
    mask, passes = _grid(300, 200)
    _fill(mask, passes, 40, 160, 80, 94, 12)
    _fill(mask, passes, 100, 106, 94, 160, 1)  # 6-cell wide traverse, 200 m long
    kept, removed = trim_fringe(mask, passes, np.full(mask.shape, -1, np.int32), FCFG)
    assert not removed[100:106, 110:160].any()
    assert kept[100:106, 110:160].all()


def test_link_between_two_runs_is_kept():
    mask, passes = _grid()
    _fill(mask, passes, 40, 160, 40, 54, 12)
    _fill(mask, passes, 40, 160, 66, 80, 12)
    _fill(mask, passes, 90, 97, 54, 66, 1)  # 12 cells = 36 m? 7 cells x 12 cells link
    labels = np.full(mask.shape, -1, np.int32)
    labels[:, :60] = 0
    labels[:, 60:] = 1
    labels[~mask] = -1
    kept, removed = trim_fringe(mask, passes, labels, FCFG)
    assert not removed.any()
    # the same piece with one run group on both sides is a fringe-like piece touching one core: still two cores
    kept2, removed2 = trim_fringe(mask, passes, np.where(mask, 0, -1).astype(np.int32), FCFG)
    assert not removed2.any()  # two separate core areas also protect it


def test_component_without_core_is_kept():
    mask, passes = _grid()
    _fill(mask, passes, 40, 160, 40, 100, 1)
    passes[40:160, 70:100] = 2
    kept, removed = trim_fringe(mask, passes, np.full(mask.shape, -1, np.int32), FCFG)
    assert (kept == mask).all() and not removed.any()


def test_relative_core_on_small_samples():
    mask, passes = _grid()
    # every cell is under thin_passes (6), so an absolute test sees all of it as thin; fringe_ratio 0.25 of
    # a 5-pass band is 1.25, above the fringe's 1 pass (a 3-pass band would put the line at 0.75 < 1)
    cfg = dict(FCFG, thin_passes=6)
    _fill(mask, passes, 40, 160, 80, 94, 5)
    _fill(mask, passes, 40, 160, 94, 101, 1)
    kept, removed = trim_fringe(mask, passes, np.full(mask.shape, -1, np.int32), cfg)
    assert removed[40:160, 98:101].all()
    assert not removed[:, 80:94].any()


def test_trim_fringe_2000_grid_is_fast():
    n = 2000
    mask = np.zeros((n, n), bool)
    passes = np.zeros((n, n), np.float32)
    rng = np.random.default_rng(1)
    for k in range(40):  # bands with fringes, some traverses
        c = 30 + k * 48
        mask[100:1900, c:c + 14] = True
        passes[100:1900, c:c + 14] = 12
        mask[100:1900, c + 14:c + 20] = True
        passes[100:1900, c + 14:c + 20] = 1
    mask[1000:1006, :20] = True  # a traverse of its own, off the bands
    passes[1000:1006, :20] = 1
    passes += rng.random((n, n)).astype(np.float32) * mask
    labels = np.full(mask.shape, -1, np.int32)
    t = time.time()
    kept, removed = trim_fringe(mask, passes, labels, FCFG)
    dt = time.time() - t
    print('trim_fringe 2000x2000: %.2f s' % dt)
    assert dt < 30 and removed.any()


def test_link_with_one_core_carrying_two_labels_is_kept():
    mask, passes = _grid()
    _fill(mask, passes, 40, 160, 40, 54, 12)   # one core: left band ...
    _fill(mask, passes, 100, 106, 54, 66, 12)  # ... a well-skied bridge ...
    _fill(mask, passes, 40, 160, 66, 80, 12)   # ... right band
    _fill(mask, passes, 50, 57, 54, 66, 1)     # a thin piece between the two bands
    labels = np.full(mask.shape, -1, np.int32)
    labels[:, :60] = 0
    labels[:, 60:] = 1
    labels[~mask] = -1
    kept, removed = trim_fringe(mask, passes, labels, FCFG)
    assert not removed[50:57, 54:66].any()
    # with one label only, the same piece touches one core area on both sides and is fringe-like
    kept1, removed1 = trim_fringe(mask, passes, np.where(mask, 0, -1).astype(np.int32), FCFG)
    assert removed1[50:57, 54:66].any()


# ---- lift_strips ----
LCFG = {'lift_cross_passes': 2}
LON0, LAT0 = 10.0, 47.0


def lift_case(mask, passes_xy, lift_xy, ltype='drag_lift'):
    """(a, c, lifts): passes_xy is a list of point lists (one pass each), lift_xy the line in metres."""
    xy = np.concatenate([np.asarray(p, float) for p in passes_xy])
    pid = np.concatenate([np.full(len(p), i) for i, p in enumerate(passes_xy)])
    a = SimpleNamespace(lon0=LON0, lat0=LAT0, xy=xy, pass_id=pid)
    c = SimpleNamespace(reliable=np.ones(len(xy), bool))
    lon, lat = to_lonlat(a, *np.asarray(lift_xy, float).T)
    lifts = [{'type': ltype, 'lonlat': np.stack([lon, lat], axis=1)}]
    return a, c, lifts


def wide(width=120.0, **kw):
    return ribbon(width=width, **kw)


def vpass(x, y0=100.0, y1=620.0, step=10.0):
    ys = np.arange(y0, y1, step)
    return [[x, y] for y in ys]


def hop(y, x0, x1, step=10.0):
    """A pass that moves sideways from x0 to x1 at height y."""
    xs = np.arange(x0, x1 + 1e-9, step)
    return [[x, y] for x in xs]


def strip_for(mask, passes_xy, lift_xy, ltype='drag_lift', cfg=LCFG):
    a, c, lifts = lift_case(mask, passes_xy, lift_xy, ltype)
    return lift_strips(mask, 0.0, 0.0, CELL, a, c, lifts, cfg)


def test_crossed_tbar_does_not_cut():
    mask = ribbon(width=30)
    passes = [vpass(CX + dx, step=20.0) for dx in (-8, -4, 0, 4, 8)]
    strip = strip_for(mask, passes, [[CX - 40, 330], [CX + 40, 330]], 't-bar')
    assert not strip.any()


def test_uncrossed_drag_lift_cuts_lengthwise():
    mask = wide()
    passes = [vpass(CX - 30), vpass(CX - 20), vpass(CX + 20), vpass(CX + 30)]
    strip = strip_for(mask, passes, [[CX, 60], [CX, 660]])
    assert strip.any() and (strip <= mask).all()
    assert pieces(mask & ~strip) == 2
    assert strip[:, int(CX / CELL) - 1:int(CX / CELL) + 1][mask[:, int(CX / CELL)]].all()


def test_diagonal_lift_strip_separates_under_8_connectivity():
    mask = np.ones((100, 100), bool)  # 300 m square, the lift runs corner to corner
    passes = [[[60, y] for y in range(200, 290, 10)], [[240, y] for y in range(10, 100, 10)]]
    strip = strip_for(mask, passes, [[-30, -30], [330, 330]])
    assert pieces(mask & ~strip) == 2
    assert (strip <= mask).all()


def test_chair_lift_never_cuts(tmp_path):
    mask = wide()
    passes = [vpass(CX - 30), vpass(CX + 30)]
    a, c, lifts = lift_case(mask, passes, [[CX, 60], [CX, 660]], 'chair_lift')
    feats = [{'type': 'Feature', 'properties': {'name': 'x', 'liftType': 'chair_lift', 'id': 1},
              'geometry': {'type': 'LineString', 'coordinates': lifts[0]['lonlat'].tolist()}}]
    f = tmp_path / 'lifts.geojson'
    f.write_text(json.dumps({'type': 'FeatureCollection', 'features': feats}))
    read = read_lifts(f)
    assert read == []
    assert not lift_strips(mask, 0.0, 0.0, CELL, a, c, read, LCFG).any()


def test_read_lifts_keeps_only_surface_lifts(tmp_path):
    def ft(t, i):
        return {'type': 'Feature', 'properties': {'name': t, 'liftType': t, 'id': i},
                'geometry': {'type': 'LineString', 'coordinates': [[10, 47], [10.001, 47.001]]}}
    types = ['t-bar', 'platter', 'drag_lift', 'j-bar', 'rope_tow', 'magic_carpet',
             'chair_lift', 'gondola', 'cable_car', 'funicular', 'railway', 'mixed_lift']
    f = tmp_path / 'l.geojson'
    f.write_text(json.dumps({'type': 'FeatureCollection', 'features': [ft(t, i) for i, t in enumerate(types)]}))
    got = read_lifts(f)
    assert [g['type'] for g in got] == types[:6]
    assert got[0]['lonlat'].shape == (2, 2)


def test_far_apart_points_are_not_a_crossing():
    mask = wide()
    passes = [[[CX - 40, y], [CX + 40, y]] for y in (200, 260, 320, 380, 440)]  # 80 m jumps
    assert strip_for(mask, passes, [[CX, 60], [CX, 660]]).any()
    near = [[[CX - 25, y], [CX + 25, y]] for y in (200, 260, 320, 380, 440)]    # 50 m jumps cross
    assert not strip_for(mask, near, [[CX, 60], [CX, 660]]).any()


def test_points_on_the_line_are_skipped():
    mask = wide()
    lift = [[CX, 60], [CX, 660]]
    # one pass goes left, brushes the line at 2 m, and comes back left: no crossing at all
    brush = [[CX - 10, 200], [CX + 2, 215], [CX - 10, 230]]
    cross = [[CX - 10, 300], [CX + 2, 315], [CX + 2, 330], [CX + 10, 345]]  # crosses once
    assert strip_for(mask, [brush, cross], lift).any()           # 1 crossing < 2
    assert not strip_for(mask, [cross, hop(400, CX - 10, CX + 10)], lift).any()  # 2 crossings


def test_lift_crossed_in_one_part_only():
    mask = np.zeros((NY, NX), bool)
    mask |= wide(y0=60, y1=300)
    mask |= wide(y0=360, y1=660)
    lift = [[CX, 60], [CX, 660]]
    passes = [hop(150 + 10 * k, CX - 20, CX + 20) for k in range(5)]  # crossings only in the upper part
    passes += [vpass(CX - 30, 380), vpass(CX + 30, 380)]
    strip = strip_for(mask, passes, lift)
    rows = np.arange(NY)[:, None] * CELL
    assert not strip[(rows < 330)[:, 0]].any()
    assert strip[(rows > 330)[:, 0]].any()
    assert pieces(mask & ~strip) == 3


def test_lift_strips_no_lifts_no_strip():
    mask = wide()
    a, c, _ = lift_case(mask, [vpass(CX)], [[CX, 60], [CX, 660]])
    assert not lift_strips(mask, 0.0, 0.0, CELL, a, c, [], LCFG).any()


def test_lift_strips_are_fast_on_millions_of_points():
    n = 1000
    mask = np.ones((n, n), bool)
    rng = np.random.default_rng(2)
    npass, per = 4000, 750
    x = np.repeat(rng.random(npass) * n * CELL, per) + rng.normal(0, 3, npass * per)
    y = np.tile(np.linspace(0, n * CELL, per), npass)
    a = SimpleNamespace(lon0=LON0, lat0=LAT0, xy=np.stack([x, y], axis=1), pass_id=np.repeat(np.arange(npass), per))
    c = SimpleNamespace(reliable=np.ones(len(x), bool))
    lifts = []
    for k in range(30):
        x1 = 100 + k * 90
        lon, lat = to_lonlat(a, [x1, x1 + 200], [100, n * CELL - 100])
        lifts.append({'type': 't-bar', 'lonlat': np.stack([lon, lat], axis=1)})
    t = time.time()
    lift_strips(mask, 0.0, 0.0, CELL, a, c, lifts, LCFG)
    assert time.time() - t < 30


def test_one_pass_crossing_three_times_counts_once():
    mask = wide()
    lift = [[CX, 60], [CX, 660]]
    zig = [[CX - 10, 200], [CX + 10, 210], [CX - 10, 220], [CX + 10, 230]]  # three crossings, one pass
    assert strip_for(mask, [zig], lift).any()                                # 1 pass < 2: still cut
    assert not strip_for(mask, [zig, hop(400, CX - 10, CX + 10)], lift).any()  # a second pass crosses


def test_lift_strips_reports_parts():
    mask = wide()
    lift = [[CX, 60], [CX, 660]]
    a, c, lifts = lift_case(mask, [hop(200, CX - 10, CX + 10), hop(300, CX - 10, CX + 10)], lift)
    st = {}
    assert not lift_strips(mask, 0.0, 0.0, CELL, a, c, lifts, LCFG, st).any()
    assert st == {'parts': 1, 'parts_crossed': 1}


DCFG = {'divide': True, 'cell_m': CELL, 'thin_passes': 3, 'fringe_ratio': 0.25, 'fringe_m': 25, 'fringe_share': 0.7,
        'run_label_m': 40, 'lift_cross_passes': 2, 'min_segment_m': MIN_SEG}


def divide_case(mask, runs, passes_xy=(), lift_xy=None, cfg=DCFG, npass=10.0):
    """(Divided, lifts): lifts only when lift_xy is given."""
    a, c, lifts = lift_case(mask, list(passes_xy) or [vpass(CX)], lift_xy or [[CX, 60], [CX, 660]])
    s = SimpleNamespace(passes=np.where(mask, npass, 0.0).astype(np.float32), x0=0.0, y0=0.0, cell=CELL)
    lifts = lifts if lift_xy else []
    return divide(a, c, s, SimpleNamespace(mask=mask), runs, lifts, cfg), lifts


def test_divide_two_runs_end_to_end():
    mask = ribbon()
    runs = [run('A', line(CX, 360, 660)), run('B', line(CX, 60, 360))]
    d, _ = divide_case(mask, runs)
    assert isinstance(d, Divided)
    assert d.strip.any() and (d.strip <= mask).all() and not (d.strip & d.mask).any()
    assert (d.mask | d.strip | d.removed).tolist() == mask.tolist()
    assert not d.removed.any()
    assert pieces(d.mask) == 2
    assert d.stats == {'run_cuts': 1, 'lift_cuts': 0, 'lift_parts_crossed': 0, 'trimmed_cells': 0}


def test_divide_lift_cut_and_run_cut_counted():
    mask = wide()
    runs = [run('A', [[CX - 40, 60], [CX - 40, 660]]), run('B', [[CX + 40, 60], [CX + 40, 660]])]
    lift = [[CX, 60], [CX, 660]]
    d, _ = divide_case(mask, runs, passes_xy=[vpass(CX - 30), vpass(CX + 30)], lift_xy=lift)
    assert pieces(d.mask) == 2
    assert d.stats['lift_cuts'] >= 1 and d.stats['lift_parts_crossed'] == 0


def test_divide_counts_crossed_lift_parts():
    mask = wide()
    lift = [[CX, 60], [CX, 660]]
    d, _ = divide_case(mask, [], passes_xy=[hop(200, CX - 10, CX + 10), hop(300, CX - 10, CX + 10)], lift_xy=lift)
    assert not d.strip.any() and d.stats['lift_parts_crossed'] == 1 and d.stats['lift_cuts'] == 0


def test_divide_trims_fringe_and_counts_cells():
    mask = wide(width=90.0)
    s_pass = np.ones(mask.shape, np.float32)    # a thin fringe (7 cells, 21 m wide) beside the band
    s_pass[:, 52:76] = 20.0                     # a well-skied band
    a, c, _ = lift_case(mask, [vpass(CX)], [[CX, 60], [CX, 660]])
    s = SimpleNamespace(passes=np.where(mask, s_pass, 0).astype(np.float32), x0=0.0, y0=0.0, cell=CELL)
    d = divide(a, c, s, SimpleNamespace(mask=mask), [], [], DCFG)
    assert d.removed.any() and d.stats['trimmed_cells'] == int(d.removed.sum())
    assert not (d.mask & d.removed).any()


def test_divide_off_changes_nothing():
    mask = ribbon()
    runs = [run('A', line(CX, 360, 660)), run('B', line(CX, 60, 360))]
    d, _ = divide_case(mask, runs, cfg=dict(DCFG, divide=False))
    assert (d.mask == mask).all() and not d.strip.any() and not d.removed.any()
    assert d.stats == {'run_cuts': 0, 'lift_cuts': 0, 'lift_parts_crossed': 0, 'trimmed_cells': 0}


def test_fill_strips_leaves_no_gap():
    mask = ribbon()
    runs = [run('A', line(CX, 360, 660)), run('B', line(CX, 60, 360))]
    d, _ = divide_case(mask, runs)
    labels = np.full(mask.shape, -1, np.int32)
    lab, n = ndimage.label(d.mask, N8)
    labels[d.mask] = lab[d.mask] - 1
    out = fill_strips(labels, d.strip)
    assert (out[mask] >= 0).all()
    assert (out[d.mask] == labels[d.mask]).all()           # real cells keep their label
    assert set(np.unique(out[d.strip])) <= {0, 1}
    assert (out[~mask] == -1).all()


def test_fill_strips_without_labels_stays_empty():
    strip = np.zeros((5, 5), bool)
    strip[2] = True
    assert (fill_strips(np.full((5, 5), -1, np.int32), strip) == -1).all()


# ---- lift splits on their own switch (cfg['lift_splits'], divide off) ----
BUNCHES = (-24, -18, -12, 12, 18, 24)


def two_lines(ltype='t-bar', crossers=0, climb=False, xs=BUNCHES, lift=((0.0, -30.0), (0.0, 630.0))):
    """The segments of two bunches of runs, 24 m apart, with a lift between them, cut as the build cuts them
    (correction, grid, shape, divide, arms). crossers: passes that go from one side to the other half way down,
    or, with climb, up it."""
    from tools.surface.area import Points, split_areas
    from tools.surface.check import chain
    from tools.tilemath import load_config
    a0 = SimpleNamespace(lon0=LON0, lat0=LAT0)
    paths = []
    for x in xs:
        ys = np.arange(600.0, -1, -5)
        paths.append(np.stack([np.full(len(ys), float(x)), ys], axis=1))
    for i in range(crossers):
        ys = np.arange(600.0, -1, -5)
        side = np.interp(ys, [260 + 20 * i, 340 + 20 * i], [18.0, -18.0])
        p = np.stack([side, ys], axis=1)
        paths.append(p[::-1] if climb else p)
    xy = np.concatenate(paths)
    d = np.concatenate([np.full(len(p), i) for i, p in enumerate(paths)])
    lon, lat = to_lonlat(a0, xy[:, 0], xy[:, 1])
    points = Points(d, lon, lat, 1500 + 0.2 * xy[:, 1], np.full(len(d), np.nan))
    llon, llat = to_lonlat(a0, *np.asarray(lift, float).T)
    lifts = [{'type': ltype, 'lonlat': np.stack([llon, llat], axis=1)}]
    cfg = load_config()['surface']
    assert cfg['lift_splits'] and not cfg['divide']
    areas = split_areas(points, cfg)
    assert len(areas) == 1
    _, s, segs, _ = chain(areas[0], cfg, lifts=read_like(lifts))
    return s, segs


def read_like(lifts):
    return [l for l in lifts if l['type'] in SURFACE_LIFTS]


def sides(s, segs):
    """Per segment: which sides of the lift (x = 0) its cells lie on."""
    a0 = SimpleNamespace(lon0=LON0, lat0=LAT0)
    out = []
    for sg in segs:
        x = s.x0 + (np.asarray(sg.cells) % s.shape[1] + 0.5) * s.cell
        out.append((bool((x < -6).any()), bool((x > 6).any())))
    return out


def test_uncrossed_tbar_gives_two_segments():
    got = sides(*two_lines())
    assert sorted(got) == [(False, True), (True, False)]


def test_crossed_tbar_leaves_one_segment():
    got = sides(*two_lines(crossers=2))
    assert (True, True) in got


def test_passes_going_up_are_no_crossing():
    got = sides(*two_lines(crossers=3, climb=True))
    assert (True, True) not in got


def test_chair_lift_never_splits():
    got = sides(*two_lines('chair_lift'))
    assert got == [(True, True)]


def test_lift_splits_alone_neither_trims_nor_cuts_by_run():
    mask = wide()
    a, c, lifts = lift_case(mask, [vpass(CX - 30), vpass(CX + 30)], [[CX, 60], [CX, 660]])
    c.z = np.zeros(len(a.xy))
    s = SimpleNamespace(passes=np.where(mask, 1.0, 0).astype(np.float32), x0=0.0, y0=0.0, cell=CELL)
    runs = [run('A', line(CX, 360, 660)), run('B', line(CX, 60, 360))]
    cfg = dict(DCFG, divide=False, lift_splits=True)
    d = divide(a, c, s, SimpleNamespace(mask=mask), runs, lifts, cfg)
    assert pieces(d.mask) == 2 and not d.removed.any()
    assert d.stats == {'run_cuts': 0, 'lift_cuts': 1, 'lift_parts_crossed': 0, 'trimmed_cells': 0}
    off = divide(a, c, s, SimpleNamespace(mask=mask), runs, lifts, dict(cfg, lift_splits=False))
    assert (off.mask == mask).all() and not off.strip.any()


@pytest.mark.parametrize('x', [17.0, 24.0])  # just inside and just outside the outermost pass
def test_a_lift_along_the_edge_splits_nothing(x):
    _, segs = two_lines(xs=(-18, -12, -6, 0, 6, 12, 18), lift=((x, -30.0), (x, 630.0)))
    assert len(segs) == 1


def test_a_lift_that_ends_in_the_middle_splits_nothing():
    _, segs = two_lines(lift=((0.0, 300.0), (0.0, 630.0)))
    assert len(segs) == 1


def one_pass_case(passes_xy):
    """divide() with lift_splits alone on a 120 m wide slope with a drag lift down its middle."""
    mask = wide()
    a, c, lifts = lift_case(mask, passes_xy, [[CX, 60], [CX, 660]])
    c.z = np.zeros(len(a.xy))
    s = SimpleNamespace(x0=0.0, y0=0.0, cell=CELL)
    return divide(a, c, s, SimpleNamespace(mask=mask), [], lifts, dict(DCFG, divide=False, lift_splits=True))


def test_the_only_pass_of_an_area_crosses_for_two():
    crossing = vpass(CX - 30, y1=360.0) + hop(360.0, CX - 30, CX + 30) + vpass(CX + 30, y0=370.0)
    assert not one_pass_case([crossing]).strip.any()
    assert one_pass_case([vpass(CX - 30), vpass(CX + 30)]).strip.any()
    short = [[CX + 30, y] for y in (100.0, 110.0)]  # a second pass: now one crossing is too few
    assert one_pass_case([crossing, short]).strip.any()


def test_a_side_nobody_skis_along_is_no_slope():
    assert not one_pass_case([vpass(CX - 30), vpass(CX + 30, y1=190.0)]).strip.any()
