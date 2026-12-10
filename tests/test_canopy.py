import numpy as np
import pytest
import rasterio
from rasterio.io import MemoryFile
from rasterio.transform import from_origin

from tools import canopy
from tools.build_hillshade import _sample

BASE = "https://libdrive.ethz.ch/public.php/dav/files/cO8or7iOe5dT2Rt/3deg_cogs/ETH_GlobalCanopyHeight_10m_2020_"


@pytest.mark.parametrize("lat,lon,name", [
    (47.24, 12.72, "N45E012"), (40.58, -111.66, "N39W114"), (-0.5, -0.5, "S03W003"), (45.0, 12.0, "N45E012"),
    (-3.0, -3.0, "S03W003"),
])
def test_canopy_tile_url_uses_the_south_west_corner(lat, lon, name):
    assert canopy.canopy_tile_url(lat, lon) == f"{BASE}{name}_Map.tif"


def _tiny(data, nodata=255):
    mf = MemoryFile()
    with mf.open(driver="GTiff", width=data.shape[1], height=data.shape[0], count=1, dtype="uint8",
                 crs="EPSG:4326", transform=from_origin(12.0, 48.0, 0.001, 0.001), nodata=nodata) as w:
        w.write(data, 1)
    return mf


def test_sample_masks_nodata_when_asked():
    data = np.full((10, 10), 20, dtype=np.uint8)
    data[:, 5:] = 255
    with _tiny(data).open() as ds:
        lon = np.array([12.002, 12.0045, 12.0075])
        lat = np.full(3, 47.995)
        raw = _sample(ds, lon, lat)
        masked = _sample(ds, lon, lat, nodata=255)
    assert raw.max() > 100                      # the unmasked blend leaks nodata
    assert masked[0] == pytest.approx(20)
    ok = masked[~np.isnan(masked)]
    assert ok.size >= 1 and ok.max() <= 100


def _tile(value, west, nodata_from=None):
    """A 3-degree-like fixture: 0.1 degree pixels from (west, 50) to (west + 5, 45), constant height."""
    data = np.full((50, 50), value, dtype=np.uint8)
    if nodata_from is not None:
        data[:, nodata_from:] = 255
    mf = MemoryFile()
    with mf.open(driver="GTiff", width=50, height=50, count=1, dtype="uint8", crs="EPSG:4326",
                 transform=from_origin(west, 50.0, 0.1, 0.1), nodata=255) as w:
        w.write(data, 1)
    return mf


def test_read_canopy_opens_each_3deg_tile_once_and_keeps_every_tiles_values(monkeypatch):
    tiles = {"N45E012": _tile(20, 12.0, nodata_from=30), "N45E015": _tile(7, 15.0)}
    opened = []

    def fake_open(path, *a, **k):
        opened.append(path)
        return tiles[path.split("_")[-2]].open()

    monkeypatch.setattr(rasterio, "open", fake_open)
    # lon 12.5, 13.5 in N45E012; 15.5, 16.5 in N45E015
    out = canopy._read_canopy(np.array([12.5, 13.5, 15.5, 16.5]), np.array([46.5, 47.5, 46.5, 46.5]))
    assert sorted(p.split("_")[-2] for p in opened) == ["N45E012", "N45E015"]
    assert out.tolist() == [20.0, 20.0, 7.0, 7.0]


def test_read_canopy_masks_nodata_cells(monkeypatch):
    tiles = {"N45E012": _tile(20, 12.0, nodata_from=20)}      # lon >= 14 is no data
    monkeypatch.setattr(rasterio, "open", lambda path, *a, **k: tiles["N45E012"].open())
    out = canopy._read_canopy(np.array([12.5, 14.5]), np.array([46.5, 46.5]))
    assert out[0] == 20.0 and np.isnan(out[1])


def _err404():
    return rasterio.errors.RasterioIOError("HTTP response code: 404")


def test_a_missing_tile_gives_nan_for_its_points_and_the_rest_is_kept(monkeypatch):
    good = _tile(20, 12.0)

    def fake_open(path, *a, **k):
        if "N45E015" in path:
            raise _err404()
        return good.open()

    monkeypatch.setattr(rasterio, "open", fake_open)
    out = canopy._read_canopy(np.array([12.5, 15.5]), np.array([46.5, 46.5]))
    assert out[0] == 20.0 and np.isnan(out[1])


@pytest.mark.parametrize("msg", ["Read failed. See previous exception for details.",
                                 "'/vsicurl/x.tif' not recognized as a supported file format.",
                                 "HTTP response code: 503", "Connection timed out"])
def test_only_a_404_means_a_missing_tile(monkeypatch, msg):
    monkeypatch.setattr(canopy.time, "sleep", lambda s: None)

    def fake_open(path, *a, **k):
        raise rasterio.errors.RasterioIOError(msg)

    monkeypatch.setattr(rasterio, "open", fake_open)
    with pytest.raises(OSError):                       # retried once, then raised: never read as "no trees here"
        canopy._read_canopy(np.array([12.5]), np.array([46.5]))


def test_every_tile_missing_returns_none(monkeypatch):
    def fake_open(path, *a, **k):
        raise _err404()

    monkeypatch.setattr(rasterio, "open", fake_open)
    assert canopy.eth_canopy_heights(np.array([12.5, 15.5]), np.array([46.5, 46.5])) is None


def test_a_transient_error_is_retried_once(monkeypatch):
    good = _tile(20, 12.0)
    calls = []

    def fake_open(path, *a, **k):
        calls.append(path)
        if len(calls) == 1:
            raise rasterio.errors.RasterioIOError("Connection reset by peer")
        return good.open()

    monkeypatch.setattr(rasterio, "open", fake_open)
    monkeypatch.setattr(canopy.time, "sleep", lambda s: None)
    out = canopy._read_canopy(np.array([12.5]), np.array([46.5]))
    assert out.tolist() == [20.0] and len(calls) == 2


def test_a_persistent_error_raises_and_the_public_call_gives_none(monkeypatch):
    def fake_open(path, *a, **k):
        raise rasterio.errors.RasterioIOError("Connection reset by peer")

    monkeypatch.setattr(rasterio, "open", fake_open)
    monkeypatch.setattr(canopy.time, "sleep", lambda s: None)
    with pytest.raises(OSError):
        canopy._read_canopy(np.array([12.5]), np.array([46.5]))
    assert canopy.eth_canopy_heights(np.array([12.5]), np.array([46.5])) is None
