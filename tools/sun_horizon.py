"""Skyline horizon and slope aspect from height grids (pure numpy, no I/O)."""
import math
from dataclasses import dataclass

import numpy as np
from scipy.ndimage import minimum_filter

DIRS = 32  # directions, index i = azimuth i * 11.25 deg, 0 = north, clockwise
FAR_M, NEAR_M, CANOPY_IGNORE_M, MIN_FILTER_M = 20000, 300, 10, 90

EARTH_R = 6371008.8


class LocalFrame:
    """Equirectangular metres (x east, y north) around (lat0, lon0)."""

    def __init__(self, lat0: float, lon0: float):
        self.lat0, self.lon0 = lat0, lon0
        self._kx = math.radians(1) * EARTH_R * math.cos(math.radians(lat0))
        self._ky = math.radians(1) * EARTH_R

    def to_xy(self, lon, lat):
        return ((np.asarray(lon, dtype=float) - self.lon0) * self._kx,
                (np.asarray(lat, dtype=float) - self.lat0) * self._ky)

    def to_lonlat(self, x, y):
        return (self.lon0 + np.asarray(x, dtype=float) / self._kx,
                self.lat0 + np.asarray(y, dtype=float) / self._ky)


@dataclass(frozen=True)
class Grid:
    """Regular grid, z[row, col], row 0 = south; x0, y0 = centre of cell [0, 0]."""
    z: np.ndarray
    x0: float
    y0: float
    step: float

    def sample(self, x, y) -> np.ndarray:
        """Bilinear sample, NaN outside the grid (or next to a NaN cell)."""
        x, y = np.broadcast_arrays(np.asarray(x, dtype=float), np.asarray(y, dtype=float))
        rows, cols = self.z.shape
        fx = (x - self.x0) / self.step
        fy = (y - self.y0) / self.step
        inside = (fx >= 0) & (fx <= cols - 1) & (fy >= 0) & (fy <= rows - 1)
        fx = np.where(inside, fx, 0.0)
        fy = np.where(inside, fy, 0.0)
        c0 = np.minimum(np.floor(fx).astype(int), max(cols - 2, 0))
        r0 = np.minimum(np.floor(fy).astype(int), max(rows - 2, 0))
        c1 = np.minimum(c0 + 1, cols - 1)
        r1 = np.minimum(r0 + 1, rows - 1)
        tx, ty = fx - c0, fy - r0
        z = self.z
        out = ((1 - ty) * ((1 - tx) * z[r0, c0] + tx * z[r0, c1])
               + ty * ((1 - tx) * z[r1, c0] + tx * z[r1, c1]))
        return np.where(inside, out, np.nan)


def ray_distances() -> np.ndarray:
    """10 m steps to 300 m, then max(30 m, 3 % of d) steps up to FAR_M."""
    d = list(range(10, NEAR_M + 1, 10))
    cur = float(d[-1])
    while cur < FAR_M:
        cur = min(cur + max(30.0, 0.03 * cur), FAR_M)
        d.append(cur)
    return np.array(d, dtype=float)


def near_ground(terrain: Grid) -> Grid:
    """Minimum filter (about MIN_FILTER_M wide) so narrow spikes drop out of the near field."""
    size = max(3, int(round(MIN_FILTER_M / terrain.step)))
    if size % 2 == 0:
        size += 1
    z = np.where(np.isnan(terrain.z), np.inf, terrain.z)
    f = minimum_filter(z, size=size, mode='nearest')
    f[np.isinf(f)] = np.nan
    return Grid(z=f, x0=terrain.x0, y0=terrain.y0, step=terrain.step)


_DIST = ray_distances()
_AZ = np.radians(np.arange(DIRS) * (360.0 / DIRS))
_SIN, _COS = np.sin(_AZ)[:, None], np.cos(_AZ)[:, None]


def horizon_angles(x: float, y: float, terrain: Grid, ground_near: Grid,
                   canopy: Grid | None = None) -> np.ndarray | None:
    """Skyline elevation angle (degrees, [0, 90]) in each of DIRS directions, or None over no data."""
    z0 = float(terrain.sample(x, y))
    if math.isnan(z0):
        return None
    d = _DIST[None, :]
    px, py = x + d * _SIN, y + d * _COS
    near = d <= NEAR_M
    raw = terrain.sample(px, py)
    if canopy is None:
        surface = np.where(near, ground_near.sample(px, py), raw)
    else:
        # Near field with trees: the surface model already holds ridges and most forest, so trees are only
        # added on the filtered ground, and the result is never lower than the raw terrain.
        c = np.nan_to_num(canopy.sample(px, py), nan=0.0)
        trees = ground_near.sample(px, py) + np.where(d > CANOPY_IGNORE_M, c, 0.0)
        with np.errstate(invalid='ignore'):
            near_surface = np.where(np.isnan(raw), trees, np.where(np.isnan(trees), raw, np.maximum(raw, trees)))
        surface = np.where(near, near_surface, raw)
    ang = np.degrees(np.arctan2(surface - z0, d))
    ang = np.where(np.isnan(ang), -np.inf, ang)
    return np.clip(ang.max(axis=1), 0.0, 90.0)


def aspect_deg(terrain: Grid, x: float, y: float, min_slope_pct: float = 3.0) -> float | None:
    """Downslope compass azimuth (0 = north, clockwise), None if flatter than min_slope_pct or NaN."""
    s = terrain.step
    e, w = float(terrain.sample(x + s, y)), float(terrain.sample(x - s, y))
    n, so = float(terrain.sample(x, y + s)), float(terrain.sample(x, y - s))
    if math.isnan(e + w + n + so):
        return None
    dzdx, dzdy = (e - w) / (2 * s), (n - so) / (2 * s)
    if 100.0 * math.hypot(dzdx, dzdy) < min_slope_pct:
        return None
    return math.degrees(math.atan2(-dzdx, -dzdy)) % 360.0
