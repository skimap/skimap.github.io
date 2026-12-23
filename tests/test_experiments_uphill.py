"""Experiments E5 (Kalman smoother) and E7 (boosted trees), on synthetic data only."""
import sys
from pathlib import Path

import numpy as np
import pytest

SEG = Path(__file__).resolve().parents[1] / 'experiments' / 'segments'
sys.path[:0] = [str(SEG), str(SEG / 'e0')]
import e5_kalman as e5  # noqa: E402

M = 111195.0  # metres per degree of latitude


def run(dt, speed, profile, noise=1.5, seed=0, hnoise=0.0, t0=0.0):
    """A straight run north; profile: (length m, steepness) pieces. Returns points, distance, true height."""
    rng = np.random.default_rng(seed)
    lengths, slopes = zip(*profile)
    knots = np.r_[0, np.cumsum(lengths)]
    heights = 2000 - np.r_[0, np.cumsum(np.multiply(lengths, slopes))]
    d = np.arange(0, knots[-1], speed * dt)
    z = np.interp(d, knots, heights)
    north = d + rng.normal(0, hnoise, len(d))
    pts = [(47 + n / M, 14.0, h + e, t0 + i * dt) for i, (n, h, e) in
           enumerate(zip(north, z, rng.normal(0, noise, len(d))))]
    return pts, d, z


def steepest40(d, z):
    at = np.arange(0, d[-1] - 40, 1.0)
    return ((np.interp(at, d, z) - np.interp(at + 40, d, z)) / 40).max()


@pytest.mark.parametrize('dt,speed', [(1, 8), (1, 4), (4, 8)])
def test_steepest_40_m_keeps_its_value(dt, speed):
    profile = [(300, .12), (60, .45), (300, .12), (200, .25), (200, .08)]
    kept = []
    for seed in range(10):
        pts, d, z = run(dt, speed, profile, seed=seed)
        out = e5.smooth(pts)
        kept.append(steepest40(d, np.array([p[2] for p in out])) / steepest40(d, z))
    assert np.mean(kept) >= .95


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
