"""resorts.json: what the page of every recorded ski area shows, from the slope sections of the map.

    {"format": 1, "resorts": [{
        "id", "slug", "short"?: a shorter name for its address, "name", "country"?, "box": [w, s, e, n],
        "recordings": tracks with a descent there, "last"?: the latest winter (the year it ends in),
        "marked": how many runs the ski area has that are marked with a colour or recorded,
        "runs": [{"name", "signed": 0..2 or null, "len", "avg", "max",     metres, %, % (max null: not believable)
                  "sections", "steeper": how many of them are steeper than marked (not judged on few
                  recordings, as on the slope cards),
                  "rec": tracks, "rough"?: true,
                  "at": the id of its steepest section, "c": where that is}],
        "missing": [{"name", "signed", "c": the middle of its unrecorded part}]   marked runs that nobody has recorded
        "beside": [0..2]     the colours of the other marked runs: recorded, under the name of a run beside them
        "pass": true         instead of these two: a lift pass, most of its runs belong to its resorts
    }]}

A section belongs to the ski area of the nearest official run of its name, and a run to its smallest ski area
(tools/tracked_areas.py), so a pass such as Ski amadé shows as its resorts. Links, flat areas and climbs are no slopes.

A marked run counts as missing when it has no section of its own and less than half of its line is under the drawn
slopes (tools/clip_runs.py): a recording may carry the name of the run beside it. Without the drawn slopes no run is
called missing.
"""
from __future__ import annotations

import json
import math
import re
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np

from tools.clip_runs import Cover, line_between
from tools.rungroups import M_PER_DEG, group_runs

NEAR_M = 150      # a section's middle is at most this far from the line of its run
PAD_M = 500
RECORDED_SHARE = 0.5
MAX_GRADE = 100   # %: nothing marked is steeper, so a higher number is a phone's error
NOISY_TIMES, FEW_TRACKS = 3, 3  # a maximum this many times the average, on no more tracks than this, is one too
PLAIN = str.maketrans({'ø': 'o', 'đ': 'd', 'ð': 'd', 'ł': 'l', 'ß': 'ss', 'æ': 'ae', 'œ': 'oe'})


def _slug(name: str) -> str:
    """The first of the names ("Val Gardena, Gröden, Gherdëina") in plain letters."""
    plain = unicodedata.normalize('NFD', name.split(',')[0].lower().translate(PLAIN))
    plain = ''.join(c for c in plain if not unicodedata.combining(c))
    return re.sub(r'[^a-z0-9]+', '-', plain).strip('-') or 'terep'


# For the addresses of areas with a long name: what skiers call them.
SHORT = {
    'belvedere-col-rodella-passo-pordoi': 'belvedere', 'grossarltal-dorfgastein': 'grossarl',
    'grossglockner-heiligenblut': 'heiligenblut', 'hintertuxer-gletscher': 'hintertux', 'jasna-low-tatras': 'jasna',
    'kaprun-kitzsteinhorn-maiskogel': 'kitzsteinhorn', 'monichkirchen-mariensee': 'monichkirchen',
    'park-snow-donovaly': 'donovaly', 'schmittenhohe-zell-am-see': 'schmittenhohe',
    'shuttleberg-flachauwinkl-kleinarl': 'shuttleberg', 'silvretta-arena-ischgl-samnaun': 'ischgl',
    'sipark-matraszentistvan': 'matraszentistvan', 'skicircus-saalbach-hinterglemm-leogang-fieberbrunn': 'saalbach',
    'skigebiet-garmisch-classic': 'garmisch', 'skiwelt-wilder-kaiser-brixental': 'skiwelt',
    'stacja-narciarska-kotelnica-bialczanska': 'bialka', 'stuhleck-semmering': 'stuhleck',
    'zauchensee-flachauwinkl': 'zauchensee',
}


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


def _plausible(s: dict) -> bool:
    """Is the section's maximum more than GPS noise? A few recordings make a spike of any height."""
    return s['max'] <= MAX_GRADE and (s['max'] <= NOISY_TIMES * s['avg'] or len(s.get('d') or []) > FEW_TRACKS)


def _run(name: str, sections: list[tuple[str, dict]], tracks) -> dict:
    even = [x for x in sections if not x[1].get('rough')]
    used = even or sections
    # with no believable maximum at all the page shows none
    at, steepest = max(used, key=lambda x: (_plausible(x[1]), x[1]['max'], x[0]))
    top = {'max': round(steepest['max'])} if _plausible(steepest) else {'max': None}
    metres = sum(s['len'] for _, s in used)
    signed = Counter()
    for _, s in sections:
        signed[s.get('signed')] += s['len']
    return {'name': name, 'signed': max(signed, key=lambda g: (signed[g], g is not None, g or 0)),
            'len': round(sum(s['len'] for _, s in sections)), 'avg': round(sum(s['avg'] * s['len'] for _, s in used) / metres),
            **top, 'sections': len(sections),
            'steeper': sum(s.get('verdict') == 'steeper' for _, s in even), 'rec': len(tracks),
            **({} if even else {'rough': True}), 'at': at, 'c': steepest['c']}


def _unrecorded(lines: list, cover: Cover) -> list | None:
    """The middle of the run's longest stretch that is not under the drawn slopes; None when at least half of the run is."""
    parts = [p for line in lines for p in cover.split(line)]
    known = sum(p.end - p.start for p in parts if p.seg)
    if known >= RECORDED_SHARE * sum(p.end - p.start for p in parts):
        return None
    longest = max((p for p in parts if not p.seg), key=lambda p: p.end - p.start)
    return [round(v, 5) for v in line_between(longest.coords, 0, (longest.end - longest.start) / 2)[-1]]


