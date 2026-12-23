import itertools

import numpy as np

from tools.surface.cuts import best_cuts

CFG = {'bin_m': 20, 'min_segment_m': 120, 'cut_delta': 0.06, 'cut_penalty': 0.02}


def cuts(steep, tilt=None, weight=None, length_m=None, **cfg):
    steep = np.asarray(steep, float)
    n = len(steep)
    return best_cuts(steep, np.zeros(n) if tilt is None else np.asarray(tilt, float),
                     np.ones(n) if weight is None else np.asarray(weight, float),
                     dict(CFG, **cfg), n * 20.0 if length_m is None else length_m)


def test_a_clear_step_is_cut_where_it_is():
    assert cuts([.15] * 10 + [.30] * 20) == [10]


def test_a_step_in_tilt_alone_cuts():
    assert cuts([.2] * 30, tilt=[0] * 10 + [.12] * 20) == [10]


def test_a_4_point_step_is_no_cut():
    assert cuts([.15] * 15 + [.19] * 15) == []


def test_no_piece_under_the_minimum():
    rng = np.random.default_rng(1)
    for _ in range(50):
        steep = rng.uniform(0, .6, 40)
        length = 39 * 20 + rng.uniform(0, 20)
        got = [0, *cuts(steep, length_m=length, cut_penalty=0.001)]
        lengths = [20 * (b - a) for a, b in zip(got[:-1], got[1:])] + [length - 20 * got[-1]]
        assert min(lengths) >= 120


def test_the_last_piece_is_measured_with_the_real_length():
    step = [.15] * 10 + [.30] * 6
    assert cuts(step, length_m=320.0) == [10]
    assert cuts(step, length_m=305.0) != [10]


def test_a_short_profile_and_an_empty_one_have_no_cut():
    assert cuts([.1, .5, .5], length_m=55.0) == []
    assert cuts([np.nan] * 30) == []


def _greedy(steep, delta=0.06, persist=2, min_bins=6):
    """The greedy rule of segments.py, for one channel."""
    out, start = [], 0
    for b in range(len(steep) - persist + 1):
        if b - start >= min_bins and all(abs(steep[b + k] - np.mean(steep[start:b])) > delta for k in range(persist)):
            out.append(b)
            start = b
    return out


def test_one_odd_bin_near_the_top_does_not_move_a_later_cut():
    clean = [.15] * 10 + [.20] * 6 + [.25] * 8
    odd = list(clean)
    odd[1] = 0.0
    assert _greedy(clean) == [16] and _greedy(odd) == [10]  # the greedy rule moves its cut 120 m up
    assert cuts(clean) == [10] and cuts(odd) == [10]


def test_bins_without_a_number_weigh_nothing():
    steep = [.15] * 10 + [np.nan] * 3 + [.30] * 17
    got = cuts(steep)
    assert len(got) == 1 and 10 <= got[0] <= 13
    wild = [.15] * 10 + [.9] * 3 + [.30] * 17
    assert cuts(wild, weight=[1] * 10 + [0] * 3 + [1] * 17) == got
    assert cuts(wild, weight=[1] * 10 + [np.nan] * 3 + [1] * 17) == got


def _cost(channels, weight, bounds, penalty):
    total = penalty * (len(bounds) - 2)
    for a, b in zip(bounds[:-1], bounds[1:]):
        for v in channels:
            ok = np.isfinite(v[a:b])
            x, w = v[a:b][ok], weight[a:b][ok]
            if w.sum() > 0:
                total += float((w * (x - (w * x).sum() / w.sum()) ** 2).sum())
    return total


def test_the_programme_equals_brute_force():
    rng = np.random.default_rng(7)
    for _ in range(200):
        n, pen = 14, float(rng.choice([0.001, 0.01, 0.05]))
        steep, tilt = rng.uniform(0, .5, n), rng.uniform(-.2, .2, n)
        steep[rng.random(n) < .1] = np.nan
        tilt[rng.random(n) < .1] = np.nan
        weight = rng.integers(1, 11, n) / 10.0
        length = 20 * (n - 1) + float(rng.uniform(1, 20))
        lowest = np.inf
        for k in range(n):
            for chosen in itertools.combinations(range(1, n), k):
                b = [0, *chosen, n]
                if all(20 * (y - x) >= 40 for x, y in zip(b[:-2], b[1:-1])) and length - 20 * b[-2] >= 40:
                    lowest = min(lowest, _cost((steep, tilt), weight, b, pen))
        got = cuts(steep, tilt, weight, length, min_segment_m=40, cut_delta=0.0, cut_penalty=pen)
        assert abs(_cost((steep, tilt), weight, [0, *got, n], pen) - lowest) < 1e-9
