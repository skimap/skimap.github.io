import numpy as np

from tests.test_surface_grid import CFG, OFFS, build, downhill_south, south_passes
from tools.surface.area import Area
from tools.surface.correct import Correction, correct_heights
from tools.surface import segments
from tools.surface.junctions import STEP, Arm, Arms, Samples
from tools.surface.grid import Surface, fit_surface
from tools.surface.segments import cut_segments
from tools.surface.shape import Shaped, streamline

CELL = 3.0


def make(mask_fn, steep=((0, 0.2),), tilt=0.0, north=False, thin=False, ny=240, nx=120,
         times=True, nan_z=False):
    """A Surface + Shaped straight from formulas. Skier faces south (or north when north=True)
    and the distance from the top is d (metres). steep is [(d_from, value), ...]."""
    ys = (np.arange(ny) + 0.5) * CELL
    xs = (np.arange(nx) + 0.5) * CELL - nx * CELL / 2
    X, Y = np.meshgrid(xs, ys)
    mask = mask_fn(X, Y)
    top = Y[mask].max() if not north else Y[mask].min()
    d = (top - Y) if not north else (Y - top)
    along = np.full(d.shape, steep[0][1])
    for d0, v in steep:
        along = np.where(d >= d0, v, along)
    hy = np.full(d.shape, 1.0 if north else -1.0)
    # height from the top: 2000 minus the integral of steepness
    z = 2000.0 - _integral(steep, d)
    cross = np.full(d.shape, tilt)
    full = lambda v: np.where(mask, v, np.nan)  # noqa: E731
    npass = np.where(mask, 8, 0).astype(np.int32)
    s = Surface(float(xs[0] - CELL / 2), 0.0, CELL, (ny, nx), full(z), full(0 * z), full(0 * z),
                full(0 * z), full(hy), full(along), full(cross), npass, mask.copy(), mask.copy())
    sh = Shaped(mask.copy(), mask.astype(float), full(along), np.full(d.shape, np.nan) if nan_z
                else full(z), full(cross), np.full(d.shape, thin) & mask, np.zeros_like(mask))
    # three passes down the middle of the mask, every 7 m, 8 m/s
    cx = np.median(X[mask])
    n = int((Y[mask].max() - Y[mask].min()) // 7)
    pts, pid, al = [], [], []
    for k, off in enumerate((-4.0, 0.0, 4.0)):
        yy = (Y[mask].max() - 7 * np.arange(n)) if not north else (Y[mask].min() + 7 * np.arange(n))
        pts.append(np.stack([np.full(n, cx + off), yy], axis=1))
        pid.append(np.full(n, k))
        al.append(7.0 * np.arange(n))
    xy = np.concatenate(pts)
    al = np.concatenate(al)
    h = np.zeros_like(xy)
    h[:, 1] = 1.0 if north else -1.0
    heights = 2000.0 - _integral(steep, (top - xy[:, 1]) if not north else (xy[:, 1] - top))
    a = Area('t', 12.0, 47.0, xy, heights,
             al / 8.0 if times else np.full(len(xy), np.nan), np.concatenate(pid).astype(np.int64),
             h, al)
    c = Correction(a.z.copy(), np.ones(len(xy), bool), {}, 0.0)
    return a, c, s, sh


def _integral(steep, d):
    out = np.zeros_like(d)
    edges = [p[0] for p in steep] + [np.inf]
    acc = 0.0
    for (d0, v), d1 in zip(steep, edges[1:]):
        out += np.where(d >= d0, v * (np.minimum(d, d1) - d0), 0.0)
    return out + acc


def ribbon_mask(width=30.0, y0=60.0, y1=660.0, bump=False):
    def f(X, Y):
        m = (np.abs(X) <= width / 2) & (Y >= y0) & (Y <= y1)
        if bump:  # a 15 m bulge on the east edge, mid-way
            m |= (X > width / 2) & (X <= width / 2 + 15) & (np.abs(Y - 360) <= 8)
        return m
    return f


def ribbon(steep, **kw):
    a, c, s, sh = make(ribbon_mask(), steep=steep, **kw)
    return a, c, s, sh


def y_mask(X, Y):
    # trunk from (0,60) to (0,460); two 400 m arms to (+-200, 806) -> shift: use y range 60..806
    def seg(p, q, w):
        p, q = np.array(p, float), np.array(q, float)
        d = q - p
        t = np.clip(((X - p[0]) * d[0] + (Y - p[1]) * d[1]) / (d @ d), 0, 1)
        return np.hypot(X - (p[0] + t * d[0]), Y - (p[1] + t * d[1])) <= w
    return seg((0, 60), (0, 460), 15) | seg((0, 460), (-200, 806), 15) | seg((0, 460), (200, 806), 15)


def y_shape():
    return make(y_mask, ny=290, nx=160)


def run(args):
    a, c, s, sh = args
    return cut_segments(a, c, s, sh, CFG)


def test_change_in_steepness_cuts_once():
    segs, labels = run(ribbon([(0, .15), (300, .30)]))
    assert len(segs) == 2 and abs(segs[0].length_m - 300) <= 40
    assert abs(segs[0].avg - .15) < .01 and abs(segs[1].avg - .30) < .01
    assert labels.shape == (240, 120) and labels.min() == -1
    assert set(np.unique(labels[labels >= 0])) == {0, 1}


def test_short_bump_does_not_cut():
    segs, _ = run(ribbon([(0, .15), (300, .30), (320, .15)]))
    assert len(segs) == 1


def test_short_tail_folds():
    segs, _ = run(ribbon([(0, .15), (540, .30)]))
    assert len(segs) == 1


def run_best(args):
    a, c, s, sh = args
    return cut_segments(a, c, s, sh, dict(CFG, best_cuts=True))


def test_the_greedy_rule_is_the_default():
    assert CFG['best_cuts'] is False  # test_short_tail_folds above is its answer for a 60 m tail


def test_best_cuts_fold_a_short_tail():
    segs, _ = run_best(ribbon([(0, .15), (560, .30)]))  # 40 m at twice the steepness: too little for 6 points
    assert len(segs) == 1


def test_best_cuts_give_a_steep_tail_the_ground_above_it():
    segs, _ = run_best(ribbon([(0, .15), (540, .30)]))  # 60 m: a 120 m piece still averages 6 points more
    assert len(segs) == 2 and min(s.length_m for s in segs) >= 120


def test_y_junction():
    a, c, s, sh = y_shape()  # nobody skis its arms: the skeleton alone sees them
    segs, _ = cut_segments(a, c, s, sh, dict(CFG, junctions=False))
    j = {e for s in segs for e in s.ends if '-j' in e}
    assert len(segs) == 3
    assert len(j) == 1
    node = j.pop()
    assert sum(node in s.ends for s in segs) == 3


def test_spurs_are_pruned():
    segs, _ = run(make(ribbon_mask(bump=True), steep=[(0, .2)]))
    assert len(segs) == 1 and not any('-j' in e for e in segs[0].ends)


def test_numbers_on_a_tilted_plane():
    segs, _ = run(ribbon([(0, .20)], tilt=.08))
    s = segs[0]
    assert len(segs) == 1
    assert abs(s.avg - .20) < .01 and abs(s.tilt - .08) < .01 and abs(s.width_m - 30) < 4
    assert abs(s.steepest - .20) < .01
    assert abs(((s.fall - s.heading) % 360) - 90) < 5
    assert abs(s.heading - 180) < 1 and abs(s.length_m - 600) < 40 and not s.rough
    assert s.passes == 3 and s.branch == 0 and s.id == 't-0'
    assert len(s.descents) == 3 and s.descents == sorted(s.descents) and all(isinstance(d, int) for d in s.descents)
    assert abs(s.centre[1] - 360) < 40 and abs(s.centre[0]) < 15


def test_level_tilt_is_none():
    segs, _ = run(ribbon([(0, .20)], tilt=.02))
    assert segs[0].tilt is None and segs[0].fall is None and not segs[0].rough


def test_negative_tilt_falls_left():
    segs, _ = run(ribbon([(0, .20)], tilt=-.08))
    assert segs[0].tilt < 0 and abs(((segs[0].heading - segs[0].fall) % 360) - 90) < 5


def test_thin_segment_is_rough_and_has_no_tilt():
    segs, _ = run(ribbon([(0, .20)], tilt=.08, thin=True))
    s = segs[0]
    assert s.rough and s.tilt is None and s.fall is None and abs(s.avg - .2) < .01


def test_segment_without_fitted_cells_is_kept_as_rough():
    a, c, s, sh = ribbon([(0, .20)], thin=True)
    c.z[:] = np.nan  # no phone height either
    s.along[:] = np.nan
    s.cross[:] = np.nan
    sh.steep[:] = np.nan
    sh.tilt[:] = np.nan
    segs, _ = cut_segments(a, c, s, sh, CFG)
    assert len(segs) == 1 and segs[0].rough and np.isnan(segs[0].avg)
    assert np.isnan(segs[0].steepest) and segs[0].tilt is None


def test_segment_without_fitted_cells_takes_its_numbers_from_the_dem_fill():
    a, c, s, sh = ribbon([(0, .20)])
    c.z[:] = np.nan
    s.along[:] = np.nan
    s.cross[:] = np.nan
    sh.steep[:, :] = np.where(sh.mask, np.linspace(.20, .30, sh.mask.shape[0])[:, None], np.nan)
    sh.dem_fill[:] = sh.mask
    segs, _ = cut_segments(a, c, s, sh, CFG)
    sg = segs[0]
    v = sh.steep[sh.mask]
    assert sg.rough and abs(sg.avg - v.mean()) < 0.01 and abs(sg.steepest - np.percentile(v, 92)) < 0.01
    assert sg.tilt is None


def test_time_without_timestamps_is_none():
    segs, _ = run(ribbon([(0, .20)], times=False))
    assert segs[0].time_s is None


def test_time_is_the_median_pass_duration():
    segs, _ = run(ribbon([(0, .20)]))
    assert abs(segs[0].time_s - 600 / 8.0) < 8


def test_ends_orient_top_first():
    segs, _ = run(ribbon([(0, .15), (300, .30)]))
    assert segs[0].ends[0].startswith('t-e0-0') and segs[1].ends[1] == 't-e0-1'
    assert segs[0].ends[1] == segs[1].ends[0] and '-c0-' in segs[0].ends[1]
    assert segs[0].centre[1] > segs[1].centre[1]  # skier faces south: top is the larger y


def test_ends_orient_by_heading_when_heights_are_missing():
    for north in (False, True):
        segs, _ = run(ribbon([(0, .15), (300, .30)], north=north, nan_z=True))
        assert (segs[0].centre[1] < segs[1].centre[1]) == north
        assert abs(segs[0].avg - .15) < .01


def test_ends_orient_by_height_for_north_facing_ribbon():
    segs, _ = run(ribbon([(0, .15), (300, .30)], north=True))
    assert segs[0].centre[1] < segs[1].centre[1] and abs(segs[0].heading) % 360 < 1


def test_drop_one_pass_moves_average_under_two_points():
    rng = np.random.default_rng(5)
    xs = np.linspace(-9, 9, 8)

    def avg(drop):
        passes = [p for k, p in enumerate(
            [(np.full(len(y), x), y) for x in xs for y in [np.arange(600.0, -1, -7.0)]]) if k != drop]
        a, c = build(passes, lambda x, y: 2000 + 0.2 * y)
        a.z = a.z + rng.normal(0, 0.4, len(a.z))
        a.t = a.along / 8.0
        c = correct_heights(a, CFG)
        s = fit_surface(a, c, CFG)
        sh = streamline(s, CFG, None, a)
        segs, _ = cut_segments(a, c, s, sh, CFG)
        return segs

    base = avg(None)
    assert len(base) >= 1
    for drop in (1, 6):
        other = avg(drop)
        assert len(other) == len(base)
        for p, q in zip(base, other):
            assert abs(p.avg - q.avg) < 0.02, (p.avg, q.avg)
    assert abs(base[0].avg - 0.2) < 0.03


def test_empty_mask_gives_no_segments():
    a, c, s, sh = ribbon([(0, .2)])
    sh.mask[:] = False
    segs, labels = cut_segments(a, c, s, sh, CFG)
    assert segs == [] and (labels == -1).all()


def slanted_mask(deg, length=600.0, width=30.0, off=0.0):
    th = np.radians(deg)
    u = np.array([np.sin(th), -np.cos(th)])  # runs from the top-left down to the right

    def f(X, Y):
        px, py = X - 100.0 + off, Y - 330.0
        along, perp = px * u[0] + py * u[1], -px * u[1] + py * u[0]
        return (np.abs(along) <= length / 2) & (np.abs(perp) <= width / 2)
    return f


def test_slanted_straight_ribbons_have_no_false_junctions():
    for deg in (10, 20, 30, 40, 50, 60):
        for width in (20, 30, 45, 60):
            for off in (0.0, 1.1):
                segs, _ = run(make(slanted_mask(deg, width=width, off=off), steep=[(0, .2)],
                                   ny=300, nx=300))
                assert len(segs) == 1, (deg, width, off)
                assert not any('-j' in e for e in segs[0].ends), (deg, width, off)


def test_a_60_m_rise_is_a_segment_of_its_own():
    a, c, s, sh = ribbon([(0, .15), (300, -.06), (360, .15)])  # shorter than min_segment_m
    segs, _ = run((a, c, s, sh))
    assert len(segs) == 3
    top, rise, bottom = sorted(segs, key=lambda g: -g.centre[1])
    assert rise.length_m == 60 and rise.up is not None and 1.2 < rise.up <= 3.7  # its ends sit on 20 m bins
    assert top.up is None and bottom.up is None


def test_the_neighbours_of_a_rise_may_be_shorter_than_the_minimum():
    segs, _ = run(ribbon([(0, .15), (60, -.06), (120, .15)]))
    assert len(segs) == 3 and sorted(g.length_m for g in segs)[0] < CFG['min_segment_m']


def test_a_40_m_rise_or_a_flat_is_not_cut_out():
    # 40 m is under three bins: the ordinary rule may cut there, under its own minimum
    segs, _ = run(ribbon([(0, .15), (300, -.06), (340, .15)]))
    assert all(g.up is None and g.length_m >= CFG['min_segment_m'] for g in segs)
    segs, _ = run(ribbon([(0, .04), (300, -.01), (360, .04)]))  # -1 % is flat, not a climb
    assert len(segs) == 1 and segs[0].up is None


def test_rise_without_timestamps():
    segs, _ = run(ribbon([(0, .15), (300, -.06), (360, .15)], times=False))
    assert len(segs) == 3 and all(g.time_s is None for g in segs)
    assert [g.up for g in segs if g.up is not None] and all(np.isfinite(g.up) for g in segs if g.up is not None)


def test_a_fitted_climb_the_passes_do_not_make_is_no_uphill_segment():
    a, c, s, sh = ribbon([(0, .15), (300, -.06), (360, .15)])
    c.z[:] = 2000.0 - 0.15 * (660.0 - a.xy[:, 1])  # every pass goes down all the way
    segs, _ = run((a, c, s, sh))
    # no climb anywhere: not cut there, not painted or profiled as one, and no card
    assert len(segs) == 1 and segs[0].up is None and abs(segs[0].avg - .15) < .01
    assert np.nanmin(sh.steep) > 0 and np.nanmin(s.along) > 0


def test_a_climb_too_short_to_cut_is_put_to_the_passes_too():
    for grade, climbs in ((.15, False), (-.06, True)):
        a, c, s, sh = ribbon([(0, .15), (300, -.06), (340, .15)])
        d = 660.0 - a.xy[:, 1]
        c.z[:] = 2000.0 - 0.15 * d + (0.15 - grade) * np.clip(d - 300, 0, 40)
        segs, _ = run((a, c, s, sh))
        assert all(g.up is None for g in segs)
        assert (np.nanmin(sh.steep) < -.02) == climbs and (np.nanmin(s.along) >= 0) != climbs


def test_cells_flattened_under_passes_that_rise_a_little_are_no_climb_at_all():
    a, c, s, sh = ribbon([(0, .15), (300, -.06), (360, .15)])
    c.z[:] = 2000.0 + 0.01 * (660.0 - a.xy[:, 1])  # every pass rises 1 % all the way
    run((a, c, s, sh))
    assert np.nanmin(sh.steep[(sh.steep < .1)]) == 0


def test_a_climb_only_the_cells_have_is_flattened_when_no_pass_can_say():
    a, c, s, sh = ribbon([(0, -.06)])
    c.z[:] = np.nan
    segs, _ = run((a, c, s, sh))
    assert len(segs) == 1 and segs[0].up is None
    assert np.nanmin(sh.steep) >= 0 and np.nanmin(s.along) >= 0


def test_an_arm_takes_no_hub_name_from_across_a_cut(monkeypatch):
    def two_sides(X, Y):
        return (np.abs(X) >= 4.5) & (np.abs(X) <= 30) & (Y >= 60) & (Y <= 660)

    a, c, s, sh = make(two_sides)
    cells = np.flatnonzero(sh.mask)
    x = cells % s.shape[1] * CELL + s.x0
    y = cells // s.shape[1] * CELL + s.y0
    hub = cells[(x > 0) & (y > 630)]
    left = cells[x < 0]
    ys = np.arange(660.0, 59.0, -STEP)
    arms = [Arm(np.stack([np.full(len(ys), -12.0), ys], axis=1), cells=left,
                at=660.0 - (left // s.shape[1] * CELL + s.y0)),
            Arm(np.array([[12.0, 645.0]]), 'hub', cells=hub)]
    monkeypatch.setattr(segments, 'find_arms', lambda *args: Arms(arms, _owner(s, arms), [], [], Samples(a, c)))
    segs, _ = cut_segments(a, c, s, sh, CFG)
    hubs = {e for sg in segs if sg.kind == 'hub' for e in sg.ends}
    assert hubs and not hubs & {e for sg in segs if sg.kind == 'run' for e in sg.ends}


def _owner(s, arms):
    owner = np.full(s.shape, -1, np.int32)
    for k, g in enumerate(arms):
        owner.ravel()[g.cells] = k
    return owner


def test_no_cut_leaves_less_than_a_bin_of_line():
    # a climb of bins 10..15 and a flat end after it: under a bin of line, then a whole one
    steep = np.r_[np.full(10, .2), np.full(5, -.06), 0.0]
    tilt, weight = np.zeros(16), np.ones(16)
    for length, cuts in ((300.0, [10]), (319.0, [10]), (320.0, [10, 15])):
        assert segments._cuts(steep, tilt, weight, CFG, length) == cuts, length


def test_a_segment_of_no_length_is_a_cell_long():
    a, c, s, sh = ribbon([(0, .15)])
    rr, cc = np.nonzero(sh.mask)
    sg = segments._make(s, sh, 'k', 0, 0, rr[:5], cc[:5], 0.0, ('a', 'b'), ((0, 0), (0, -1)), CFG, 180.0)
    assert sg.length_m == s.cell and sg.width_m == 5 * s.cell
