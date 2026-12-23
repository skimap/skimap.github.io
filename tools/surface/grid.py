"""Fit a 3 m grid surface (height, gradient, direction skied, steepness, tilt) for one area."""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from scipy.spatial import cKDTree

from tools.surface.colors import RISE_BELOW

CHUNK = 20000
SLOPE_M = 15.0  # a point's own climb is read this far either side of it along its pass


def _track_slope(pidx, along, z, rel) -> np.ndarray:
    """Height gained per metre travelled around each point, from its own pass alone (0 where unknown)."""
    idx = np.flatnonzero(rel)
    out = np.zeros(len(z))
    if not len(idx):
        return out
    key = pidx[idx] * 1e7 + along[idx]  # one rising number over all passes, far apart between them
    order = np.argsort(key, kind='stable')
    idx, key = idx[order], key[order]
    lo = idx[np.searchsorted(key, key - SLOPE_M, side='left')]
    hi = idx[np.searchsorted(key, key + SLOPE_M, side='right') - 1]
    ds = along[hi] - along[lo]
    out[idx] = np.where(ds > 1.0, (z[hi] - z[lo]) / np.maximum(ds, 1.0), 0.0)
    return out


@dataclass
class Surface:
    x0: float
    y0: float
    cell: float
    shape: tuple
    z: np.ndarray
    gx: np.ndarray
    gy: np.ndarray
    hx: np.ndarray
    hy: np.ndarray
    along: np.ndarray
    cross: np.ndarray
    passes: np.ndarray
    covered: np.ndarray
    fitted: np.ndarray
    split: tuple | None = None  # where passes go different ways: (flat cells, gx, gy, rising), cells ascending


