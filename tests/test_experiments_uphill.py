"""Experiments E5 (Kalman smoother) and E7 (boosted trees), on synthetic data only."""
import sys
from pathlib import Path

import numpy as np
import pytest

SEG = Path(__file__).resolve().parents[1] / 'experiments' / 'segments'
sys.path[:0] = [str(SEG), str(SEG / 'e0')]
import e5_kalman as e5  # noqa: E402

M = 111195.0  # metres per degree of latitude


run = e5.synthetic_run


# dt, speed, most height error that may be left (4 s points at 8 m/s are 32 m apart: little to average)
@pytest.mark.parametrize('dt,speed,most', [(1, 8, .6), (1, 4, .6), (4, 8, .9)])
def test_steepest_40_m_keeps_its_value(dt, speed, most):
    kept, left = e5.synthetic(dt, speed)
    assert .95 <= kept.mean() <= 1.05
    assert left.mean() < most


def test_smoothing_lowers_height_noise_and_leaves_input_alone():
    pts, _, z = run(1, 8, [(800, .2)])
    before = list(pts)
    out = e5.smooth(pts)
    assert pts == before
    assert np.std([p[2] for p in out] - z) < .75 * np.std([p[2] for p in pts] - z)
    assert [p[3] for p in out] == [p[3] for p in pts]


def test_never_across_a_gap_or_a_stop():
    a, _, _ = run(1, 8, [(400, .2)], noise=0)
    b, _, _ = run(1, 8, [(400, .2)], noise=0, t0=a[-1][3] + 90)
    b = [(p[0], p[1], p[2] - 500, p[3]) for p in b]
    both = e5.smooth(a + b)
    assert max(abs(p[2] - q[2]) for p, q in zip(both, a + b)) < .5
    stop = [(a[-1][0], a[-1][1], a[-1][2] - 100, a[-1][3] + i) for i in range(1, 41)]
    out = e5.smooth(a + stop)
    assert out[len(a) + 15:-5] == stop[15:-5]  # a stop keeps the raw points
    assert abs(out[len(a) - 15][2] - a[-15][2]) < .5


def test_score_day_counts_the_kept_km_by_label():
    pts, _, _ = run(1, 10, [(300, .2)], noise=0)
    labels = ['ski'] * 10 + ['lift'] * 20
    kept = np.arange(30) < 15
    got = e5.score_day(pts, labels, kept)
    assert got['ski'] == pytest.approx((.09, .09), abs=1e-3)  # first point has no step
    assert got['lift'] == pytest.approx((.05, .20), abs=1e-3)
    assert got['rise'] == (0, 0)


def test_window_features_of_a_steady_straight_run():
    import e7_trees as e7
    pts, _, _ = run(1, 8, [(300, .2)], noise=0)
    f = e7.features(pts)[20]
    assert f == pytest.approx([8, 0, 1, -.2, 0], abs=.01)  # speed, spread, straightness, gradient, turn


def test_labels_come_from_the_lift_lines():
    import e7_trees as e7
    up, _, _ = run(1, 5, [(400, -.3)], noise=0)
    down, _, _ = run(1, 8, [(400, .2)], noise=0)
    line = np.array([(14.0, 47 - 50 / M), (14.0, 47 + 450 / M)])
    assert (e7.lift_labels(up, [line])[5:-5] == 1).all()
    aside = [(p[0], p[1] + .001, p[2], p[3]) for p in down]  # about 76 m off the lift
    assert (e7.lift_labels(aside, [line])[5:-5] == 0).all()
    beside = [(p[0], p[1] + .0003, p[2], p[3]) for p in down]  # 23 m: neither
    assert (e7.lift_labels(beside, [line]) == -1).all()
    short, _, _ = run(1, 5, [(150, -.3)], noise=0)  # under 200 m along the lift
    assert (e7.lift_labels(short, [line]) == -1).all()


def test_the_boosted_trees_learn_a_rule_of_two_features():
    import e7_trees as e7
    x = np.random.default_rng(0).uniform(-1, 1, (4000, 5))
    y = ((x[:, 0] > 0) & (x[:, 3] < .5)).astype(float)
    model = e7.train(x[:3000], y[:3000])
    assert ((e7.predict(model, x[3000:]) > .5) == y[3000:]).mean() > .97
