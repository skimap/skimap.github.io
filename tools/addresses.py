"""The address of every European ski area, /t/<address>, which stays the same once it was given: links to it are in chats.

The bucket keeps them all in t/addresses.json, {address: [area id, lon, lat]}, also those whose area is gone. OpenSkiMap
makes the id of an area without a name from what is in it, so such an area can come back under another id: it then gets
its old address back, known by the place. A name that an area gets later does not change its address.
"""
from __future__ import annotations

import math

from tools.rungroups import M_PER_DEG
from tools.resorts import SHORT, _slug

ADDRESSES = 't/addresses.json'  # in the bucket
SAME_KM, SAME_PLACE_KM = 3, 0.3
LONGEST = 60
NOTHING = 'terep'  # what _slug makes of a name without a Latin letter


def base_address(area: dict) -> str:
    """What the address would be if no other area had it."""
    base = _slug(area['name'])[:LONGEST].strip('-') if area.get('name') else NOTHING
    if base != NOTHING:
        return base
    near = (_slug(name) for _, *names in area.get('towns') or [] for name in names)  # the nearest town first
    town = next((n for n in near if n != NOTHING), None)
    return f'{NOTHING}-{town}'[:LONGEST].strip('-') if town else NOTHING


def _km(a: dict, at: list) -> float:
    return math.hypot((a['lon'] - at[0]) * math.cos(math.radians(a['lat'])), a['lat'] - at[1]) * M_PER_DEG / 1000


def seed(known: dict, resorts: list[dict]) -> dict:
    """`known` with the addresses that the recorded areas (resorts.json) had before the list was kept."""
    first = {r['slug']: [r['id'], round((r['box'][0] + r['box'][2]) / 2, 5), round((r['box'][1] + r['box'][3]) / 2, 5)] for r in resorts}
    return {**first, **known}


def assign(known: dict, areas: list[dict]) -> tuple[dict[str, str], dict]:
    """({area id: address}, the list to keep) for the areas of areas.json, `known` being the kept list."""
    now = {a['id'] for a in areas}
    out = {row[0]: address for address, row in known.items() if row[0] in now}
    kept = dict(known)
    gone = {address: row for address, row in known.items() if row[0] not in now}
    # the short names of tools/resorts.py are addresses too
    taken = set(known) | set(SHORT.values())
    for a in sorted(areas, key=lambda a: a['id']):
        if a['id'] not in out:
            base = base_address(a)
            back = [(_km(a, row[1:]), address) for address, row in gone.items()]
            back = [(km, address) for km, address in back
                    if km <= SAME_PLACE_KM or km <= SAME_KM and address.rstrip('0123456789').rstrip('-') == base]
            if back:
                address = min(back)[1]
                del gone[address]
            else:
                address, k = base, 1
                while address in taken:
                    k += 1
                    address = f'{base}-{k}'
            taken.add(address)
            out[a['id']] = address
        kept[out[a['id']]] = [a['id'], a['lon'], a['lat']]
    return out, kept
