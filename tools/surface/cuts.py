"""Best cuts of a bin profile: the split into pieces with the least spread of steepness and tilt around each
piece's mean, at a price per cut. An exact search over all splits. The cuts can also be voted on over random
halves of the passes."""
from __future__ import annotations

import warnings
from typing import NamedTuple

import numpy as np

FULL_WEIGHT_PASSES = 10  # a bin with this many passes, or more, weighs 1 in the cuts


class Profiles(NamedTuple):
    """What each pass measures over the bins of one branch, both (passes, bins), NaN where it says nothing."""
    steep: np.ndarray
    tilt: np.ndarray
    length_m: float


def vote_cuts(profiles: Profiles, cfg, seed, kept=()) -> list[tuple[int, float]] | None:
    """[(bin, share of rounds)] of the cuts that vote_new of the rounds place within one bin. Each round runs
    best_cuts on the mean profile of a random half of the passes. None when the stretch has under
    vote_min_passes passes (counted over the whole stretch, not bin by bin): the caller's plain cuts stand,
    unsure. A cut within one bin of a kept one (the bins an earlier build cut at) needs only vote_keep, and
    goes before a new one."""
    steep, tilt, length_m = profiles
    used = (np.isfinite(steep) | np.isfinite(tilt)).any(axis=1)
    steep, tilt = steep[used], tilt[used]
    n, nb = steep.shape
    if n < cfg['vote_min_passes']:
        return None
    weight = np.minimum((np.isfinite(steep) | np.isfinite(tilt)).sum(axis=0), FULL_WEIGHT_PASSES) / FULL_WEIGHT_PASSES
    rng = np.random.default_rng(seed)
    rounds = int(cfg['vote_rounds'])
    near, exact = np.zeros(nb + 2, int), np.zeros(nb + 2, int)
    for _ in range(rounds):
        half = rng.choice(n, (n + 1) // 2, replace=False)
        with warnings.catch_warnings():  # a bin no pass of the half measures
            warnings.simplefilter('ignore', RuntimeWarning)
            mean = [np.nanmean(v[half], axis=0) for v in (steep, tilt)]
        cuts = np.array(best_cuts(*mean, weight, cfg, length_m), int)
        exact[cuts] += 1
        near[np.unique(np.concatenate([cuts - 1, cuts, cuts + 1]))] += 1
    share = near[:nb] / rounds
    bin_m, min_len = cfg['bin_m'], cfg['min_segment_m']
    chosen = []
    old = np.array([any(abs(b - k) <= 1 for k in kept) for b in range(nb)], bool)
    wanted = np.flatnonzero(share >= np.where(old, cfg['vote_keep'], cfg['vote_new']))
    for b in sorted(wanted, key=lambda b: (not old[b], -share[b], -exact[b], b)):
        if b * bin_m >= min_len and length_m - b * bin_m >= min_len \
                and all(abs(b - c) * bin_m >= min_len for c, _ in chosen):
            chosen.append((int(b), float(share[b])))
    return sorted(chosen)


def _sums(values, weight):
    """Prefix sums of w, wv and wv^2; a bin without a number weighs nothing."""
    ok = np.isfinite(values) & np.isfinite(weight)
    w, v = np.where(ok, weight, 0.0), np.where(ok, values, 0.0)
    return [np.r_[0.0, np.cumsum(x)] for x in (w, w * v, w * v * v)]


def _spread(channels, i, j):
    """Weighted squared distance to the mean of bins i..j-1, summed over the channels. i may be an array."""
    out = 0.0
    for sums in channels:
        w, wv, wvv = (p[j] - p[i] for p in sums)
        out = out + wvv - np.divide(wv * wv, w, out=np.zeros(np.shape(w)), where=w > 0)
    return out


def _mean(sums, i, j):
    w = sums[0][j] - sums[0][i]
    return (sums[1][j] - sums[1][i]) / w if w > 0 else np.nan


def best_cuts(steep, tilt, weight, cfg, length_m) -> list[int]:
    """Bin indices where a new piece starts. Every piece is at least min_segment_m long (the last one ends at
    length_m), and neighbours differ by cut_delta or more in steepness or in tilt."""
    nb, bin_m, min_len = len(steep), cfg['bin_m'], cfg['min_segment_m']
    penalty, delta = cfg['cut_penalty'], cfg['cut_delta']
    weight = np.asarray(weight, float)
    channels = [_sums(np.asarray(v, float), weight) for v in (steep, tilt)]
    cost = np.full(nb + 1, np.inf)  # of the best split of the bins before each index
    cost[0] = -penalty  # the first piece is no cut
    back = np.zeros(nb + 1, int)
    for end in range(1, nb + 1):
        start = np.arange(end)
        length = (length_m if end == nb else end * bin_m) - start * bin_m
        start = start[(length >= min_len) & np.isfinite(cost[:end])]
        if len(start):
            total = cost[start] + penalty + _spread(channels, start, end)
            best = int(np.argmin(total))
            cost[end], back[end] = total[best], start[best]
    if not np.isfinite(cost[nb]):
        return []
    bounds = [nb]
    while bounds[0]:
        bounds.insert(0, int(back[bounds[0]]))
    # join neighbours that differ too little, the cheapest first
    while True:
        alike = [(_spread(channels, i, k) - _spread(channels, i, j) - _spread(channels, j, k), j)
                 for i, j, k in zip(bounds, bounds[1:], bounds[2:])
                 if not any(abs(_mean(c, i, j) - _mean(c, j, k)) >= delta for c in channels)]
        if not alike:
            return bounds[1:-1]
        bounds.remove(min(alike)[1])
