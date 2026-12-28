"""Edges that follow the line people ski (tools/surface/bands.py)."""
from types import SimpleNamespace

import numpy as np
import pytest
from scipy import ndimage

from tests.test_surface_junctions import at, run, track
from tools.surface import bands
from tools.surface.bands import band_of, deal, move_outside, smooth_borders
from tools.surface.junctions import HALF, Arm, headings
from tools.surface.segments import cut_segments
from tools.surface.shape import _disk

CELL = 3.0
CFG = {'min_piece_cells': 120, 'edge_sigma': 1.6, 'open_r': 2}


def line(x=0.0, top=900.0, end=0.0):
    p = np.stack([np.full(int((top - end) / 5) + 1, x), np.arange(top, end - 1, -5.0)], axis=1)
    return p, headings(p, HALF)


def cells(mask):
    r, c = np.nonzero(mask)
    return np.stack([(c + .5) * CELL, (r + .5) * CELL], axis=1)


def area(mask, *arms):
    """(Arms, Surface, Shaped) of a mask; arms: (line x or None for a hub, bool grid of its cells)."""
    owner = np.full(mask.shape, -1, np.int32)
    got = []
    for k, (x, mine) in enumerate(arms):
        owner[mine] = k
        if x is None:
            got.append(Arm(cells(mine).mean(0)[None], 'hub', np.flatnonzero(mine)))
            continue
        p, h = line(x, mask.shape[0] * CELL)
        got.append(Arm(p, cells=np.flatnonzero(mine), band=band_of(p, h, cells(mine), CELL)))

    def grid(v):
        return np.where(mask, v, np.nan)
    s = SimpleNamespace(x0=0.0, y0=0.0, cell=CELL, along=grid(.2), cross=grid(0), hx=grid(0), hy=grid(-1.),
                        passes=np.where(mask, 5, 0))
    sh = SimpleNamespace(mask=mask.copy(), edge=mask.astype(np.float32), steep=grid(.2), tilt=grid(0), z=grid(2000.),
                         thin=np.zeros(mask.shape, bool), dem_fill=np.zeros(mask.shape, bool))
    return SimpleNamespace(arms=got, owner=owner), s, sh


def slope(ny=300, nx=60, lo=20, hi=40):
    m = np.zeros((ny, nx), bool)
    m[:, lo:hi] = True
    return m


@pytest.mark.parametrize('x', [90.0, 91.5, 92.3])
def test_a_band_is_as_wide_as_the_ground_of_its_arm(x):
    band = band_of(*line(x), cells(slope()), CELL)
    assert np.allclose(band.left[10:-10], 120 - x, atol=.3) and np.allclose(band.right[10:-10], x - 60, atol=.3)


def test_a_band_does_not_follow_a_short_bay_but_does_follow_a_slope_that_widens():
    m = slope()
    m[150:165, 40:50] = True  # 45 m along the line, 30 m out
    band = band_of(*line(90.0), cells(m), CELL)
    assert band.left.max() < 31
    m[:150, 40:50] = True
    band = band_of(*line(90.0), cells(m), CELL)
    assert band.left[20] == pytest.approx(30, abs=1) and band.left[160] == pytest.approx(60, abs=1)


def test_the_ground_between_two_slopes_goes_to_the_one_it_lies_deepest_in():
    m = slope(nx=80, lo=0, hi=80)
    xy = cells(m)
    owner = (xy[:, 0] > 120).astype(int)
    owner[(xy[:, 0] > 90) & (np.abs(xy[:, 1] - 450) < 20)] = 1  # a strip of the right one
    got, found = deal([line(60.0), line(180.0)], owner, xy, CELL)
    assert np.array_equal(got, xy[:, 0] > 120) and all(found)


def test_a_flat_area_keeps_its_ground():
    m = slope(nx=80, lo=0, hi=80)
    xy = cells(m)
    owner = (np.hypot(xy[:, 0] - 120, xy[:, 1] - 450) < 40).astype(int)
    got, found = deal([line(120.0), None], owner, xy, CELL)
    assert np.array_equal(got, owner) and found[1] is None


