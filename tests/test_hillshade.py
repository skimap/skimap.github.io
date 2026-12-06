import numpy as np
from pmtiles.tile import zxy_to_tileid

from tools.build_hillshade import dem_url, hillshade_tiles, terrarium_decode, terrarium_encode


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
