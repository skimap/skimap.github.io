"""What the page of a ski area shows where nobody has recorded: its runs, as steep as the terrain model says.

    cards/eu/<sha1-10>.json    {"format": 1, "id", "box": [w, s, e, n],
                                "runs": [{"name": or null, "signed": 0..2 or null, "len", "drop": m, "avg", "max": %, "at": the
                                id of its longest piece, "c": the middle of that}]}
    areas.json                 each such area gets "card": the hash, and "runs": how many its page lists

The recorded areas are in resorts.json (tools/resorts.py) instead. The runs and their heights are those of the dashed lines
(tools/europe.py), joined and named as everywhere on the map (tools/rungroups.py). Where some have a name, the nameless
connections between them are left out. The app, the link's page and its picture all say the number that is counted here.
"""
from __future__ import annotations

import hashlib
import json
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from tools.clip_runs import line_between
from tools.europe import estimate
from tools.rungroups import group_runs
from tools.upload_r2 import _delete_keys, _list, _upload

PREFIX = 'cards/eu/'
HASH_HEX = 10  # every phone that opens the search loads them all
MAX_GRADE = 100  # %: as in tools/resorts.py, a higher one is an error of the terrain model


def _feature(r: dict) -> dict:
    return {'properties': {'id': r['id'], 'name': r.get('name'), 'ref': r.get('ref'), 'difficulty': r.get('diff'), 'area': r['area']},
            'geometry': {'coordinates': [p[:2] for p in r['c']]}}


def card(aid: str, runs: list[dict]) -> dict | None:
    """The card of one area from its runs, as tools.europe writes them; None when none has heights."""
    known = {r['id']: (r, e) for r in runs if (e := estimate(r['c']))}
    groups, _ = group_runs([_feature(r) for r, _ in known.values()])
    named = [g for g in groups if g.label]
    rows = []
    for g in named or groups:
        pieces = [known[i] for i in dict.fromkeys(g.pieces)]
        metres = sum(e['len'] for _, e in pieces)
        longest, its = max(pieces, key=lambda p: (p[1]['len'], p[0]['id']))
        heights = [p[2] for r, _ in pieces for p in r['c']]
        top = round(max(e['max'] for _, e in pieces))
        rows.append({'name': g.label, 'signed': g.grade, 'len': metres, 'drop': round(max(heights) - min(heights)),
                     'avg': min(MAX_GRADE, round(sum(e['avg'] * e['len'] for _, e in pieces) / metres)),
                     'max': top if top <= MAX_GRADE else None, 'at': longest['id'],
                     'c': [round(v, 5) for v in line_between(longest['c'], 0, its['len'] / 2)[-1][:2]]})
    if not rows:
        return None
    rows.sort(key=lambda r: (r['name'] or '', r['at']))
    points = [p for r, _ in known.values() for p in r['c']]
    lons, lats = [p[0] for p in points], [p[1] for p in points]
    return {'format': 1, 'id': aid, 'box': [round(v, 5) for v in (min(lons), min(lats), max(lons), max(lats))], 'runs': rows}


def build_cards(runs_jsonl: Path, wanted: set[str], out_dir: Path) -> Path:
    """Writes out_dir/<hash>.json for each wanted area and out_dir/index.json, {area id: [hash, how many runs]}."""
    out_dir.mkdir(parents=True, exist_ok=True)
    by_area = defaultdict(list)
    with open(runs_jsonl, encoding='utf-8') as f:
        for line in f:
            r = json.loads(line)
            if r['area'] in wanted:
                by_area[r['area']].append(r)
    index = {}
    for aid in sorted(by_area):
        doc = card(aid, by_area[aid])
        if doc:
            data = json.dumps(doc, ensure_ascii=False, separators=(',', ':')).encode()
            h = hashlib.sha1(data).hexdigest()[:HASH_HEX]
            (out_dir / f'{h}.json').write_bytes(data)
            index[aid] = [h, len(doc['runs'])]
    out = out_dir / 'index.json'
    out.write_text(json.dumps(index, separators=(',', ':')))
    return out


def mark_cards(areas: list[dict], index: dict) -> None:
    for a in areas:
        if a['id'] in index:
            a['card'], a['runs'] = index[a['id']]


def card_hashes(areas_doc: dict) -> set[str]:
    return {a['card'] for a in areas_doc.get('areas', []) if a.get('card')}


def upload_cards(client, bucket: str, folder: Path, hashes: set[str], workers: int = 16, prefix: str = PREFIX) -> int:
    """Uploads the cards (or, with another prefix, the files of tools/status_match.py) that the bucket does not have yet;
    returns how many."""
    have = set(_list(client, bucket, prefix))
    todo = [h for h in sorted(hashes) if f'{prefix}{h}.json' not in have]
    with ThreadPoolExecutor(workers) as pool:
        list(pool.map(lambda h: _upload(client, bucket, folder / f'{h}.json', f'{prefix}{h}.json', quiet=True), todo))
    return len(todo)


def prune_cards(client, bucket: str, keep: set[str], prefix: str = PREFIX) -> int:
    """Removes the cards that no kept build names; returns how many."""
    doomed = [k for k in _list(client, bucket, prefix) if k.removeprefix(prefix).removesuffix('.json') not in keep]
    _delete_keys(client, bucket, doomed)
    return len(doomed)
