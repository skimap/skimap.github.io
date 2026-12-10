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


def test_read_canopy_never_returns_nodata_values_and_opens_each_3deg_tile_once(monkeypatch):
    data = np.full((100, 100), 20, dtype=np.uint8)
    data[:, 50:] = 255                                   # lon >= 15 is no data
    mf = MemoryFile()
    with mf.open(driver="GTiff", width=100, height=100, count=1, dtype="uint8", crs="EPSG:4326",
                 transform=from_origin(10.0, 50.0, 0.1, 0.1), nodata=255) as w:
        w.write(data, 1)
    opened = []

    def fake_open(path, *a, **k):
        opened.append(path)
        return mf.open()

    monkeypatch.setattr(rasterio, "open", fake_open)
    # two points in tile N45E012 (different 1-degree cells), two in N45E015
    out = canopy._read_canopy(np.array([12.5, 13.5, 15.5, 16.5]), np.array([46.5, 47.5, 46.5, 46.5]))
    assert sorted(p.split("_")[-2] for p in opened) == ["N45E012", "N45E015"]
    assert out[:2].tolist() == [20.0, 20.0]
    assert not (out[~np.isnan(out)] > 100).any()
