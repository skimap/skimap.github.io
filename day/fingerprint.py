"""A fingerprint of a cleaned day, to tell whether the same day is already on the map.

Three things are kept (the store keeps them only as HMACs): the sha256 of the uploaded file, the
five-minute slot of the day's first ski point, and the set of about-100 m grid cells its points
touch. The same day exported again, or from another app, has other bytes but the same slot (give
or take one) and nearly the same cells.
"""
import hashlib
import math
from typing import NamedTuple

SLOT_S = 300
CELL_LAT = 0.001  # about 111 m
CELL_LON = 0.0015  # about 110 m at ski latitudes


class Fingerprint(NamedTuple):
    file: str
    slot: int
    cells: frozenset


def fingerprint(original: bytes, result: dict) -> Fingerprint:
    cells = frozenset(
        f"{math.floor(p[0] / CELL_LAT)}:{math.floor(p[1] / CELL_LON)}"
        for part in result["parts"] for p in part["points"])
    return Fingerprint(hashlib.sha256(original).hexdigest(), int(result["start"]) // SLOT_S, cells)
