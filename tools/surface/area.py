"""Split phone descent points into areas and project them to local metres."""
from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from scipy import ndimage

M_LON = 111320.0
M_LAT = 110540.0


@dataclass
class Points:
    d: np.ndarray
    lon: np.ndarray
    lat: np.ndarray
    ele: np.ndarray
    t: np.ndarray


@dataclass
class Area:
    key: str
    lon0: float
    lat0: float
    xy: np.ndarray
    z: np.ndarray
    t: np.ndarray
    pass_id: np.ndarray
    heading: np.ndarray
    along: np.ndarray


def load_points(path: Path) -> Points:
    rows = np.genfromtxt(path, delimiter=',', skip_header=1, dtype=np.float64,
                         missing_values='', filling_values=np.nan, ndmin=2)
    if rows.size == 0:
        rows = rows.reshape(0, 5)
    return Points(rows[:, 0].astype(np.int64), rows[:, 1].copy(), rows[:, 2].copy(),
                  rows[:, 3].copy(), rows[:, 4].copy())


def to_lonlat(a: Area, x, y):
    lat = a.lat0 + np.asarray(y, dtype=float) / M_LAT
    lon = a.lon0 + np.asarray(x, dtype=float) / (M_LON * np.cos(np.radians(a.lat0)))
    return lon, lat


def to_xy(a: Area, lon, lat) -> np.ndarray:
    x = (np.asarray(lon, dtype=float) - a.lon0) * M_LON * np.cos(np.radians(a.lat0))
    y = (np.asarray(lat, dtype=float) - a.lat0) * M_LAT
    return np.stack([x, y], axis=-1)


def _cells(p: Points, size: float):
    x = p.lon * M_LON * np.cos(np.radians(p.lat))
    y = p.lat * M_LAT
    return np.floor(x / size).astype(np.int64), np.floor(y / size).astype(np.int64)


def split_areas(p: Points, cfg: dict) -> list[Area]:
    if len(p.d) == 0:
        return []
    cx, cy = _cells(p, cfg['area_cell_m'])
    occupied = np.unique(np.stack([cx, cy], axis=1), axis=0)
    dil = set()
    for i, j in occupied:
        for di in (-1, 0, 1):
            for dj in (-1, 0, 1):
                dil.add((int(i) + di, int(j) + dj))
    label_of = _label(dil)
    comp = np.array([label_of[(int(i), int(j))] for i, j in zip(cx, cy)])
    areas = []
    for lab in np.unique(comp):
        sel = np.flatnonzero(comp == lab)  # file order preserved
        cells = sorted({(int(i), int(j)) for i, j in occupied if label_of[(int(i), int(j))] == lab})
        key = hashlib.sha1(json.dumps(cells).encode()).hexdigest()[:10]
        a = _build(p, sel, key, cfg['min_pass_points'])
        if a is not None:
            areas.append(a)
    return areas


def _label(cells: set) -> dict:
    """8-connected components of a sparse cell set, via scipy on a dense bounding grid
    per coarse block (cells far apart never touch, so use flood by sorting)."""
    arr = np.array(sorted(cells))
    out = {}
    # cluster cells into windows: split wherever the sorted x gap exceeds 1
    xs = arr[:, 0]
    breaks = np.flatnonzero(np.diff(xs) > 1) + 1
    nxt = 0
    for chunk in np.split(arr, breaks):
        ys = np.sort(chunk[:, 1])
        # also split in y when a huge empty band would blow up the grid
        yb = np.flatnonzero(np.diff(ys) > 1) + 1
        ybounds = np.split(ys, yb)
        for yc in ybounds:
            lo, hi = yc.min(), yc.max()
            sub = chunk[(chunk[:, 1] >= lo) & (chunk[:, 1] <= hi)]
            sx0 = sub[:, 0].min()
            grid = np.zeros((sub[:, 0].max() - sx0 + 1, hi - lo + 1), bool)
            grid[sub[:, 0] - sx0, sub[:, 1] - lo] = True
            lab, n = ndimage.label(grid, structure=np.ones((3, 3)))
            for i, j in sub:
                out[(int(i), int(j))] = nxt + int(lab[i - sx0, j - lo])
            nxt += n + 1
    return out


def _build(p: Points, sel: np.ndarray, key: str, min_pts: int):
    d = p.d[sel]
    ids, counts = np.unique(d, return_counts=True)
    keep = ids[counts >= min_pts]
    m = np.isin(d, keep)
    if not m.any():
        return None
    sel = sel[m]
    order = np.argsort(p.d[sel], kind='stable')
    sel = sel[order]
    lon, lat = p.lon[sel], p.lat[sel]
    a = Area(key, float(lon.mean()), float(lat.mean()), None, p.ele[sel].copy(), p.t[sel].copy(),
             p.d[sel].copy(), None, None)
    a.xy = to_xy(a, lon, lat)
    n = len(sel)
    a.heading = np.zeros((n, 2))
    a.along = np.zeros(n)
    bounds = np.flatnonzero(np.diff(a.pass_id)) + 1
    for s, e in zip(np.r_[0, bounds], np.r_[bounds, n]):
        xy = a.xy[s:e]
        g = np.gradient(xy, axis=0)
        norm = np.hypot(g[:, 0], g[:, 1])
        ok = norm > 0
        h = np.zeros_like(g)
        h[ok] = g[ok] / norm[ok, None]
        a.heading[s:e] = h
        seg = np.hypot(*np.diff(xy, axis=0).T)
        a.along[s:e] = np.r_[0.0, np.cumsum(seg)]
    return a