def _by_number(name: str) -> list:
    """Sorts "9 · Alm" before "10 · Zirbe"."""
    return [(0, int(p), '') if p.isdigit() else (1, 0, p.lower()) for p in re.split(r'(\d+)', name) if p]


def _addresses(areas: dict[str, tuple[str, str | None]], given: dict[str, str]) -> dict[str, str]:
    """The addresses that the areas already have (tools/addresses.py); one without gets its own, which no other has."""
    taken = set(given.values())
    return {aid: given.get(aid) or (slug if slug not in taken else f'{slug}-{aid[:6]}') for aid, slug in slugs(areas).items()}


def build_resorts(segstats: Path, runs: Path, descents: Path, tracked: Path, areas: Path, out: Path,
                  drawn: Path | None = None, given: dict[str, str] | None = None, ids: Path | None = None) -> Path:
    """`given`: {area id: its address}, of every European area. `ids`: gets {area id: {name of a run of its page: [the ids of
    its lines]}}, which tools/status_match.py ties to the reported slopes."""
    given = given or {}

    def read(path: Path):
        return json.loads(Path(path).read_text(encoding='utf-8'))

    known = read(tracked)
    own = {rid: aid for rid, aid in known.get('own', {}).items() if aid in known['areas']}
    features = read(runs)['features']
    groups, piece_groups = group_runs(features)
    marked = defaultdict(dict)    # area id -> label of a marked run -> its colour
    pieces = defaultdict(list)    # label -> [(area id, line)]
    lines_of = defaultdict(lambda: defaultdict(list))  # area id -> label -> the ids of its lines
    for f in features:
        rid = f['properties'].get('id')
        for g in piece_groups.get(rid, []):
            label = groups[g].label
            if label:
                pieces[label].append((own.get(rid), f['geometry']['coordinates']))
                if rid in own:
                    lines_of[own[rid]][label].append(rid)
                    marked[own[rid]].setdefault(label, groups[g].grade)

    found = defaultdict(lambda: defaultdict(list))  # area id -> run -> its sections
    for sid, s in read(segstats).items():
        if not s.get('run') or s.get('kind') or s.get('up') or s.get('avg') is None or s.get('max') is None or not s.get('len') or s['avg'] > MAX_GRADE:
            continue
        near = min(((_distance(s['c'], line), aid or '') for aid, line in pieces.get(s['run'], [])), default=None)
        if near and near[0] <= NEAR_M and near[1]:
            found[near[1]][s['run']].append((sid, s))

    rows = {d['id']: d for d in read(descents)}
    owned = Counter(own.values())
    country = {a['id']: a.get('country') for a in read(areas)['areas']}
    slug = _addresses({aid: (known['areas'][aid].get('name') or '', country.get(aid)) for aid in found}, given)
    taken = {*slug.values(), *given.values()}
    cover = Cover([json.loads(row) for row in Path(drawn).read_text(encoding='utf-8').splitlines() if row]) if drawn else None
    resorts = []
    for aid in sorted(found, key=lambda a: slug[a]):
        def tracks(sections):
            return {rows[i]['file'] for _, s in sections for i in s.get('d') or [] if i in rows}

        runs_of = {n: grade for n, grade in marked[aid].items() if grade is not None or n in found[aid]}
        # a lift pass over many ski areas: its runs are on their pages, and what is left says nothing about the whole
        many = 2 * owned[aid] < known.get('runs', {}).get(aid, 0)
        rest = {'pass': True} if many else {}
        if cover and not many:
            left = [(n, grade, _unrecorded([line for a, line in pieces[n] if a == aid], cover))
                    for n, grade in sorted(runs_of.items(), key=lambda m: _by_number(m[0])) if n not in found[aid]]
            rest = {'missing': [{'name': n, 'signed': grade, 'c': c} for n, grade, c in left if c],
                    'beside': sorted(grade for _, grade, c in left if not c)}

        every = [x for sections in found[aid].values() for x in sections]
        lons, lats = [s['c'][0] for _, s in every], [s['c'][1] for _, s in every]
        dy = PAD_M / M_PER_DEG
        dx = dy / math.cos(math.radians(lats[0]))
        last = max((rows[i].get('season') or 0 for _, s in every for i in s.get('d') or [] if i in rows), default=0)
        resorts.append({
            'id': aid, 'slug': slug[aid],
            **({'short': SHORT[slug[aid]]} if SHORT.get(slug[aid], slug[aid]) not in taken else {}),
            'name': known['areas'][aid].get('name') or slug[aid],
            **({'country': country[aid]} if country.get(aid) else {}),
            'box': [round(v, 5) for v in (min(lons) - dx, min(lats) - dy, max(lons) + dx, max(lats) + dy)],
            'recordings': len(tracks(every)), **({'last': last} if last else {}), 'marked': len(runs_of),
            'runs': [_run(name, sections, tracks(sections)) for name, sections in sorted(found[aid].items())],
            **rest})
    out.write_text(json.dumps({'format': 1, 'resorts': resorts}, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    if ids:
        ids.write_text(json.dumps({r['id']: {x['name']: lines_of[r['id']][x['name']] for x in [*r['runs'], *r.get('missing', [])]
                                             if x['name'] in lines_of[r['id']]} for r in resorts}, ensure_ascii=False), encoding='utf-8')
    return out
