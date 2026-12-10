"""Tree canopy height for the sun data (optional: a failure here means the build is terrain-only).

Source: ETH Global Canopy Height 2020, 10 m. Lang, N., Jetz, W., Schindler, K., Wegner, J.D. (2023), "A high-resolution
canopy height model of the Earth", Nature Ecology & Evolution, doi 10.1038/s41559-023-02206-6; dataset doi
10.3929/ethz-b-000609802; project page https://langnico.github.io/globalcanopyheight/. Licence CC BY 4.0.

Tiles are 3 x 3 degree Cloud-Optimized GeoTIFFs (EPSG:4326, 1/12000 degree pixels, uint8 metres, nodata 255 for
water / no data) on ETH's Nextcloud, read through its public WebDAV with HTTP Range:

    https://libdrive.ethz.ch/public.php/dav/files/cO8or7iOe5dT2Rt/3deg_cogs/ETH_GlobalCanopyHeight_10m_2020_{NS}{lat:02d}{EW}{lon:03d}_Map.tif

A tile is named by its SOUTH-WEST corner, a multiple of 3 (N45E012 covers lat 45..48, lon 12..15; N39W114 covers
lat 39..42, lon -114..-111). Nodata cells are masked to NaN on reading, never blended in as heights.
"""
import math
import sys
import time

import numpy as np

CANOPY_BASE = "https://libdrive.ethz.ch/public.php/dav/files/cO8or7iOe5dT2Rt/3deg_cogs/"
NODATA = 255


def canopy_tile_url(lat: float, lon: float) -> str:
    """URL of the 3-degree canopy tile that contains (lat, lon)."""
    lat0, lon0 = math.floor(lat / 3) * 3, math.floor(lon / 3) * 3
    ns, ew = "N" if lat0 >= 0 else "S", "E" if lon0 >= 0 else "W"
    return f"{CANOPY_BASE}ETH_GlobalCanopyHeight_10m_2020_{ns}{abs(lat0):02d}{ew}{abs(lon0):03d}_Map.tif"


class CanopyUnavailable(Exception):
    """No canopy data can be read; the caller builds terrain-only."""


def _is_missing_tile(e: Exception) -> bool:
    """Only a real HTTP 404 (GDAL: 'HTTP response code: 404') means the tile is not on the server. Other failures,
    including GDAL's 'not recognized as a supported file format' when a slow server cuts a header read short,
    are transient and must not silently drop the trees."""
    return "response code: 404" in str(e).lower()


def _read_canopy(lon: np.ndarray, lat: np.ndarray) -> np.ndarray:
    """Canopy metres at the points (NaN where there is no data); raises on any failure."""
    import rasterio

    from tools.build_hillshade import GDAL_ENV, _sample

    lon, lat = np.asarray(lon, dtype=float), np.asarray(lat, dtype=float)
    out = np.full(lon.shape, np.nan)
    urls = np.array([canopy_tile_url(la, lo) for la, lo in zip(lat.ravel(), lon.ravel())]).reshape(lon.shape)
    missing = 0
    with rasterio.Env(**GDAL_ENV):
        tiles = np.unique(urls)
        for url in tiles:
            mask = urls == url
            for attempt in (1, 2):
                try:
                    with rasterio.open(f"/vsicurl/{url}") as ds:
                        out[mask] = _sample(ds, lon[mask], lat[mask], nodata=NODATA)
                    break
                except Exception as e:
                    if _is_missing_tile(e):          # ocean / outside coverage: these points have no canopy
                        print(f"canopy tile not available, no trees there: {url.rsplit('_', 2)[-2]}", file=sys.stderr)
                        missing += 1
                        break
                    if attempt == 2:
                        raise
                    time.sleep(1.0)
    if missing == len(tiles):
        raise CanopyUnavailable("every canopy tile is missing")
    return out


def eth_canopy_heights(lon: np.ndarray, lat: np.ndarray) -> np.ndarray | None:
    """Canopy height in metres at (lon, lat), or None when unavailable. Never raises."""
    try:
        return _read_canopy(lon, lat)
    except Exception as e:  # network, GDAL and missing-tile errors all mean terrain-only
        print(f"canopy unavailable, building terrain-only: {e}", file=sys.stderr)
        return None
