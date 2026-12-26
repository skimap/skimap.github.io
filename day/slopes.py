"""Is a place at a ski lift or on a slope? Told from day/slopes.bin, made of OpenSkiMap's lifts and runs by
tools/day_slopes.py. The TypeScript port (frontend/src/day/slopes.ts) must match it.

The file: one line of JSON, {"format": 1, "cells": {"<lat>_<lon>": [offset, length], ...}}, offsets counted from
the end of that line; then the cells, one per whole degree (named by its floor). A cell holds every lift station
and run within PAD_DEG of it, as unsigned varints (7 bits a byte, low first): the number of stations, each as
(dlat, dlon); the number of runs, each as its number of points and those as (dlat, dlon). A difference is from
the point before it in the cell (the first one from 0, 0), in 1e-5 degrees, zigzag coded.

On one flat map around the place (R = 6371000 m), it is at a lift within AT_LIFT_M of a station, and on a slope within
ON_SLOPE_M of a run's line. Both are small on purpose: a house beside the slope must not count, so the run's
width and the error of a phone's position are all they allow for. A lift's line between its stations does not
count either: it passes over houses.
"""
import json
import math
import sys
from pathlib import Path

AT_LIFT_M = 50.0
ON_SLOPE_M = 25.0
SLOPES_FILE = Path(__file__).with_name("slopes.bin")
M_PER_DEG = 6371000.0 * math.pi / 180.0
UNIT = 1e-5
PAD_DEG = 0.002  # over 50 m of longitude up to 75 degrees north


def cell_of(lat, lon):
    return f"{math.floor(lat)}_{math.floor(lon)}"


def _numbers(data):
    value = shift = 0
    for byte in data:
        value |= (byte & 127) << shift
        if byte & 128:
            shift += 7
        else:
            yield value
            value = shift = 0


def _varint(value):
    out = bytearray()
    while value > 127:
        out.append(value & 127 | 128)
        value >>= 7
    out.append(value)
    return bytes(out)


def encode_cell(stations, runs):
    """stations: [(lat, lon)], runs: [[(lat, lon), ...]], both in whole 1e-5 degrees."""
    out, last = [_varint(len(stations))], [0, 0]

    def point(p):
        for k in (0, 1):
            d = p[k] - last[k]
            out.append(_varint(2 * d if d >= 0 else -2 * d - 1))
            last[k] = p[k]
    for p in stations:
        point(p)
    out.append(_varint(len(runs)))
    for run in runs:
        out.append(_varint(len(run)))
        for p in run:
            point(p)
    return b"".join(out)


def in_cell(data, lat, lon):
    """Is the place at a lift or on a slope of this encoded cell?"""
    numbers = _numbers(data)
    kx = M_PER_DEG * math.cos(math.radians(lat))
    y = x = 0

    def point():
        """The next point, in metres from the place."""
        nonlocal y, x
        d = next(numbers)
        y += d >> 1 if d & 1 == 0 else -(d + 1 >> 1)
        d = next(numbers)
        x += d >> 1 if d & 1 == 0 else -(d + 1 >> 1)
        return (x * UNIT - lon) * kx, (y * UNIT - lat) * M_PER_DEG
    for _ in range(next(numbers)):
        px, py = point()
        if px * px + py * py <= AT_LIFT_M * AT_LIFT_M:
            return True
    for _ in range(next(numbers)):
        ax = ay = None
        for _ in range(next(numbers)):
            bx, by = point()
            if ax is None:
                ax, ay = bx, by
            dx, dy = bx - ax, by - ay
            q = dx * dx + dy * dy
            t = min(1.0, max(0.0, -(ax * dx + ay * dy) / q)) if q > 0 else 0.0
            nx, ny = ax + t * dx, ay + t * dy
            if nx * nx + ny * ny <= ON_SLOPE_M * ON_SLOPE_M:
                return True
            ax, ay = bx, by
    return False


class Slopes:
    """Called with a point (lat, lon, ...): is it at a lift or on a slope?"""

    def __init__(self, data):
        head, _, self._body = data.partition(b"\n")
        self._cells = json.loads(head)["cells"]

    def __call__(self, p):
        at = self._cells.get(cell_of(p[0], p[1]))
        return at is not None and in_cell(self._body[at[0]:at[0] + at[1]], p[0], p[1])


def load_slopes(path=SLOPES_FILE):
    """None when the file is missing or broken: every day then loses both its ends, the safe side."""
    try:
        return Slopes(Path(path).read_bytes())
    except (OSError, ValueError, KeyError, TypeError) as e:
        print(f"slopes: {path} not read ({type(e).__name__}), both ends of every day are cut", file=sys.stderr)
        return None
