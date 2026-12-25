"""Terrarium-encoded elevation tiles from Copernicus GLO-30 over the basemap's detail area.

MapLibre turns these into hillshading in the browser (`raster-dem`, encoding `terrarium`).

    python -m tools.build_hillshade HEAT.pmtiles OUT.pmtiles
"""
import io
import math
import sys
import threading
import urllib.error
import urllib.request
from collections.abc import Iterator
from functools import lru_cache
from pathlib import Path

import numpy as np
import rasterio
from PIL import Image
from pmtiles.reader import MmapSource, all_tiles
from pmtiles.tile import Compression, TileType, deserialize_header, zxy_to_tileid
from pmtiles.writer import Writer
from rasterio.errors import RasterioIOError
from rasterio.windows import Window

from tools.tilemath import load_config, tile_lat, tile_lon

DEM_BASE = 'https://copernicus-dem-30m.s3.amazonaws.com'
DEM_RES_M = 30.0
SIZE = 256
VERSION = 1  # of what a tile holds: raise it when the same (z, x, y) would come out otherwise, or old tiles are kept
GDAL_ENV = {'GDAL_DISABLE_READDIR_ON_OPEN': 'EMPTY_DIR', 'CPL_VSIL_CURL_ALLOWED_EXTENSIONS': '.tif',
            'VSI_CACHE': 'TRUE', 'GDAL_HTTP_MULTIRANGE': 'YES', 'GDAL_HTTP_MERGE_CONSECUTIVE_RANGES': 'YES',
            # A dropped connection is retried instead of failing the whole build.
            'GDAL_HTTP_MAX_RETRY': '5', 'GDAL_HTTP_RETRY_DELAY': '2'}


def terrarium_encode(elev: np.ndarray) -> np.ndarray:
    v = np.asarray(elev, dtype=np.float64) + 32768.0
    v = np.clip(v, 0, 65535.996)
    r = np.floor(v / 256)
    g = np.floor(v - r * 256)
    b = np.floor((v - np.floor(v)) * 256)
    return np.stack([r, g, b], axis=-1).astype(np.uint8)


def terrarium_decode(rgb: np.ndarray) -> np.ndarray:
    rgb = rgb.astype(np.float64)
    return rgb[..., 0] * 256 + rgb[..., 1] + rgb[..., 2] / 256 - 32768


def dem_url(lat: float, lon: float) -> str:
    la, lo = math.floor(lat), math.floor(lon)
    name = (f'Copernicus_DSM_COG_10_{"N" if la >= 0 else "S"}{abs(la):02d}_00_'
            f'{"E" if lo >= 0 else "W"}{abs(lo):03d}_00_DEM')
    return f'{DEM_BASE}/{name}/{name}.tif'


def hillshade_tiles(detail: set[tuple[int, int]], detail_zoom: int, zooms: list[int]) -> list[tuple[int, int, int]]:
    """(z, x, y) covering the detail area (tiles at detail_zoom) at every zoom from zooms[0] to
    zooms[-1] inclusive: parent tiles below detail_zoom, child tiles above. Sorted by tile id."""
    tiles = set()
    for z in range(zooms[0], zooms[-1] + 1):
        if z <= detail_zoom:
            shift = detail_zoom - z
            tiles |= {(z, x >> shift, y >> shift) for x, y in detail}
        else:
            k = 2 ** (z - detail_zoom)
            tiles |= {(z, x * k + i, y * k + j) for x, y in detail for i in range(k) for j in range(k)}
    return sorted(tiles, key=lambda t: zxy_to_tileid(*t))


def cell_missing(url: str, opener=urllib.request.urlopen) -> bool:
    """True only when the bucket says the DEM cell does not exist (open sea: 404, or 403 as S3
    answers for a missing key without list rights). Any other error is raised."""
    try:
        with opener(urllib.request.Request(url, method='HEAD'), timeout=30):
            return False
    except urllib.error.HTTPError as e:
        if e.code in (403, 404):
            return True
        raise


def _per_thread(open_dataset):
    """lru_cache with entries of each thread's own: GDAL datasets must not be read by two threads at once,
    and the basemap's hillshade is made beside the stages that ask for heights."""
    cached = lru_cache(maxsize=32)(lambda thread, *args: open_dataset(*args))

    def get(*args):
        return cached(threading.get_ident(), *args)

    get.cache_clear = cached.cache_clear
    return get


