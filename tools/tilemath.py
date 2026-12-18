"""Web-mercator tile math and the shared tile build config."""
import json
import math
from pathlib import Path

CONFIG_PATH = Path(__file__).with_name('tiles_config.json')


def tile_lon(x: int, z: int) -> float:
    return x / 2 ** z * 360.0 - 180.0


def tile_lat(y: int, z: int) -> float:
    return math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / 2 ** z))))


def tile_of(lon: float, lat: float, z: int) -> tuple[int, int]:
    """The zoom-z tile (x, y) holding the point, clamped to the world."""
    n = 2 ** z
    lat = max(-85.0511, min(85.0511, lat))
    x = int((lon + 180.0) / 360.0 * n)
    y = int((1.0 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2.0 * n)
    return min(n - 1, max(0, x)), min(n - 1, max(0, y))


def load_config() -> dict:
    return json.loads(CONFIG_PATH.read_text())
