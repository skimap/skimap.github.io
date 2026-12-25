from types import SimpleNamespace
import urllib.error

import numpy as np
import pytest
from pmtiles.reader import MmapSource, all_tiles
from pmtiles.tile import zxy_to_tileid
from rasterio.errors import RasterioIOError

from tools import build_hillshade
from tools.build_hillshade import (GDAL_ENV, cell_missing, dem_url, hillshade_tiles, terrarium_decode,
                                   terrarium_encode)


def test_terrarium_roundtrip():
    elev = np.array([[-10.5, 0, 1234.25, 3798]])
    rgb = terrarium_encode(elev)
    assert rgb.dtype == np.uint8 and rgb.shape == (1, 4, 3)
    assert np.all(np.abs(terrarium_decode(rgb) - elev) <= 1 / 256)


def test_dem_url_hemispheres():
    assert dem_url(47.2, 12.7).endswith(
        'Copernicus_DSM_COG_10_N47_00_E012_00_DEM/Copernicus_DSM_COG_10_N47_00_E012_00_DEM.tif')
    assert 'N40_00_W112_00' in dem_url(40.56, -111.65)
    assert 'S01_00_W001_00' in dem_url(-0.5, -0.5)


def test_hillshade_tiles_cover_zooms():
    tiles = hillshade_tiles({(2192, 1437)}, 12, [10, 13])
    assert tiles == sorted(tiles, key=lambda t: zxy_to_tileid(*t))
    assert [t for t in tiles if t[0] == 10] == [(10, 548, 359)]
    assert [t for t in tiles if t[0] == 12] == [(12, 2192, 1437)]
    assert sorted(t for t in tiles if t[0] == 13) == [(13, 4384 + i, 2874 + j) for i in (0, 1) for j in (0, 1)]
    assert len(tiles) == len(set(tiles)) == 1 + 1 + 1 + 4


def test_encode_tile_rounds_to_whole_metres():
    import io
    from PIL import Image
    from tools.build_hillshade import encode_tile
    elev = np.full((256, 256), 1234.4)
    elev[0, 0] = 1234.6
    rgb = np.asarray(Image.open(io.BytesIO(encode_tile(elev))))
    assert np.all(rgb[..., 2] == 0)
    assert terrarium_decode(rgb)[0, 0] == 1235 and terrarium_decode(rgb)[1, 1] == 1234


class _Resp:
    status = 200

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def _http_error(code):
    def opener(req, timeout=None):
        raise urllib.error.HTTPError(req.full_url, code, 'x', {}, None)
    return opener


def test_cell_missing_only_on_404_or_403():
    url = dem_url(54.5, 3.5)
    assert cell_missing(url, _http_error(404)) and cell_missing(url, _http_error(403))
    assert not cell_missing(url, lambda req, timeout=None: _Resp())
    with pytest.raises(urllib.error.HTTPError):
        cell_missing(url, _http_error(503))


def test_dem_read_error_on_land_fails_the_build(monkeypatch):
    def broken(path):
        raise RasterioIOError('connection reset')
    monkeypatch.setattr(build_hillshade.rasterio, 'open', broken)
    build_hillshade._dem.cache_clear()
    monkeypatch.setattr(build_hillshade, 'cell_missing', lambda url: True)
    assert build_hillshade._dem(dem_url(54.5, 3.5), 2) is None
    build_hillshade._dem.cache_clear()
    monkeypatch.setattr(build_hillshade, 'cell_missing', lambda url: False)
    with pytest.raises(RasterioIOError):
        build_hillshade._dem(dem_url(47.2, 12.7), 2)
    build_hillshade._dem.cache_clear()


def test_gdal_retries_transient_errors():
    assert int(GDAL_ENV['GDAL_HTTP_MAX_RETRY']) >= 3 and float(GDAL_ENV['GDAL_HTTP_RETRY_DELAY']) > 0


def test_dem_heights_samples_full_resolution_and_nan_at_sea(monkeypatch):
    lon = np.array([12.70, 12.71, 3.5])
    lat = np.array([47.20, 47.21, 54.5])
    asked = []

    def fake_dem(url, level):
        asked.append(level)
        return None if 'N54' in url else object()

    monkeypatch.setattr(build_hillshade, '_dem', fake_dem)
    monkeypatch.setattr(build_hillshade, '_sample', lambda ds, lo, la: 1000 + la)
    h = build_hillshade.dem_heights(lon, lat)
    assert set(asked) == {-1}
    assert np.allclose(h[:2], 1000 + lat[:2]) and np.isnan(h[2])


def test_each_thread_opens_its_own_dem(monkeypatch):
    # GDAL datasets must not be read by two threads at once: the basemap is cut beside the other stages.
    import threading
    monkeypatch.setattr(build_hillshade.rasterio, 'open', lambda *a, **k: SimpleNamespace(overviews=lambda _: []))
    build_hillshade._dem.cache_clear()
    here, there = build_hillshade._dem('u', -1), []
    t = threading.Thread(target=lambda: there.append(build_hillshade._dem('u', -1)))
    t.start()
    t.join()
    assert build_hillshade._dem('u', -1) is here and there[0] is not here
    build_hillshade._dem.cache_clear()


CFG = {'detail_zoom': 12, 'hillshade_zooms': [11, 13]}


def _tiles(path):
    with open(path, 'rb') as f:
        return dict(all_tiles(MmapSource(f)))


def test_tiles_an_earlier_archive_holds_are_not_rendered_again(tmp_path, monkeypatch):
    rendered = []

    def elevation(z, x, y):
        rendered.append((z, x, y))
        return np.full((256, 256), float(z * 100 + x % 50 + y % 7))

    monkeypatch.setattr(build_hillshade, 'tile_elevation', elevation)
    old, new = {(2192, 1437), (2193, 1437)}, {(2193, 1437), (2300, 1500)}
    first = build_hillshade.build_hillshade(old, CFG, tmp_path / 'first.pmtiles')
    rendered.clear()
    second = build_hillshade.build_hillshade(new, CFG, tmp_path / 'second.pmtiles', first)
    assert sorted(rendered) == sorted(set(hillshade_tiles(new, 12, [11, 13])) - set(hillshade_tiles(old, 12, [11, 13])))
    assert _tiles(second) == _tiles(build_hillshade.build_hillshade(new, CFG, tmp_path / 'alone.pmtiles'))


@pytest.mark.parametrize('broken', [b'', b'not an archive', None])
def test_an_unreadable_earlier_archive_costs_only_the_time(tmp_path, monkeypatch, broken):
    monkeypatch.setattr(build_hillshade, 'tile_elevation', lambda z, x, y: np.full((256, 256), 100.0 + z))
    old = build_hillshade.build_hillshade({(2192, 1437)}, CFG, tmp_path / 'old.pmtiles')
    whole = _tiles(old)
    old.write_bytes(old.read_bytes()[:400] if broken is None else broken)
    assert _tiles(build_hillshade.build_hillshade({(2192, 1437)}, CFG, tmp_path / 'new.pmtiles', old)) == whole
