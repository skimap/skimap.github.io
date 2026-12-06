"""Line every pass up with the others: per-pass offset plus a clipped linear drift."""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from scipy.spatial import cKDTree

from tools.surface.area import to_lonlat

MIN_NEIGHBOURS = 3
MIN_REF_POINTS = 5
IRLS_ROUNDS = 3
RESCUE_DRIFT_FACTOR = 4  # the terrain is an absolute reference, so a pass may drift further against it


@dataclass
class Correction:
    z: np.ndarray
    reliable: np.ndarray
    offset: dict
    residual_m: float
    rescued: tuple = ()


def _pairs(xy: np.ndarray, pass_id: np.ndarray, r: float, fin: np.ndarray):
    """Symmetric (point, neighbour) index arrays, other passes only, finite heights only."""
    idx = np.flatnonzero(fin)
    p = idx[cKDTree(xy[idx]).query_pairs(r, output_type='ndarray')]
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


def _fit(along, r, blo, bhi):
    """IRLS fit of r = a + b*along with b in [blo, bhi]; returns (a, b)."""
    w = np.ones(len(r))
    a, b = float(np.median(r)), 0.0
    for _ in range(IRLS_ROUNDS):
        sw = w.sum()
        mx = (w * along).sum() / sw
        my = (w * r).sum() / sw
        sxx = (w * (along - mx) ** 2).sum()
        b = (w * (along - mx) * (r - my)).sum() / sxx if sxx > 1e-9 else 0.0
        b = float(np.clip(b, blo, bhi))
        a = my - b * mx
        w = 1.0 / np.maximum(np.abs(r - (a + b * along)), 1.0)
    return a, b


def correct_heights(a, cfg: dict, dem=None) -> Correction:
    n = len(a.z)
    raw = np.asarray(a.z, dtype=float)
    fin = np.isfinite(raw)
    pid = a.pass_id
    bounds = np.flatnonzero(np.diff(pid)) + 1
    spans = list(zip(np.r_[0, bounds], np.r_[bounds, n])) if n else []
    pt, nb = _pairs(a.xy, pid, cfg['corr_radius_m'], fin)
    bmax, damp = cfg['drift_max_m_per_m'], cfg['corr_damping']
    A = np.zeros(len(spans))  # accumulated per-pass offset
    B = np.zeros(len(spans))  # accumulated per-pass drift, kept within +-bmax in total

    def corr_of(k, s, e):
        return A[k] + B[k] * a.along[s:e]

    for _ in range(cfg['corr_iters']):
        corr = np.zeros(n)
        for k, (s, e) in enumerate(spans):
            corr[s:e] = corr_of(k, s, e)
        z = raw - corr
        ref = _neighbour_median(z, pt, nb, n, MIN_NEIGHBOURS)
        resid = z - ref
        for k, (s, e) in enumerate(spans):
            ok = np.isfinite(resid[s:e])
            if not ok.any():
                continue
            al, r = a.along[s:e], resid[s:e]
            if np.ptp(al[ok]) < cfg['drift_min_span_m'] or ok.sum() < 2:
                A[k] += damp * np.median(r[ok])
            else:
                a0, b0 = _fit(al[ok], r[ok], -bmax - B[k], bmax - B[k])
                A[k] += damp * a0
                B[k] += damp * b0
        # the median of the per-pass median corrections stays at zero
        med = [np.median(corr_of(k, s, e)[fin[s:e]]) if fin[s:e].any() else np.nan
               for k, (s, e) in enumerate(spans)]
        A -= np.nanmedian(med) if np.isfinite(med).any() else 0.0

    corr = np.zeros(n)
    for k, (s, e) in enumerate(spans):
        corr[s:e] = corr_of(k, s, e)
    z = raw - corr
    ref = _neighbour_median(z, pt, nb, n, MIN_NEIGHBOURS)
    resid = np.abs(z - ref)
    reliable = np.ones(n, bool)
    offset = {}
    for s, e in spans:
        f = fin[s:e]
        offset[int(pid[s])] = float(np.median((raw[s:e] - z[s:e])[f])) if f.any() else 0.0
        rr = resid[s:e]
        rr = rr[np.isfinite(rr)]
        if len(rr) >= MIN_REF_POINTS and np.median(rr) > cfg['unreliable_m']:
            reliable[s:e] = False
    use = reliable & np.isfinite(resid)
    residual = float(np.median(resid[use])) if use.any() else float('nan')
    rescued = ()
    if cfg.get('dem_rescue') and dem is not None and not reliable.all():
        rescued = _rescue(a, cfg, dem, raw, z, reliable, offset, spans)
    return Correction(z, reliable, offset, residual, rescued)


def _rescue(a, cfg, dem, raw, z, reliable, offset, spans) -> tuple:
    """Re-test each unreliable pass against the terrain model: fit offset + drift to the terrain with
    the same robust line, and keep the pass when it then sits within unreliable_m of the terrain and
    of the reliable passes. Changes z, reliable and offset in place; returns the rescued pass ids."""
    um, bmax = cfg['unreliable_m'], cfg['drift_max_m_per_m'] * RESCUE_DRIFT_FACTOR
    ok_ref = reliable & np.isfinite(z)
    if not ok_ref.any():
        return ()
    ref_idx = np.flatnonzero(ok_ref)
    tree = cKDTree(a.xy[ref_idx])
    done = []
    for s, e in spans:
        if reliable[s]:
            continue
        f = np.isfinite(raw[s:e])
        lon, lat = to_lonlat(a, a.xy[s:e, 0], a.xy[s:e, 1])
        terrain = np.asarray(dem(lon, lat), dtype=float)
        f &= np.isfinite(terrain)
        if f.sum() < MIN_REF_POINTS:
            continue
        al = a.along[s:e]
        r = raw[s:e] - terrain
        if np.ptp(al[f]) < cfg['drift_min_span_m']:
            a0, b0 = float(np.median(r[f])), 0.0
        else:
            a0, b0 = _fit(al[f], r[f], -bmax, bmax)
        zs = raw[s:e] - (a0 + b0 * al)
        if np.median(np.abs(zs - terrain)[f]) > um:
            continue
        near = tree.query_ball_point(a.xy[s:e], cfg['corr_radius_m'])
        ref = np.array([np.median(z[ref_idx[i]]) if len(i) >= MIN_NEIGHBOURS else np.nan for i in near])
        g = f & np.isfinite(ref)
        if g.sum() < MIN_REF_POINTS or np.median(np.abs(zs - ref)[g]) > um:
            continue
        z[s:e] = np.where(np.isfinite(raw[s:e]), zs, z[s:e])
        reliable[s:e] = True
        offset[int(a.pass_id[s])] = float(np.median((raw[s:e] - zs)[f]))
        done.append(int(a.pass_id[s]))
    return tuple(done)