@_per_thread
def _dem(url: str, level: int):
    """An open COG at an overview level (-1 = full resolution), or None where there is no
    DEM cell (open sea). A cell that exists but cannot be read fails the build, so a network
    error never publishes flat land as sea level."""
    try:
        base = rasterio.open(f'/vsicurl/{url}')
    except RasterioIOError:
        if cell_missing(url):
            return None
        raise
    level = min(level, len(base.overviews(1)) - 1)
    if level < 0:
        return base
    base.close()
    return rasterio.open(f'/vsicurl/{url}', overview_level=level)


def _overview_level(z: int, lat: float) -> int:
    """The coarsest overview still at least twice as fine as a tile pixel."""
    px_m = 40075016.686 * math.cos(math.radians(lat)) / (SIZE * 2 ** z)
    level = -1
    while DEM_RES_M * 2 ** (level + 2) * 2 <= px_m and level < 3:
        level += 1
    return level


def _sample(ds, lon: np.ndarray, lat: np.ndarray, nodata: float | None = None) -> np.ndarray:
    """Bilinear value at the given points, all inside ds's cell. With `nodata`, cells equal to it become NaN
    (so they never blend into neighbours as numbers); the DEM callers leave it None."""
    xres = (ds.bounds.right - ds.bounds.left) / ds.width
    yres = (ds.bounds.top - ds.bounds.bottom) / ds.height
    col = (lon - ds.bounds.left) / xres - 0.5
    row = (ds.bounds.top - lat) / yres - 0.5
    c0 = int(max(0, math.floor(col.min())))
    r0 = int(max(0, math.floor(row.min())))
    c1 = int(min(ds.width - 1, math.floor(col.max()) + 1))
    r1 = int(min(ds.height - 1, math.floor(row.max()) + 1))
    win = ds.read(1, window=Window(c0, r0, c1 - c0 + 1, r1 - r0 + 1)).astype(np.float64)
    if nodata is not None:
        win[win == nodata] = np.nan
    col = np.clip(col - c0, 0, win.shape[1] - 1)
    row = np.clip(row - r0, 0, win.shape[0] - 1)
    ci = np.minimum(np.floor(col).astype(int), win.shape[1] - 2) if win.shape[1] > 1 else np.zeros_like(col, int)
    ri = np.minimum(np.floor(row).astype(int), win.shape[0] - 2) if win.shape[0] > 1 else np.zeros_like(row, int)
    fc, fr = col - ci, row - ri
    c2 = np.minimum(ci + 1, win.shape[1] - 1)
    r2 = np.minimum(ri + 1, win.shape[0] - 1)
    top = win[ri, ci] * (1 - fc) + win[ri, c2] * fc
    bot = win[r2, ci] * (1 - fc) + win[r2, c2] * fc
    return top * (1 - fr) + bot * fr


def tile_elevation(z: int, x: int, y: int) -> np.ndarray:
    steps = (np.arange(SIZE) + 0.5) / SIZE
    lon = np.array([tile_lon(x + s, z) for s in steps])[None, :].repeat(SIZE, 0)
    lat = np.array([tile_lat(y + s, z) for s in steps])[:, None].repeat(SIZE, 1)
    elev = np.zeros((SIZE, SIZE))
    level = _overview_level(z, float(lat.mean()))
    cell_lat, cell_lon = np.floor(lat).astype(int), np.floor(lon).astype(int)
    for la in np.unique(cell_lat):
        for lo in np.unique(cell_lon):
            mask = (cell_lat == la) & (cell_lon == lo)
            if not mask.any():
                continue
            ds = _dem(dem_url(la + 0.5, lo + 0.5), level)
            if ds is not None:
                elev[mask] = _sample(ds, lon[mask], lat[mask])
    return elev


