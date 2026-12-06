"""Web-mercator tile math and the shared tile build config."""
import json
import math
from pathlib import Path

CONFIG_PATH = Path(__file__).with_name('tiles_config.json')


def tile_lon(x: int, z: int) -> float:
    return x / 2 ** z * 360.0 - 180.0


def tile_lat(y: int, z: int) -> float:
    return math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / 2 ** z))))


def load_config() -> dict:
    return json.loads(CONFIG_PATH.read_text())
