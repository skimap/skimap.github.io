"""The low edge of every tilted slope section, for the yellow band on the map: `low` in segments.json.

Not part of the surface stage on purpose: that stage's cache covers every module it imports, and a change
here must not compute every area again.
"""
from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np
from shapely import make_valid, transform
from shapely.geometry import LineString, Point, Polygon, shape
from shapely.ops import substring

M_PER_DEG = 111195.0
STEP_M = 5.0      # between two looks from the centre line to both edges
AHEAD_M = 20.0    # the line's direction at a point is taken over this far on both sides
REACH_M = 300.0   # no section reaches further from its centre line
HOOK_M = 30.0     # an end of the line this short that runs against the heading is a hook
SIMPLIFY_M = 2.0


def _without_hooks(xy: np.ndarray, heading: float) -> np.ndarray:
    """The line without the short stretches at its ends that run more than 90 degrees off the heading."""
    ahead = np.diff(xy, axis=0) @ [math.sin(math.radians(heading)), math.cos(math.radians(heading))]
    length = np.hypot(*np.diff(xy, axis=0).T)
    lo, hi = 0, len(ahead)
    while lo < hi and ahead[lo] < 0:
        lo += 1
    while hi > lo and ahead[hi - 1] < 0:
        hi -= 1
    if lo == hi:
        return xy
    if length[:lo].sum() > HOOK_M:
        lo = 0
    if length[hi:].sum() > HOOK_M:
        hi = len(ahead)
    return xy[lo:hi + 1]


def _edge_at(at: np.ndarray, way: np.ndarray, outline: Polygon) -> float | None:
    """Where on the outline's ring one leaves the section from a point in a direction, None from outside it."""
    inside = LineString([at, at + way * REACH_M]).intersection(outline)
    start = Point(at)
    for part in getattr(inside, 'geoms', [inside]):
        if part.geom_type == 'LineString' and part.distance(start) < 0.01:
            return outline.exterior.project(Point(max(part.coords, key=lambda c: start.distance(Point(c)))))
    return None


def low_edge(line, heading: float, tilt: float, outline) -> list[list[float]] | None:
    """The stretch of a section's outline on its low side, [lon, lat] in the direction of travel; tilt > 0 falls
    to the right of travel. None where the centre line does not run inside the outline."""
    lon0, lat0 = line[0]
    scale = np.array([M_PER_DEG * math.cos(math.radians(lat0)), M_PER_DEG])
    centre = LineString(_without_hooks((np.array(line) - (lon0, lat0)) * scale, heading))
    flat = make_valid(transform(outline, lambda c: (c - (lon0, lat0)) * scale))
    parts = [Polygon(p.exterior) for p in getattr(flat, 'geoms', [flat]) if p.geom_type == 'Polygon']
    if not parts:
        return None
    section = max(parts, key=lambda p: p.intersection(centre).length)
    low, high = [], []
    for d in np.linspace(0, centre.length, max(3, int(centre.length / STEP_M) + 1)):
        at, a, b = (np.array(centre.interpolate(v).coords[0])
                    for v in (d, max(d - AHEAD_M, 0), min(d + AHEAD_M, centre.length)))
        ahead = b - a
        if not (size := np.hypot(*ahead)):
            continue
        way = np.array([ahead[1], -ahead[0]]) / size * math.copysign(1, tilt)
        for side, edges in ((way, low), (-way, high)):
            if (e := _edge_at(at, side, section)) is not None:
                edges.append(e)
    if len(low) < 2:
        return None
    # The ring joins the first and the last low point both ways round: the low side is where more low points lie.
    round_ = section.exterior.length
    ahead_m = (low[-1] - low[0]) % round_

    def score(edges):
        return sum(1 if (e - low[0]) % round_ <= ahead_m else -1 for e in edges)

    forward = score(low[1:-1]) >= score(high)
    ring = section.exterior
    if forward:
        a, b = low[0], low[0] + ahead_m
    else:
        a, b = low[-1], low[-1] + round_ - ahead_m
    edge = substring(ring, a, min(b, round_)).coords[:]
    if b > round_:
        edge += substring(ring, 0, b - round_).coords[1:]
    if len(edge) < 2:
        return None
    if not forward:
        edge.reverse()
    out = np.array(LineString(edge).simplify(SIMPLIFY_M).coords) / scale + (lon0, lat0)
    return [[round(float(lon), 5), round(float(lat), 5)] for lon, lat in out]


def add_low_edges(segstats: Path, drawn: Path) -> int:
    """Writes `low` into segments.json for every tilted section that is drawn; returns how many got one."""
    stats = json.loads(segstats.read_text())
    n = 0
    with open(drawn) as f:
        for row in f:
            ft = json.loads(row)
            s = stats.get(ft['properties']['id'])
            if not s or not s.get('tilt') or not s.get('line') or s.get('kind'):
                continue
            if edge := low_edge(s['line'], s['heading'], s['tilt'], shape(ft['geometry'])):
                s['low'] = edge
                n += 1
    segstats.write_text(json.dumps(stats, separators=(',', ':')))
    return n
