"""A fingerprint of a cleaned day, to tell whether the same recording is already on the map.

Two things are kept (the store keeps them only as HMACs): the sha256 of the uploaded file, and
time-place keys: for every 10 s of the recording, the ~10 m grid cell of its first point. The same
recording exported again, or from another app, has other bytes but the same times and (give or
take rounding) the same places. Two people skiing the same runs together do not: they are almost
never in the same 10 m cell in the same 10 s.
"""
import hashlib
import math
from typing import NamedTuple

BUCKET_S = 10
CELL_LAT = 0.00009  # about 10 m
CELL_LON = 0.00013  # about 10 m at ski latitudes


class Fingerprint(NamedTuple):
    file: str
    tp: frozenset


def fingerprint(original: bytes, result: dict) -> Fingerprint:
    parts = result["parts"]
    starts = result.get("starts") or [result["start"]] * len(parts)
    keys = {}
    for part, start in zip(parts, starts):
        for lat, lon, _ele, t in part["points"]:
            bucket = int(start + t) // BUCKET_S
            keys.setdefault(bucket, f"{bucket}:{math.floor(lat / CELL_LAT)}:{math.floor(lon / CELL_LON)}")
    return Fingerprint(hashlib.sha256(original).hexdigest(), frozenset(keys.values()))
