import time

import numpy as np
from scipy import ndimage

from tools.surface.divide import between_runs, _piece_lengths, keep_long_cuts, pick_group, run_labels, trim_fringe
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


def divide(mask, runs):
    labels, _ = run_labels(mask, 0.0, 0.0, CELL, runs, 40.0)
    strip = between_runs(mask, labels)
    return labels, strip, keep_long_cuts(mask, strip, CELL, MIN_SEG)


def test_two_runs_end_to_end_cut_once():
    mask = ribbon()
    runs = [run('A', line(CX, 360, 660)), run('B', line(CX, 60, 360))]
    labels, strip, cuts = divide(mask, runs)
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
    labels, strip, cuts = divide(mask, runs)
    rest = mask & ~cuts
    lab, n = ndimage.label(rest, N8)
    assert n == 2
    cols = [np.nonzero(lab == k)[1].mean() for k in (1, 2)]
    assert min(cols) < NX / 2 < max(cols)


def test_overlapping_runs_one_label():
    mask = ribbon()
    runs = [run('A', line(CX, 60, 360), size=(0.0, 0, 1)), run('B', line(CX, 60, 360), size=(1.0, 0, 1))]
    labels, strip, cuts = divide(mask, runs)
    assert not strip.any() and not cuts.any()
    assert len(set(labels[labels >= 0].tolist())) == 1


def test_offset_overlap_one_stable_label():
    mask = ribbon(width=30.0)
    runs = [run('A', line(CX, 60, 660), size=(0.0, 0, 1)), run('B', line(CX + 10, 60, 660), size=(1.0, 0, 1))]
    labels, strip, cuts = divide(mask, runs)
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
    labels, strip, cuts = divide(mask, runs)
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
    assert time.time() - t0 < 20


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
    assert dt < 10 and removed.any()
