"""Web-mercator tile math and the shared tile build config."""
import json
import math
from pathlib import Path
from typing import Iterator

CONFIG_PATH = Path(__file__).with_name('tiles_config.json')


def tile_lon(x: int, z: int) -> float:
    return x / 2 ** z * 360.0 - 180.0


def tile_lat(y: int, z: int) -> float:
    return math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / 2 ** z))))


def _tile_x(lon: float, z: int) -> int:
    return min(2 ** z - 1, max(0, int((lon + 180.0) / 360.0 * 2 ** z)))


def _tile_y(lat: float, z: int) -> int:
    lat = max(-85.05112878, min(85.05112878, lat))
    r = math.radians(lat)
    y = (1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * 2 ** z
    return min(2 ** z - 1, max(0, int(y)))


def tiles_for_bbox(bbox: tuple[float, float, float, float], z: int) -> Iterator[tuple[int, int]]:
    """Every (x, y) tile at zoom z touching bbox = (min_lon, min_lat, max_lon, max_lat)."""
    w, s, e, n = bbox
    for x in range(_tile_x(w, z), _tile_x(e, z) + 1):
        for y in range(_tile_y(n, z), _tile_y(s, z) + 1):
            yield x, y


def resort_bboxes(ski_areas: dict[str, list[float]], pad_km: float) -> dict[str, tuple]:
    """A (min_lon, min_lat, max_lon, max_lat) box pad_km around each [lat, lon] centre."""
    out = {}
    for name, (lat, lon) in ski_areas.items():
        dlat = pad_km / 110.57
        dlon = pad_km / (111.32 * math.cos(math.radians(lat)))
        out[name] = (lon - dlon, lat - dlat, lon + dlon, lat + dlat)
    return out


def load_config() -> dict:
    return json.loads(CONFIG_PATH.read_text())
