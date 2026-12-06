import math

from tools.tilemath import load_config, resort_bboxes, tile_lat, tile_lon, tiles_for_bbox


def test_tile_corners():
    assert tile_lon(0, 0) == -180
    assert tile_lon(1, 0) == 180
    assert abs(tile_lat(0, 0) - 85.0511) < 1e-3


def _x(lon, z):
    return int((lon + 180) / 360 * 2 ** z)


def _y(lat, z):
    r = math.radians(lat)
    return int((1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * 2 ** z)


def test_tiles_for_bbox_kaprun():
    bbox = (12.60, 47.15, 12.80, 47.28)
    xs = range(_x(12.60, 10), _x(12.80, 10) + 1)
    ys = range(_y(47.28, 10), _y(47.15, 10) + 1)
    assert (min(xs), max(xs), min(ys), max(ys)) == (547, 548, 358, 359)
    assert sorted(tiles_for_bbox(bbox, 10)) == sorted((x, y) for x in xs for y in ys)


def test_resort_bboxes_pad():
    (w, s, e, n), = resort_bboxes({"Kaprun": [47.2, 12.7]}, 12).values()
    width_km = (e - w) * 111.32 * math.cos(math.radians(47.2))
    height_km = (n - s) * 110.57
    assert abs(width_km - 24) < 0.5
    assert abs(height_km - 24) < 0.5


def test_load_config():
    cfg = load_config()
    assert cfg["region_max_zoom"] == 10 and cfg["resort_max_zoom"] == 15
