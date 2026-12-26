"""Fills in the names that people suggested and the owner approved (day/names.py) for the ski areas that have none
on OpenStreetMap. tools/fetch_day.py writes them to build/day/area_names.json: [{"area", "name", "lat", "lon"}].

A name goes to the area with its id, if that is where the owner was shown it. Most nameless areas have a generated
id, which may change with their slopes: then the nearest nameless area gets the name. One that has a name by now
keeps it.
"""
import json
import math
from pathlib import Path

KM_PER_DEG = 111.2
SAME_ID_KM = 5.0  # an area's point moves when its slopes are redrawn
SAME_PLACE_KM = 1.0


def _km(a: dict, n: dict) -> float:
    return math.hypot((a['lat'] - n['lat']) * KM_PER_DEG,
                      (a['lon'] - n['lon']) * KM_PER_DEG * math.cos(math.radians(n['lat'])))


def name_areas(areas: Path, names: Path) -> int:
    """Writes the approved names into areas.json; returns how many areas got one."""
    wanted = json.loads(names.read_text(encoding='utf-8'))
    doc = json.loads(areas.read_text(encoding='utf-8'))
    ids = {a['id'] for a in doc['areas']}
    nameless = {a['id']: a for a in doc['areas'] if not a.get('name')}
    done = 0

    def give(area: dict, name: str) -> None:
        nonlocal done
        area['name'] = name
        del nameless[area['id']]
        done += 1

    lost = []
    for n in wanted:
        if n['area'] not in ids:
            lost.append(n)
        elif n['area'] in nameless and _km(nameless[n['area']], n) <= SAME_ID_KM:
            give(nameless[n['area']], n['name'])
    for n in lost:  # after all the ids, so that none of them loses its place to a neighbour
        near = min(nameless.values(), key=lambda a: _km(a, n), default=None)
        if near is not None and _km(near, n) <= SAME_PLACE_KM:
            give(near, n['name'])
    if done:
        areas.write_text(json.dumps(doc, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    return done
