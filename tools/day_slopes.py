"""Write day/slopes.bin and its copy for the app, frontend/public/day-slopes.bin: where the lift stations and the
downhill runs are, so that the cleaning of a ski day can tell a lift from a front door (day/slopes.py has the format).

    python -m tools.day_slopes            fresh from OpenSkiMap; about 2 minutes

Run it by hand, once a season. Data: OpenSkiMap (https://openskimap.org), (c) OpenStreetMap contributors, ODbL 1.0.
Only what belongs to a downhill ski area counts, so no city funicular, and no railway: its stations are in villages.
"""
import json
import math
import sys
from collections import defaultdict
from pathlib import Path

from day.slopes import M_PER_DEG, PAD_DEG, UNIT, encode_cell
from tools.fetch_lifts import URL as LIFTS
from tools.fetch_runs import URL as RUNS
from tools.osm_files import env_folder, features
from tools.tracked_areas import operating_downhill

REPO = Path(__file__).resolve().parent.parent
TARGETS = REPO / "day/slopes.bin", REPO / "frontend/public/day-slopes.bin"
AGENT = {"User-Agent": "skimap-day-slopes/1.0"}
TOLERANCE_M = 4.0  # a run's line may be this far off, to save space


def of_ski_area(feature) -> bool:
    areas = (feature.get("properties") or {}).get("skiAreas") or []
    return any("downhill" in ((a.get("properties") or {}).get("activities") or []) for a in areas)


def units(c):
    return round(c[1] / UNIT), round(c[0] / UNIT)


def lift_stations(feature) -> list:
    """Both ends of an operating ski lift and the stations between them."""
    g, p = feature.get("geometry") or {}, feature.get("properties") or {}
    c = g.get("coordinates") or []
    if (g.get("type") != "LineString" or len(c) < 2 or p.get("status") not in (None, "operating")
            or p.get("liftType") == "railway" or not of_ski_area(feature)):
        return []
    between = [s["geometry"]["coordinates"] for s in p.get("stations") or []
               if (s.get("geometry") or {}).get("type") == "Point"]
    return [units(q) for q in (c[0], c[-1], *between)]


def simplified(line, tolerance=TOLERANCE_M):
    """Douglas-Peucker on points in whole 1e-5 degrees."""
    kx = M_PER_DEG * UNIT * math.cos(math.radians(line[0][0] * UNIT))
    pts = [(p[1] * kx, p[0] * M_PER_DEG * UNIT) for p in line]
    keep, todo = {0, len(line) - 1}, [(0, len(line) - 1)]
    while todo:
        a, b = todo.pop()
        (ax, ay), (bx, by) = pts[a], pts[b]
        dx, dy = bx - ax, by - ay
        q = dx * dx + dy * dy
        far, at = tolerance, None
        for i in range(a + 1, b):
            x, y = pts[i][0] - ax, pts[i][1] - ay
            t = min(1.0, max(0.0, (x * dx + y * dy) / q)) if q else 0.0
            d = math.hypot(x - t * dx, y - t * dy)
            if d > far:
                far, at = d, i
        if at is not None:
            keep.add(at)
            todo += [(a, at), (at, b)]
    return [line[i] for i in sorted(keep)]


def cells_of(points):
    """The cells within PAD_DEG of the points' box."""
    lats, lons = [p[0] * UNIT for p in points], [p[1] * UNIT for p in points]
    for lat in range(math.floor(min(lats) - PAD_DEG), math.floor(max(lats) + PAD_DEG) + 1):
        for lon in range(math.floor(min(lons) - PAD_DEG), math.floor(max(lons) + PAD_DEG) + 1):
            yield lat, lon


def slopes_file(lifts, runs) -> bytes:
    cells = defaultdict(lambda: (set(), set()))
    for f in lifts:
        for p in lift_stations(f):
            for cell in cells_of([p]):
                cells[cell][0].add(p)
    for f in runs:
        if operating_downhill(f) and of_ski_area(f):
            line = tuple(simplified([units(c) for c in f["geometry"]["coordinates"]]))
            for cell in cells_of(line):
                cells[cell][1].add(line)
    index, body, at = {}, [], 0
    for (lat, lon), (stations, lines) in sorted(cells.items()):
        data = encode_cell(sorted(stations), sorted(lines))
        index[f"{lat}_{lon}"] = [at, len(data)]
        body.append(data)
        at += len(data)
    return json.dumps({"format": 1, "cells": index}, separators=(",", ":")).encode() + b"\n" + b"".join(body)


def main() -> int:
    data = slopes_file(features(LIFTS, env_folder(), AGENT), features(RUNS, env_folder(), AGENT))
    if len(data) < 1_000_000:
        sys.exit(f"Aborting: only {len(data)} bytes (upstream format or filter mismatch)")
    for target in TARGETS:
        target.write_bytes(data)
    print(f"wrote {len(data)} bytes to {' and '.join(str(t.relative_to(REPO)) for t in TARGETS)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
