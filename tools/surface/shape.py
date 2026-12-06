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
    ww = np.where(ok, w, 0.0)
    vv = np.where(ok, v, 0.0)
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


def streamline(s, cfg: dict, dem: Callable | None, a) -> Shaped:
    mask = _clean_mask(s.covered, cfg)
    edge = ndimage.gaussian_filter(mask.astype(float), cfg['edge_sigma'])
    sig = cfg['smooth_sigma']
    w = (s.fitted & mask).astype(float)
    steep, wt = _nsmooth(s.along, w, sig)
    tilt, _ = _nsmooth(s.cross, w, sig)
    z, _ = _nsmooth(s.z, w, sig)
    have = mask & (wt >= MIN_WEIGHT)
    for arr in (steep, tilt, z):
        arr[~have] = np.nan

    p, _ = _nsmooth(s.passes.astype(float), mask.astype(float), THIN_SIGMA)
    thin = mask & ~(p >= cfg['thin_passes'])

    need = mask & ~have
    dem_fill = np.zeros_like(mask)
    thin |= need
    if dem is not None and need.any():
        pad = int(np.ceil(3 * sig))
        region = ndimage.binary_dilation(need, _disk(pad))
        jj, ii = np.nonzero(region)
        lon, lat = to_lonlat(a, s.x0 + (ii + 0.5) * s.cell, s.y0 + (jj + 0.5) * s.cell)
        h = np.full(s.shape, np.nan)
        h[jj, ii] = np.asarray(dem(lon, lat), dtype=float)
        hs, hw = _nsmooth(h, np.isfinite(h).astype(float), sig)
        hs[hw < MIN_WEIGHT] = np.nan
        gy, gx = np.gradient(hs, s.cell)
        along = -(gx * s.hx + gy * s.hy)
        cross = gx * -s.hy + gy * s.hx
        ok = need & np.isfinite(along) & np.isfinite(cross)
        steep[ok], tilt[ok], z[ok] = along[ok], cross[ok], hs[ok]
        dem_fill = ok
    return Shaped(mask, edge, steep, z, tilt, thin, dem_fill, s.x0, s.y0, s.cell)