def dem_heights(lon: np.ndarray, lat: np.ndarray) -> np.ndarray:
    """Full-resolution elevation at the given points (any shape); NaN at sea."""
    lon, lat = np.asarray(lon, dtype=float), np.asarray(lat, dtype=float)
    out = np.full(lon.shape, np.nan)
    cell_lat, cell_lon = np.floor(lat).astype(int), np.floor(lon).astype(int)
    for la in np.unique(cell_lat):
        for lo in np.unique(cell_lon):
            mask = (cell_lat == la) & (cell_lon == lo)
            if not mask.any():
                continue
            ds = _dem(dem_url(la + 0.5, lo + 0.5), -1)
            if ds is not None:
                out[mask] = _sample(ds, lon[mask], lat[mask])
    return out


def png_bytes(rgb: np.ndarray) -> bytes:
    buf = io.BytesIO()
    Image.fromarray(rgb, 'RGB').save(buf, 'PNG', optimize=True)
    return buf.getvalue()


def encode_tile(elev: np.ndarray) -> bytes:
    """Whole metres: GLO-30 is accurate to a few metres, and the fractional channel is noise
    that roughly doubles the PNG size."""
    return png_bytes(terrarium_encode(np.round(elev)))


def _tiles_in(archive: Path | None, wanted: set[tuple[int, int, int]]) -> Iterator[tuple[tuple[int, int, int], bytes]]:
    """The wanted tiles of an earlier hillshade archive; none when it cannot be read whole."""
    if archive is None:
        return
    try:
        with open(archive, 'rb') as f:
            source = MmapSource(f)
            head = deserialize_header(source(0, 127))
            if archive.stat().st_size < head['tile_data_offset'] + head['tile_data_length']:
                raise ValueError('cut short')
            for zxy, png in all_tiles(source):
                if zxy in wanted:
                    yield zxy, png
    except Exception as e:  # it only saves time
        print(f'warning: the earlier hillshade is not used: {type(e).__name__}', file=sys.stderr, flush=True)


def build_hillshade(detail: set[tuple[int, int]], cfg: dict, out: Path, known: Path | None = None) -> Path:
    """known: an earlier archive of this VERSION. The ground does not change, so a tile it holds is copied; only
    those of new ski areas are rendered."""
    dz = cfg['detail_zoom']
    tiles = hillshade_tiles(detail, dz, cfg['hillshade_zooms'])
    have = dict(_tiles_in(known, set(tiles)))
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_suffix('.pmtiles.tmp')
    w_, e_ = tile_lon(min(x for x, _ in detail), dz), tile_lon(max(x for x, _ in detail) + 1, dz)
    n_, s_ = tile_lat(min(y for _, y in detail), dz), tile_lat(max(y for _, y in detail) + 1, dz)
    with rasterio.Env(**GDAL_ENV), open(tmp, 'wb') as f:
        w = Writer(f)
        rendered = 0
        for z, x, y in tiles:
            png = have.get((z, x, y))
            if png is None:
                if rendered % 200 == 0:
                    print(f'basemap: hillshade {rendered}/{len(tiles) - len(have)}', flush=True)
                png = encode_tile(tile_elevation(z, x, y))
                rendered += 1
            w.write_tile(zxy_to_tileid(z, x, y), png)
        zs = cfg['hillshade_zooms']
        w.finalize({
            'tile_type': TileType.PNG, 'tile_compression': Compression.NONE,
            'min_zoom': zs[0], 'max_zoom': zs[-1],
            'min_lon_e7': int(w_ * 1e7), 'min_lat_e7': int(s_ * 1e7),
            'max_lon_e7': int(e_ * 1e7), 'max_lat_e7': int(n_ * 1e7),
            'center_zoom': zs[0], 'center_lon_e7': int((w_ + e_) / 2 * 1e7),
            'center_lat_e7': int((s_ + n_) / 2 * 1e7),
        }, {'name': 'siterkep.hu hillshade', 'encoding': 'terrarium',
            'attribution': 'Copernicus DEM GLO-30 © DLR e.V. 2010-2014 and © Airbus 2014-2018, '
                           'provided under COPERNICUS by the European Union and ESA'})
    tmp.replace(out)
    print(f'basemap: {out}: {len(tiles)} tiles ({len(have)} from the live one), {out.stat().st_size / 1e6:.1f} MB')
    return out


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    from tools.build_basemap import track_areas
    cfg = load_config()
    build_hillshade(track_areas(Path(sys.argv[1]), cfg)[1], cfg, Path(sys.argv[2]))