def test_single_skiers_beside_a_slope_leave_its_edge_straight():
    left = [track((x, 900), (x, 0)) for x in range(-20, 21, 5)]
    right = [track((x, 900), (x, 0)) for x in range(70, 131, 10)]
    bays = [track((70, 900), (70, y + 60), (x, y + 20), (x, y - 20), (70, y - 60), (70, 0))
            for y, x in ((650, 40), (400, 45), (250, 38))]
    _, s, segs, labels, _ = run(left + right + bays)
    border = []
    for y in range(150, 751, 5):
        row = labels[int((y - s.y0) // s.cell)]
        border.append(s.x0 + s.cell * np.flatnonzero(row == at(s, labels, 0, y)).max())
    assert np.ptp(border) <= 12


def test_a_zigzag_border_becomes_straight_and_nothing_outside_is_taken():
    labels = np.full((120, 80), -1)
    labels[5:115, 5:75] = 0
    labels[5:115, 40:75] = 1
    for r in range(5, 115, 12):
        labels[r:r + 6, 40:44] = 0
    ground = labels >= 0
    smooth_borders(labels, CELL)
    assert np.array_equal(labels >= 0, ground)
    edge = (labels == 0).sum(axis=1)[20:100]
    assert np.ptp(edge) <= 1


def test_a_narrow_section_keeps_its_ground():
    labels = np.full((120, 80), 0)
    labels[:, 40:43] = 1
    labels[:, 43:] = 2
    want = labels.copy()
    smooth_borders(labels, CELL)
    assert np.array_equal(labels == 1, want == 1)


def test_a_notch_is_filled_and_a_bump_goes():
    m = slope()
    m[100:106, 38:40] = False
    m[200:206, 40:42] = True
    got, s, sh = area(m, (90.0, m))
    move_outside(got, s, sh, None, CFG)
    assert np.array_equal(sh.mask[10:-10], slope()[10:-10])
    assert np.array_equal(got.owner >= 0, sh.mask) and np.array_equal(got.arms[0].cells, np.flatnonzero(sh.mask))
    assert len(got.arms[0].at) == sh.mask.sum()
    new, gone = sh.mask & ~m, m & ~sh.mask
    for g in (sh.steep, sh.tilt, sh.z, s.along, s.cross, s.hx, s.hy):
        assert np.isfinite(g[new]).all()
    assert (s.passes[new] == 5).all() and np.isnan(sh.steep[gone]).all()
    assert ((sh.edge > .5) == sh.mask)[10:-10].all()


def test_the_edge_moves_no_further_than_a_few_cells():
    m = slope()
    m[100:130, 30:40] = False  # a wide bay: nobody skis there
    got, s, sh = area(m, (90.0, m))
    move_outside(got, s, sh, None, CFG)
    assert not sh.mask[105:125, 36:].any()
    m = slope()
    m[100:130, 40:55] = True  # a wide place: people ski there
    got, s, sh = area(m, (90.0, m))
    move_outside(got, s, sh, None, CFG)
    assert sh.mask[108:122, 40:50].all()


def test_a_cut_along_a_lift_stays_open_and_is_painted_over():
    whole = slope()
    strip = np.zeros_like(whole)
    strip[:, 30] = True
    m = whole & ~strip
    left, right = m.copy(), m.copy()
    left[:, 31:] = right[:, :30] = False
    got, s, sh = area(m, (75.0, left), (106.0, right))
    move_outside(got, s, sh, strip, CFG)
    assert not sh.mask[strip].any() and sh.mask[10:-10, 29].all() and sh.mask[10:-10, 31].all()
    assert (sh.edge[10:-10, 25:35] > .9).all()


def test_a_small_hole_in_the_ground_is_filled_and_a_large_one_stays():
    m = slope(lo=10, hi=50)
    m[100:110, 25:35] = False
    m[200:240, 21:39] = False
    got, s, sh = area(m, (90.0, m))
    move_outside(got, s, sh, None, CFG)
    assert sh.mask[95:115, 25:35].all() and np.isfinite(sh.steep[95:115, 25:35]).all()
    assert not sh.mask[210:230, 27:33].any()


def test_a_small_slope_and_a_small_flat_area_do_not_disappear():
    m = slope()
    lone, base = np.zeros_like(m), np.zeros_like(m)
    lone[50:92, 5:8] = True  # 9 m wide: rounding alone would eat it
    base[5:16, 45:56] = True
    m |= lone | base
    got, s, sh = area(m, (90.0, slope()), (19.5, lone), (None, base))
    move_outside(got, s, sh, None, CFG)
    assert all(len(arm.cells) for arm in got.arms)


def test_blocks_change_nothing(monkeypatch):
    rng = np.random.default_rng(1)
    m = slope()
    for r in rng.integers(5, 290, 40):
        m[r:r + 4, 38 + r % 5:42] = r % 2
    out = []
    for size in (1024, 37):
        monkeypatch.setattr(bands, 'BLOCK', size)
        got, s, sh = area(m, (90.0, m))
        move_outside(got, s, sh, None, CFG)
        out.append((sh.mask, sh.edge, sh.steep, got.owner))
    for a, b in zip(*out):
        assert np.array_equal(a, b, equal_nan=a.dtype.kind == 'f')


def test_an_arm_left_without_ground_is_no_segment(monkeypatch):
    from tests import test_surface_segments as t
    a, c, s, sh = t.ribbon([(0, .2)])
    mine = np.flatnonzero(sh.mask)
    ys = np.arange(660.0, 59.0, -5.0)
    arms = [Arm(np.stack([np.zeros(len(ys)), ys], 1), cells=mine, at=660.0 - (mine // s.shape[1] * CELL + s.y0)),
            Arm(np.array([[0.0, 700.0]]), 'hub', cells=mine[:0], at=np.zeros(0)),
            Arm(np.stack([np.full(len(ys), 90.0), ys], 1), cells=mine[:0], at=np.zeros(0))]
    monkeypatch.setattr(t.segments, 'find_arms',
                        lambda *_: t.Arms(arms, t._owner(s, arms), [], [], t.Samples(a, c)))
    segs, _ = cut_segments(a, c, s, sh, t.CFG)
    assert [sg.kind for sg in segs] == ['run']


def test_a_stub_of_ground_beside_a_slope_leaves_no_thin_tail():
    m = slope(nx=80)
    for i in range(40):  # 30 m wide, leaning off the slope
        m[100 + i // 2:110 + i // 2, 38 + i] = True
    got, s, sh = area(m, (90.0, m))
    move_outside(got, s, sh, None, CFG)
    assert np.array_equal(ndimage.binary_opening(sh.mask, _disk(2))[10:-10], sh.mask[10:-10])
    assert ndimage.label(sh.mask)[1] == 1
