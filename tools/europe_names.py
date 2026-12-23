"""The `names` layer of europe.pmtiles: every named run and lift, whole, whether tracked or not.
Pieces that touch and carry the same kind, name, difficulty and ski area become one line, so a name is
written once along it and not once a piece."""
from __future__ import annotations

import re

from shapely.geometry import MultiLineString
from shapely.ops import linemerge

MINZOOM = {'run': 14, 'lift': 13}


def _merged(pieces: list[list[tuple]]):
    """(line, index of its first piece) for the pieces joined end to end where they touch."""
    owner: dict[frozenset, int] = {}
    for i, line in enumerate(pieces):
        for edge in zip(line, line[1:]):
            owner.setdefault(frozenset(edge), i)
    if len(pieces) == 1:
        yield pieces[0], 0
        return
    joined = linemerge(MultiLineString(pieces))
    for line in getattr(joined, 'geoms', [joined]):
        coords = [tuple(p) for p in line.coords]
        yield coords, min(owner[frozenset(edge)] for edge in zip(coords, coords[1:]))


def _first_name(text: str | None) -> str | None:
    """The first of the names joined by commas or semicolons, or None."""
    return next((part.strip() for part in re.split('[,;]', text or '') if part.strip()), None)


def name_features(runs: list[dict], lifts: list[dict]) -> list[dict]:
    """GeoJSON features, each with its tippecanoe minzoom. runs and lifts are as tools.europe keeps them
    (runs {id, name, ref, diff, area, c}, lifts {id, name, ref, areas, c}); unnamed and unnumbered ones
    are left out. Of several names in one string only the first is written."""
    groups: dict[tuple, list] = {}
    for kind, items in (('run', runs), ('lift', lifts)):
        for r in items:
            name = _first_name(r.get('name')) or _first_name(r.get('ref'))
            line = [(p[0], p[1]) for p in r['c']]
            line = [p for i, p in enumerate(line) if i == 0 or p != line[i - 1]]
            if not name or len(line) < 2:
                continue
            area = r.get('area') or next(iter(r.get('areas') or []), None)
            groups.setdefault((kind, name, r.get('diff'), area), []).append((r['id'], line))
    out = []
    for (kind, name, diff, _), members in groups.items():
        for line, first in _merged([line for _, line in members]):
            props = {'kind': kind, 'name': name, 'id': members[first][0]}
            if diff:
                props['diff'] = diff
            out.append({'type': 'Feature', 'tippecanoe': {'minzoom': MINZOOM[kind]}, 'properties': props,
                        'geometry': {'type': 'LineString', 'coordinates': [list(p) for p in line]}})
    return out
