"""Line every pass up with the others: per-pass offset plus a clipped linear drift."""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from scipy.spatial import cKDTree

MIN_NEIGHBOURS = 3
MIN_REF_POINTS = 5
IRLS_ROUNDS = 3


@dataclass
class Correction:
    z: np.ndarray
    reliable: np.ndarray
    offset: dict
    residual_m: float


def _pairs(xy: np.ndarray, pass_id: np.ndarray, r: float):
    """Symmetric (point, neighbour) index arrays, neighbours from other passes only."""
    p = cKDTree(xy).query_pairs(r, output_type='ndarray')
    p = p[pass_id[p[:, 0]] != pass_id[p[:, 1]]]
    return np.concatenate([p[:, 0], p[:, 1]]), np.concatenate([p[:, 1], p[:, 0]])


def _neighbour_median(values, pt, nb, n, min_count):
    """Median of values[nb] grouped by pt; NaN where fewer than min_count neighbours."""
    out = np.full(n, np.nan)
    if len(pt) == 0:
        return out
    # one int64 sort on (point, value-rank) instead of lexsort: same grouping, ~2x faster
    vorder = np.argsort(values, kind='stable')
    rank = np.empty(n, np.int64)
    rank[vorder] = np.arange(n)
    key = np.sort(pt.astype(np.int64) * n + rank[nb])
    pt_s = key // n
    v_s = values[vorder][key - pt_s * n]
    counts = np.bincount(pt_s, minlength=n)
    starts = np.cumsum(counts) - counts
    ok = counts >= min_count
    lo = starts[ok] + (counts[ok] - 1) // 2
    hi = starts[ok] + counts[ok] // 2
    out[ok] = 0.5 * (v_s[lo] + v_s[hi])
    return out


def _fit(along, r, bmax):
    """IRLS fit of r = a + b*along with b clipped; returns the fitted line at `along`."""
    w = np.ones(len(r))
    a, b = float(np.median(r)), 0.0
    for _ in range(IRLS_ROUNDS):
        sw = w.sum()
        mx = (w * along).sum() / sw
        my = (w * r).sum() / sw
        sxx = (w * (along - mx) ** 2).sum()
        b = (w * (along - mx) * (r - my)).sum() / sxx if sxx > 1e-9 else 0.0
        b = float(np.clip(b, -bmax, bmax))
        a = my - b * mx
        w = 1.0 / np.maximum(np.abs(r - (a + b * along)), 1.0)
    return a + b * along


def correct_heights(a, cfg: dict) -> Correction:
    n = len(a.z)
    raw = np.asarray(a.z, dtype=float)
    pid = a.pass_id
    bounds = np.flatnonzero(np.diff(pid)) + 1
    spans = list(zip(np.r_[0, bounds], np.r_[bounds, n])) if n else []
    pt, nb = _pairs(a.xy, pid, cfg['corr_radius_m'])
    corr = np.zeros(n)
    bmax, damp = cfg['drift_max_m_per_m'], cfg['corr_damping']

    for _ in range(cfg['corr_iters']):
        z = raw - corr
        ref = _neighbour_median(z, pt, nb, n, MIN_NEIGHBOURS)
        resid = z - ref
        step = np.zeros(n)
        for s, e in spans:
            ok = np.isfinite(resid[s:e])
            if not ok.any():
                continue
            al, r = a.along[s:e], resid[s:e]
            if np.ptp(al) < cfg['drift_min_span_m'] or ok.sum() < 2:
                step[s:e] = np.median(r[ok])
            else:
                step[s:e] = _fit(al[ok], r[ok], bmax) if ok.all() else np.interp(
                    al, al[ok], _fit(al[ok], r[ok], bmax))
        corr += damp * step
        corr -= np.median(corr)

    z = raw - corr
    ref = _neighbour_median(z, pt, nb, n, MIN_NEIGHBOURS)
    resid = np.abs(z - ref)
    reliable = np.ones(n, bool)
    offset = {}
    for s, e in spans:
        offset[int(pid[s])] = float(np.median(raw[s:e] - z[s:e]))
        rr = resid[s:e]
        rr = rr[np.isfinite(rr)]
        if len(rr) >= MIN_REF_POINTS and np.median(rr) > cfg['unreliable_m']:
            reliable[s:e] = False
    use = reliable & np.isfinite(resid)
    residual = float(np.median(resid[use])) if use.any() else float('nan')
    return Correction(z, reliable, offset, residual)
