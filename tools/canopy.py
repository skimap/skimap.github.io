"""Tree canopy height for the sun data (optional; the feature ships terrain-only without it).

Intended source: ETH Global Canopy Height 2020 (Lang et al. 2022, 10 m, licence CC BY 4.0).
No verified no-key COG or tile URL could be reached from the build sandbox (the ETH host is
blocked by its proxy), and a URL must not be guessed. CANOPY_URL is therefore None, and
eth_canopy_heights returns None (terrain-only) after one stderr line. To enable canopy, set
CANOPY_URL to a function (lat_cell, lon_cell) -> COG URL that has been checked, and record the
source and licence here.
"""
import sys

import numpy as np

# When set: append ` · Trees: ETH Zurich, Lang et al. 2022 (CC BY 4.0)` to ATTRIBUTION.sun in frontend/src/map/style.ts.
CANOPY_URL = None  # (lat_cell, lon_cell) -> COG URL once a source is verified


class CanopyUnavailable(Exception):
    """No canopy data can be read; the caller builds terrain-only."""


def _read_canopy(lon: np.ndarray, lat: np.ndarray) -> np.ndarray:
    """Canopy metres at the points (NaN where there is no data); raises on any failure."""
    if CANOPY_URL is None:
        raise CanopyUnavailable("no verified canopy source configured")
    import rasterio

    from tools.build_hillshade import GDAL_ENV, _sample

    lon, lat = np.asarray(lon, dtype=float), np.asarray(lat, dtype=float)
    out = np.full(lon.shape, np.nan)
    cell_lat, cell_lon = np.floor(lat).astype(int), np.floor(lon).astype(int)
    with rasterio.Env(**GDAL_ENV):
        for la in np.unique(cell_lat):
            for lo in np.unique(cell_lon):
                mask = (cell_lat == la) & (cell_lon == lo)
                with rasterio.open(f"/vsicurl/{CANOPY_URL(int(la), int(lo))}") as ds:
                    out[mask] = _sample(ds, lon[mask], lat[mask])
    return out


def eth_canopy_heights(lon: np.ndarray, lat: np.ndarray) -> np.ndarray | None:
    """Canopy height in metres at (lon, lat), or None when unavailable. Never raises."""
    try:
        return _read_canopy(lon, lat)
    except Exception as e:  # network, GDAL and missing-source errors all mean terrain-only
        print(f"canopy unavailable, building terrain-only: {e}", file=sys.stderr)
        return None
