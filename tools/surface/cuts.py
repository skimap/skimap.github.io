"""Best cuts of a bin profile: the split into pieces with the least spread of steepness and tilt around each
piece's mean, at a price per cut. An exact search over all splits."""
from __future__ import annotations

import numpy as np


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
