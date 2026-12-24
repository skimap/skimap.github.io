"""resorts.json: what the page of every recorded ski area shows, from the slope sections of the map.

    {"format": 1, "resorts": [{
        "id", "slug", "name", "country"?, "box": [w, s, e, n],
        "recordings": tracks with a descent there, "last"?: the latest winter (the year it ends in),
        "marked": how many marked runs the ski area has,
        "runs": [{"name", "signed": 0..2 or null, "len", "avg", "max",     metres, %, %
                  "sections", "steeper": how many of them are steeper than marked (not judged on few
                  recordings, as on the slope cards),
                  "rec": tracks, "rough"?: true,
                  "at": the id of its steepest section, "c": where that is}]}]}

A section belongs to the ski area of the nearest official run of its name, and a run to its smallest ski area
(tools/tracked_areas.py), so a pass such as Ski amadé shows as its resorts. Links, flat areas and climbs are no slopes.
"""
from __future__ import annotations

import json
import math
import re
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np

from tools.rungroups import M_PER_DEG, group_runs

NEAR_M = 150      # a section's middle is at most this far from the line of its run
PAD_M = 500
PLAIN = str.maketrans({'ø': 'o', 'đ': 'd', 'ð': 'd', 'ł': 'l', 'ß': 'ss', 'æ': 'ae', 'œ': 'oe'})


def _slug(name: str) -> str:
    """The first of the names ("Val Gardena, Gröden, Gherdëina") in plain letters."""
    plain = unicodedata.normalize('NFD', name.split(',')[0].lower().translate(PLAIN))
    plain = ''.join(c for c in plain if not unicodedata.combining(c))
    return re.sub(r'[^a-z0-9]+', '-', plain).strip('-') or 'terep'


def slugs(areas: dict[str, tuple[str, str | None]]) -> dict[str, str]:
    """{area id: slug} for {area id: (name, country)}; equal ones are numbered in the order of the ids."""
    out, given = {}, set()
    for aid in sorted(areas):
        base = _slug(areas[aid][0])
        slug, k = base, 1
        while slug in given:
            k += 1
            slug = f'{base}-{k}'
        given.add(slug)
        out[aid] = slug
    return out


def _distance(lonlat, coords) -> float:
    """Metres from a point to a line."""
    k = np.array([math.cos(math.radians(lonlat[1])) * M_PER_DEG, M_PER_DEG])
    p = (np.asarray([c[:2] for c in coords], float) - np.asarray(lonlat, float)) * k
    if len(p) == 1:
        return float(np.hypot(*p[0]))
    a, d = p[:-1], np.diff(p, axis=0)
    t = np.clip(-(a * d).sum(axis=1) / np.maximum((d * d).sum(axis=1), 1e-9), 0, 1)
    return float(np.hypot(*(a + d * t[:, None]).T).min())


def _run(name: str, sections: list[tuple[str, dict]], tracks) -> dict:
    even = [x for x in sections if not x[1].get('rough')]
    used = even or sections
    metres = sum(s['len'] for _, s in used)
    signed = Counter()
    for _, s in sections:
        signed[s.get('signed')] += s['len']
    at, steepest = max(used, key=lambda x: (x[1]['max'], x[0]))
    return {'name': name, 'signed': max(signed, key=lambda g: (signed[g], g is not None, g or 0)),
            'len': round(sum(s['len'] for _, s in sections)), 'avg': round(sum(s['avg'] * s['len'] for _, s in used) / metres),
            'max': round(steepest['max']), 'sections': len(sections),
            'steeper': sum(s.get('verdict') == 'steeper' for _, s in even), 'rec': len(tracks),
            **({} if even else {'rough': True}), 'at': at, 'c': steepest['c']}


def build_resorts(segstats: Path, runs: Path, descents: Path, tracked: Path, areas: Path, out: Path) -> Path:
    def read(path: Path):
        return json.loads(Path(path).read_text(encoding='utf-8'))

    known = read(tracked)
    own = {rid: aid for rid, aid in known.get('own', {}).items() if aid in known['areas']}
    features = read(runs)['features']
    groups, piece_groups = group_runs(features)
    marked = defaultdict(set)     # area id -> labels of its marked runs
    pieces = defaultdict(list)    # label -> [(area id, line)]
    for f in features:
        rid = f['properties'].get('id')
        for g in piece_groups.get(rid, []):
            label = groups[g].label
            if label:
                pieces[label].append((own.get(rid), f['geometry']['coordinates']))
                if rid in own:
                    marked[own[rid]].add(label)

    found = defaultdict(lambda: defaultdict(list))  # area id -> run -> its sections
    for sid, s in read(segstats).items():
        if not s.get('run') or s.get('kind') or s.get('up') or s.get('avg') is None or s.get('max') is None or not s.get('len'):
            continue
        near = min(((_distance(s['c'], line), aid or '') for aid, line in pieces.get(s['run'], [])), default=None)
        if near and near[0] <= NEAR_M and near[1]:
            found[near[1]][s['run']].append((sid, s))

    rows = {d['id']: d for d in read(descents)}
    country = {a['id']: a.get('country') for a in read(areas)['areas']}
    slug = slugs({aid: (known['areas'][aid].get('name') or '', country.get(aid)) for aid in found})
    resorts = []
    for aid in sorted(found, key=lambda a: slug[a]):
        def tracks(sections):
            return {rows[i]['file'] for _, s in sections for i in s.get('d') or [] if i in rows}

        every = [x for sections in found[aid].values() for x in sections]
        lons, lats = [s['c'][0] for _, s in every], [s['c'][1] for _, s in every]
        dy = PAD_M / M_PER_DEG
        dx = dy / math.cos(math.radians(lats[0]))
        last = max((rows[i].get('season') or 0 for _, s in every for i in s.get('d') or [] if i in rows), default=0)
        resorts.append({
            'id': aid, 'slug': slug[aid], 'name': known['areas'][aid].get('name') or slug[aid],
            **({'country': country[aid]} if country.get(aid) else {}),
            'box': [round(v, 5) for v in (min(lons) - dx, min(lats) - dy, max(lons) + dx, max(lats) + dy)],
            'recordings': len(tracks(every)), **({'last': last} if last else {}), 'marked': len(marked[aid]),
            'runs': [_run(name, sections, tracks(sections)) for name, sections in sorted(found[aid].items())]})
    out.write_text(json.dumps({'format': 1, 'resorts': resorts}, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    return out
