"""Guess which ski resort a track was recorded at, from its lat/lon only."""
import json
import math
import sys
from pathlib import Path
from typing import Iterable, Sequence

RESORT_KM = 5.0
RESORTS_FILE = Path(__file__).with_name("resorts.json")
SAMPLE_MAX = 500
BOX_DEG = 0.1


def load_resorts(path: Path = RESORTS_FILE) -> list[tuple[str, float, float]]:
    try:
        rows = json.loads(Path(path).read_text(encoding="utf-8"))
    except FileNotFoundError:
        print(f"resorts: {path} not found, no resort guesses", file=sys.stderr)
        return []
    return [(r[0], float(r[1]), float(r[2])) for r in rows]


def centroid(points: Iterable[Sequence[float]]) -> tuple[float, float] | None:
    """Mean (lat, lon) of at most SAMPLE_MAX evenly spaced points (both ends included)."""
    pts = points if isinstance(points, (list, tuple)) else list(points)
    n = len(pts)
    if n == 0:
        return None
    if n > SAMPLE_MAX:
        pts = [pts[round(k * (n - 1) / (SAMPLE_MAX - 1))] for k in range(SAMPLE_MAX)]
        n = SAMPLE_MAX
    return math.fsum(p[0] for p in pts) / n, math.fsum(p[1] for p in pts) / n


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = (math.sin((p2 - p1) / 2) ** 2
         + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2)
    return 6371.0088 * 2 * math.asin(min(1.0, math.sqrt(a)))


def guess_resort(points, resorts, km: float = RESORT_KM) -> str | None:
    c = centroid(points)
    if c is None:
        return None
    lat, lon = c
    best, best_d = None, km
    for name, rlat, rlon in resorts:
        if abs(rlat - lat) > BOX_DEG or abs(rlon - lon) > BOX_DEG:
            continue
        d = _haversine_km(lat, lon, rlat, rlon)
        if d <= best_d and (best is None or d < best_d):
            best, best_d = name, d
    return best


def bbox_of(pieces: list[list[Sequence[float]]]) -> list[float] | None:
    pts = [p for piece in pieces for p in piece]
    if not pts:
        return None
    lats, lons = [p[0] for p in pts], [p[1] for p in pts]
    return [round(min(lons), 5), round(min(lats), 5), round(max(lons), 5), round(max(lats), 5)]
