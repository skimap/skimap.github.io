"""Make a fitted surface streamlined: clean mask, soft edge, smoothed fields, thin flags,
and terrain-model (DEM) fill where phone heights are missing."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Callable

import numpy as np
from scipy import ndimage

from tools.surface.area import to_lonlat

MIN_WEIGHT = 0.05
THIN_SIGMA = 2.0
LEVEL_SAMPLE = 20000  # phone-fitted cells read from the terrain model to level it


@dataclass
class Shaped:
    mask: np.ndarray
    edge: np.ndarray
    steep: np.ndarray
    z: np.ndarray
    tilt: np.ndarray
    thin: np.ndarray
    dem_fill: np.ndarray
    x0: float = 0.0  # grid placement, copied from the Surface: SW corner of cell (0, 0)
    y0: float = 0.0
    cell: float = 3.0
    flat: np.ndarray | None = None  # 0..1, how much a cell takes the flat areas' colour (export.flat_share)


def _disk(r: int) -> np.ndarray:
    y, x = np.ogrid[-r:r + 1, -r:r + 1]
    return x * x + y * y <= r * r


def _clean_mask(covered: np.ndarray, cfg: dict) -> np.ndarray:
    m = ndimage.binary_closing(covered, _disk(int(cfg['close_r'])), border_value=0)
    m = ndimage.binary_opening(m, _disk(int(cfg['open_r'])))
    # fill only small holes: land enclosed between runs that split and rejoin stays out
    lab, n = ndimage.label(~m)
    if n:
        size = np.bincount(lab.ravel())
        edge = np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))
        fill = size <= cfg['max_hole_cells']
        fill[0] = False
        fill[edge] = False
        m = m | fill[lab]
    lab, n = ndimage.label(m)
    if n:
        size = np.bincount(lab.ravel())
        keep = size >= cfg['min_piece_cells']
        keep[0] = False
        m = keep[lab]
    return m


def _nsmooth(v: np.ndarray, w: np.ndarray, sigma: float):
    """Normalised convolution: smoothed value and the smoothed weight. Temporaries are freed
    early: on the largest areas this runs on grids of 70 million cells."""
    ok = (w > 0) & np.isfinite(v)
    ww = np.where(ok, w, np.float32(0))
    vv = np.where(ok, v, np.float32(0))
    del ok
    vv *= ww
    num = ndimage.gaussian_filter(vv, sigma)
    del vv
    den = ndimage.gaussian_filter(ww, sigma)
    del ww
    empty = ~(den > 0)
    with np.errstate(invalid='ignore', divide='ignore'):
        num /= den
    num[empty] = np.nan
    return num, den


def _level_offset(s, dem, a, have, z) -> float:
    """Median of (phone height - terrain-model height) over phone-fitted cells, read at no more than
    LEVEL_SAMPLE cells; NaN when no fitted cell has a terrain-model height."""
    jj, ii = np.nonzero(have & np.isfinite(z))
    if len(jj) == 0:
        return np.nan
    if len(jj) > LEVEL_SAMPLE:
        pick = np.random.default_rng(0).choice(len(jj), LEVEL_SAMPLE, replace=False)
        jj, ii = jj[pick], ii[pick]
    lon, lat = to_lonlat(a, s.x0 + (ii + 0.5) * s.cell, s.y0 + (jj + 0.5) * s.cell)
    d = z[jj, ii].astype(np.float64) - np.asarray(dem(lon, lat), dtype=np.float64)
    d = d[np.isfinite(d)]
    return float(np.median(d)) if len(d) else np.nan


def streamline(s, cfg: dict, dem: Callable | None, a) -> Shaped:
    mask = _clean_mask(s.covered, cfg)
    edge = ndimage.gaussian_filter(mask.astype(np.float32), cfg['edge_sigma'])
    sig = cfg['smooth_sigma']
    w = (s.fitted & mask).astype(np.float32)
    steep, wt = _nsmooth(s.along, w, sig)
    tilt, _ = _nsmooth(s.cross, w, sig)
    z, _ = _nsmooth(s.z, w, sig)
    have = mask & (wt >= MIN_WEIGHT)
    for arr in (steep, tilt, z):
        arr[~have] = np.nan

    p, _ = _nsmooth(s.passes.astype(np.float32), mask.astype(np.float32), THIN_SIGMA)
    thin = mask & ~(p >= cfg['thin_passes'])

    need = mask & ~have
    dem_fill = np.zeros_like(mask)
    thin |= need
    if dem is not None and need.any():
        pad = int(np.ceil(3 * sig))
        rr, cc = np.nonzero(need.any(axis=1))[0], np.nonzero(need.any(axis=0))[0]
        r0, r1 = max(rr[0] - pad, 0), min(rr[-1] + pad + 1, s.shape[0])
        c0, c1 = max(cc[0] - pad, 0), min(cc[-1] + pad + 1, s.shape[1])
        win = (slice(r0, r1), slice(c0, c1))
        region = ndimage.binary_dilation(need[win], _disk(pad))
        jj, ii = np.nonzero(region)
        lon, lat = to_lonlat(a, s.x0 + (ii + c0 + 0.5) * s.cell, s.y0 + (jj + r0 + 0.5) * s.cell)
        h = np.full(region.shape, np.nan, np.float32)
        h[jj, ii] = np.asarray(dem(lon, lat), dtype=np.float32)
        offset = _level_offset(s, dem, a, have, z)
        h += np.float32(offset) if np.isfinite(offset) else np.float32(0)
        hs, hw = _nsmooth(h, np.isfinite(h).astype(np.float32), sig)
        hs[hw < MIN_WEIGHT] = np.nan
        gy, gx = np.gradient(hs, s.cell)
        along = np.maximum(-(gx * s.hx[win] + gy * s.hy[win]), 0.0)  # only phone heights say "uphill"
        cross = gx * -s.hy[win] + gy * s.hx[win]
        ok = need[win] & np.isfinite(along) & np.isfinite(cross)
        sub = (steep[win], tilt[win], z[win])
        sub[0][ok], sub[1][ok] = along[ok], cross[ok]
        # terrain-model heights join the contours only once levelled to the phone heights
        sub[2][ok] = hs[ok] if np.isfinite(offset) else np.nan
        dem_fill = np.zeros_like(mask)
        dem_fill[win] = ok
    return Shaped(mask, edge, steep, z, tilt, thin, dem_fill, s.x0, s.y0, s.cell)
