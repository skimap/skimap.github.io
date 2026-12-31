"""Lifts that OpenSkiMap gives as downhill runs, to be left out where its runs are read, and the lifts between two
slopes that carry skiers both ways.

A circuit such as the Sellaronda is one OpenStreetMap relation that holds the slopes and the lifts between them, and
OpenSkiMap makes a downhill run of every part of it. For the route planner such a lift was a dead straight slope down.

A run is a lift ride when only relations call it a run (no way of its own is a slope) and every point of it is a point
of a lift. The ride has the lift's own points, so nothing is measured: a slope drawn under a lift has points of its own.
"""

import math

LINK_SLOPE = 0.10  # a chairlift rising less than this for its length joins two slopes: people ride it either way


def links_back(lift) -> bool:
    """True for a chairlift of OpenSkiMap that is marked as running both ways and is nearly level, such as the Arabba Fly
    across the valley. A steep one marked so takes walkers down, seldom skiers."""
    p, c = lift.get('properties') or {}, (lift.get('geometry') or {}).get('coordinates') or []
    if p.get('oneway') is not False or p.get('liftType') != 'chair_lift' or not c or len(c[0]) < 3 or len(c[-1]) < 3 \
            or None in (c[0][2], c[-1][2]):
        return False
    k = math.cos(math.radians(c[0][1]))
    long = sum(math.hypot((b[0] - a[0]) * k, b[1] - a[1]) for a, b in zip(c, c[1:])) * 111_195
    return abs(c[-1][2] - c[0][2]) < LINK_SLOPE * long


def _at(point) -> tuple[float, float]:
    return round(point[0], 6), round(point[1], 6)


class LiftPoints:
    """The points of the lifts fed to it, in use or not, to tell a ride on them from a slope."""

    def __init__(self, lifts=()):
        self._points: set[tuple[float, float]] = set()
        for f in lifts:
            self.add(f)

    def add(self, lift) -> None:
        g = lift.get('geometry') or {}
        c = g.get('coordinates') or []
        for line in {'LineString': [c], 'MultiLineString': c}.get(g.get('type'), []):
            self._points.update(map(_at, line))

    def ride(self, run) -> bool:
        """True for a run of OpenSkiMap that is only a circuit's ride on a lift."""
        g, sources = run.get('geometry') or {}, (run.get('properties') or {}).get('sources') or []
        return (g.get('type') == 'LineString' and bool(sources)
                and all(str(s.get('id')).startswith('relation/') for s in sources)
                and all(_at(p) in self._points for p in g['coordinates']))