def fit_surface(a, c, cfg: dict) -> Surface:
    cell = float(cfg['cell_m'])
    rad = cfg['fit_radius_m']
    pad = max(rad, cfg['cover_m'], cfg['pass_radius_m'])
    xy = np.asarray(a.xy, dtype=float)
    x0 = np.floor((xy[:, 0].min() - pad) / cell) * cell
    y0 = np.floor((xy[:, 1].min() - pad) / cell) * cell
    nx = int(np.ceil((xy[:, 0].max() + pad - x0) / cell))
    ny = int(np.ceil((xy[:, 1].max() + pad - y0) / cell))
    shape = (ny, nx)

    def nan():
        return np.full(shape, np.nan, np.float32)  # 3 m cells: 70 million of them on the biggest area

    z, gx, gy, hx, hy, along, cross = (nan() for _ in range(7))
    passes = np.zeros(shape, np.int32)
    covered = np.zeros(shape, bool)
    fitted = np.zeros(shape, bool)
    rising = np.zeros(shape, bool)  # the passes themselves climb here

    zc = np.asarray(c.z, dtype=float)
    rel = np.asarray(c.reliable, bool) & np.isfinite(zc)
    zref = float(np.median(zc[rel])) if rel.any() else 0.0
    zr = np.where(rel, zc - zref, 0.0)
    _, pidx = np.unique(a.pass_id, return_inverse=True)
    npass = int(pidx.max()) + 1
    heading = np.asarray(a.heading, dtype=float)
    tree = cKDTree(xy)
    slope = _track_slope(pidx, np.asarray(a.along, float), zr, rel)
    r = max(rad, cfg['pass_radius_m'])

    # candidate cells: any point within the fit radius
    flat = ny * nx
    cx_all = x0 + (np.arange(nx) + 0.5) * cell
    cy_all = y0 + (np.arange(ny) + 0.5) * cell
    split = []  # (cells, gx, gy, rising) of the planes under passes that go different ways
    for s in range(0, flat, CHUNK * 10):
        e = min(s + CHUNK * 10, flat)
        idx = np.arange(s, e)
        pts = np.stack([cx_all[idx % nx], cy_all[idx // nx]], axis=1)
        d, _ = tree.query(pts, distance_upper_bound=rad, workers=-1)
        covered.ravel()[idx] = d <= cfg['cover_m']
        cand = idx[np.isfinite(d)]
        for cs in range(0, len(cand), CHUNK):
            _chunk(cand[cs:cs + CHUNK], cx_all, cy_all, nx, tree, xy, rel, zr, pidx, npass,
                   heading, cfg, r, zref, z, gx, gy, hx, hy, passes, fitted, slope, rising, split)

    # steepness and tilt, down the direction skied; cells that fail to fit stay NaN
    with np.errstate(invalid='ignore'):
        along[:] = -(gx * hx + gy * hy)
        cross[:] = gx * -hy + gy * hx
        # a climb counts only where the passes climb too: a plane through a few passes can tilt anywhere
        uphill = fitted & ((along < cfg['uphill_max']) | ((along < RISE_BELOW) & ~rising))
    fitted &= ~uphill & covered
    covered &= ~uphill
    for arr in (z, gx, gy, along, cross):
        arr[~fitted] = np.nan
    if split:  # chunks come in cell order
        split = tuple(np.concatenate(v) for v in zip(*split))
    return Surface(float(x0), float(y0), cell, shape, z, gx, gy, hx, hy, along, cross,
                   passes, covered, fitted, split or None)


def _chunk(cells, cx_all, cy_all, nx, tree, xy, rel, zr, pidx, npass, heading, cfg, r, zref,
           z, gx, gy, hx, hy, passes, fitted, slope, rising, split):
    n = len(cells)
    centres = np.stack([cx_all[cells % nx], cy_all[cells // nx]], axis=1)
    sub = cKDTree(centres)
    m = sub.sparse_distance_matrix(tree, r, output_type='ndarray')
    row, col, dist = m['i'].astype(np.int64), m['j'].astype(np.int64), m['v']
    sigma = cfg['fit_sigma_m']
    inrad = dist <= cfg['fit_radius_m']
    w = np.exp(-dist ** 2 / (2 * sigma ** 2)) * inrad

    # heading: Gaussian-weighted mean over all points
    wsum = np.bincount(row, weights=w, minlength=n)
    rx = np.bincount(row, weights=w * heading[col, 0], minlength=n)
    ry = np.bincount(row, weights=w * heading[col, 1], minlength=n)
    res = np.hypot(rx, ry)
    with np.errstate(invalid='ignore', divide='ignore'):
        agree = res >= cfg['dir_agree'] * wsum
        ok_h = (res > 1e-12) & (wsum > 0)
        ux = np.where(ok_h, rx / res, np.nan)
        uy = np.where(ok_h, ry / res, np.nan)
    hx.ravel()[cells] = ux
    hy.ravel()[cells] = uy

    # distinct reliable passes within pass_radius
    near = rel[col] & (dist <= cfg['pass_radius_m'])
    key = np.unique(row[near] * npass + pidx[col[near]])
    passes.ravel()[cells] = np.bincount(key // npass, minlength=n)

    # weighted plane fit over reliable points
    use = rel[col] & inrad
    row_u, col_u, w_u = row[use], col[use], w[use]
    dx = xy[col_u, 0] - centres[row_u, 0]
    dy = xy[col_u, 1] - centres[row_u, 1]
    zz = zr[col_u]
    cnt = np.bincount(row_u, minlength=n)

    def bc(v):
        return np.bincount(row_u, weights=w_u * v, minlength=n)

    one = np.ones_like(dx)
    A = np.empty((n, 3, 3))
    for p, bp in enumerate((one, dx, dy)):
        for q, bq in enumerate((one, dx, dy)):
            if q >= p:
                A[:, p, q] = A[:, q, p] = bc(bp * bq)
    # points on a single line (or a single row) cannot give a plane: need spread both ways
    with np.errstate(invalid='ignore', divide='ignore'):
        mx, my = A[:, 0, 1] / A[:, 0, 0], A[:, 0, 2] / A[:, 0, 0]
        vxx = A[:, 1, 1] / A[:, 0, 0] - mx * mx
        vyy = A[:, 2, 2] / A[:, 0, 0] - my * my
        vxy = A[:, 1, 2] / A[:, 0, 0] - mx * my
        lam_min = 0.5 * (vxx + vyy) - np.hypot(0.5 * (vxx - vyy), vxy)
    A += 1e-6 * np.eye(3)
    b = np.stack([bc(zz), bc(dx * zz), bc(dy * zz)], axis=1)
    sol = np.linalg.solve(A, b[:, :, None])[:, :, 0]
    plane = (cnt >= cfg['fit_min_points']) & (lam_min >= cfg['fit_min_spread_m2'])
    good = plane & agree & ok_h
    with np.errstate(invalid='ignore', divide='ignore'):
        rising.ravel()[cells] = bc(slope[col_u]) / A[:, 0, 0] > -RISE_BELOW
    fitted.ravel()[cells] = good  # before the coverage and uphill checks
    k = np.flatnonzero(plane & ~good)
    if len(k):
        split.append((cells[k], sol[k, 1].astype(np.float32), sol[k, 2].astype(np.float32), rising.ravel()[cells[k]]))
    z.ravel()[cells] = np.where(good, sol[:, 0] + zref, np.nan)
    gx.ravel()[cells] = np.where(good, sol[:, 1], np.nan)
    gy.ravel()[cells] = np.where(good, sol[:, 2], np.nan)
