from tools.tilemath import load_config, tile_lat, tile_lon


def test_tile_corners():
    assert tile_lon(0, 0) == -180
    assert tile_lon(1, 0) == 180
    assert abs(tile_lat(0, 0) - 85.0511) < 1e-3


def test_load_config():
    cfg = load_config()
    assert cfg["region_max_zoom"] == 10 and cfg["resort_max_zoom"] == 15
