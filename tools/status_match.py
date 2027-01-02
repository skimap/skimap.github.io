"""Ties the lifts and slopes that LiftRadar reports on (tools/status_names.py) to their lines on the map.

    status/<sha1-10>.json    {"format": 1, "resorts": [{"key": "at/hintertux", "name", "site": its website or "",
                              "lifts": {name: [the first ID_HEX letters of each line's id, ...]}, "slopes": the same,
                              "spots": {name of a lift: where its line begins, [lon, lat]},
                              "hours": {name of a lift: [first day, last day, opens, closes]},
                              "runs": {name of a slope: [what resorts.json calls it, ...]}, in a recorded area}]}
    areas.json               each area with a resort gets "status": the hash

A name is LiftRadar's own, as the live server hands it out with the status (live/status.py). What is found belongs to it
by its measures: LiftRadar took the length and the two end heights from the same map. A name alone never decides, because
a wrong mark on the map is worse than none. An area holds the resorts that have half of their lifts in it, or half of its.
"""
from __future__ import annotations

import hashlib
import json
import math
import re
from collections import Counter, defaultdict
from collections.abc import Iterable, Iterator
from pathlib import Path
from typing import NamedTuple

from tools.status_names import Resort, Thing, fold

PREFIX = 'status/'
ID_HEX = 10    # of 40: the app finds the lines by these
HASH_HEX = 10
END_M, LENGTH_M = 1, 15          # LiftRadar rounds the heights to 1 m and the length to 10 m
NAMED_END_M, NAMED_LENGTH = 15, 0.1  # with the same name: the line was edited since the list was made
MAX_IN_AREA = 6
CELL = 0.5     # degrees: a resort's lines are in its own cell or in one beside it


class Line(NamedTuple):
    """One line of the map, or the pieces of one slope together."""
    ids: frozenset[str]
    areas: frozenset[str]
    length: float
    lo: float
    hi: float
    names: frozenset[str]  # folded names and numbers
    at: tuple[float, ...] | None = None  # where a lift begins


def _tokens(text: str | None) -> list[str]:
    whole = (text or '').strip()
    return list(dict.fromkeys(t for t in [whole, *(p.strip() for p in re.split('[;,]', whole))] if t))


def _together(parts: list[Line], names: Iterable[str]) -> Line:
    return Line(frozenset().union(*(p.ids for p in parts)), frozenset().union(*(p.areas for p in parts)), sum(p.length for p in parts),
                min(p.lo for p in parts), max(p.hi for p in parts), frozenset(names))


def lift_lines(rows: Iterable[dict]) -> Iterator[tuple[tuple[int, int], Line]]:
    """(cell, line) for each row of eu_lift_marks.jsonl."""
    for r in rows:
        names = frozenset(fold(t) for t in [*_tokens(r['name']), *_tokens(r.get('ref'))]) - {''}
        yield _cell(*r['at']), Line(frozenset([r['id']]), frozenset(r['areas']), r['len'], r['lo'], r['hi'], names, tuple(r['at']))


def slope_lines(rows: Iterable[dict]) -> Iterator[tuple[tuple[int, int], Line]]:
    """(cell, line) for each run of eu_route_runs.jsonl, and for the runs of one area that share a name or a number."""
    from tools.europe import length_3d
    shared: dict[tuple, list] = defaultdict(list)
    for r in rows:
        heights = [p[2] for p in r['c'] if len(p) > 2 and p[2] is not None]
        if not heights:
            continue
        tokens = [*_tokens(r.get('name')), *_tokens(r.get('ref'))]
        cell = _cell(*r['c'][0][:2])
        line = Line(frozenset([r['id']]), frozenset([r['area']]), length_3d(r['c']), min(heights), max(heights),
                    frozenset(map(fold, tokens)) - {''})
        yield cell, line
        for t in tokens:
            shared[r['area'], t.lower()].append((cell, line))
    for (_, token), parts in shared.items():
        if len(parts) > 1:
            yield parts[0][0], _together([p for _, p in parts], {fold(token)} - {''})


def _cell(lon: float, lat: float) -> tuple[int, int]:
    return int(lon // CELL), int(lat // CELL)


def _called(line: Line, name: str) -> bool:
    """Is the line called so on the map? A slope may be "9 Olperer" in one list and "9" in the other."""
    return fold(name) in line.names or fold(name.split()[0]) in line.names


class Lines:
    """The lines around a resort, found by their lower end or by what they are called."""

    def __init__(self, lines: Iterable[tuple[tuple[int, int], Line]] = ()) -> None:
        self.by: dict[tuple, list[Line]] = defaultdict(list)
        self.held: Counter = Counter()  # lines in each area
        for cell, ln in lines:
            for key in (math.floor(ln.lo), *ln.names):
                self.by[cell, key].append(ln)
            if len(ln.ids) == 1:
                self.held.update(ln.areas)

    def near(self, cell: tuple[int, int], keys: Iterable) -> Iterator[Line]:
        for key in keys:
            for i in (-1, 0, 1):
                for j in (-1, 0, 1):
                    yield from self.by.get(((cell[0] + i, cell[1] + j), key), ())


def _namesakes(name: str, lines: Lines, cell: tuple[int, int]) -> Iterator[Line]:
    """The lines around that are called exactly so; "13 Krefelderpiste" is also a line with this name and this number."""
    yield from lines.near(cell, [fold(name)])
    number, _, rest = name.partition(' ')
    if fold(rest) and any(c.isdigit() for c in number):
        yield from (ln for ln in lines.near(cell, [fold(rest)]) if fold(number) in ln.names)


def find(thing: Thing, lines: Lines, cell: tuple[int, int]) -> Line | None:
    """The one line with the thing's measures; None when there is none, or more than one that nothing tells apart."""
    if thing.measure is None:
        return None
    length, lo, hi = thing.measure

    def fitting(among: Iterable[Line], end_m: float, length_m: float) -> dict[frozenset, Line]:
        return {ln.ids: ln for ln in among if abs(ln.lo - lo) <= end_m and abs(ln.hi - hi) <= end_m and abs(ln.length - length) <= length_m}
    fits = fitting(lines.near(cell, range(lo - END_M, lo + END_M + 1)), END_M, LENGTH_M) \
        or fitting(_namesakes(thing.name, lines, cell), NAMED_END_M, NAMED_LENGTH * length)
    if len(fits) > 1:
        fits = {k: ln for k, ln in fits.items() if _called(ln, thing.name)}
    return next(iter(fits.values())) if len(fits) == 1 else None


def _mixed_up(name: str, line: Line, others: set[str], lines: Lines, cell: tuple[int, int]) -> bool:
    """Does the map call the line like another of the resort's things, and a line beside it by this name? Then either the
    map or LiftRadar has taken one for the other."""
    return not _called(line, name) and bool(line.names & (others - {fold(name)})) \
        and any(ln.ids != line.ids and ln.areas & line.areas for ln in lines.near(cell, [fold(name)]))


def _found(things: list[Thing], lines: Lines, cell: tuple[int, int]) -> dict[str, Line]:
    """{name: line}, without the names that a resort has twice: the status could not be told apart."""
    times, names = Counter(t.name for t in things), {fold(t.name) for t in things}
    return {t.name: ln for t in things
            if times[t.name] == 1 and (ln := find(t, lines, cell)) and not _mixed_up(t.name, ln, names, lines, cell)}


def match(resorts: Iterable[Resort], runs: Iterable[dict], lifts: Iterable[dict]) -> dict[str, dict]:
    """{ski area id: its document}."""
    lines = {'lifts': Lines(lift_lines(lifts)), 'slopes': Lines(slope_lines(runs))}
    entries = defaultdict(list)
    for r in resorts:
        found = {kind: _found(getattr(r, kind), lines[kind], _cell(r.lon, r.lat)) for kind in lines}
        entry = {'key': r.key, 'name': r.name, 'site': r.site,
                 **{kind: {n: sorted(i[:ID_HEX] for i in ln.ids) for n, ln in sorted(got.items())} for kind, got in found.items()},
                 'spots': {n: [round(v, 5) for v in ln.at] for n, ln in sorted(found['lifts'].items()) if ln.at},
                 'hours': {t.name: list(t.hours) for t in r.lifts if t.hours}}
        # A lift knows every area it is in, a slope only the first: Courchevel's lifts are in Les Trois Vallées too.
        kind = 'lifts' if found['lifts'] else 'slopes'
        placed = {i: ln.areas for ln in found[kind].values() for i in ln.ids}
        for a, n in Counter(a for areas in placed.values() for a in areas if a).items():
            if n * 2 >= len(placed) or n * 2 >= lines[kind].held[a]:
                entries[a].append((-n, r.key, entry))
    return {a: {'format': 1, 'resorts': [e for *_, e in sorted(rows, key=lambda t: t[:2])[:MAX_IN_AREA]]} for a, rows in entries.items()}


def _rows(path: Path) -> list[dict]:
    with open(path, encoding='utf-8') as f:
        return [json.loads(line) for line in f if line.strip()]


def _write(folder: Path, doc: dict) -> str:
    data = json.dumps(doc, ensure_ascii=False, separators=(',', ':')).encode()
    name = hashlib.sha1(data).hexdigest()[:HASH_HEX]
    (folder / f'{name}.json').write_bytes(data)
    return name


def build_status(resorts: list[Resort], runs: Path, lifts: Path, out_dir: Path) -> Path:
    """Writes out_dir/<hash>.json for each ski area with a resort and out_dir/index.json, {area id: hash}."""
    out_dir.mkdir(parents=True, exist_ok=True)
    index = {}
    for area, doc in sorted(match(resorts, _rows(runs), _rows(lifts)).items()):
        index[area] = _write(out_dir, doc)
    out = out_dir / 'index.json'
    out.write_text(json.dumps(index, separators=(',', ':')))
    return out


def name_runs(folder: Path, index: dict[str, str], ids: dict[str, dict[str, list[str]]]) -> dict[str, str]:
    """Adds to the files of the recorded areas what resorts.json calls each slope (`ids`: tools/resorts.py), the run with
    most of its lines first. Returns the index with the new files; it is not part of the cached work, which knows no runs."""
    out = dict(index)
    for area in index.keys() & ids.keys():
        doc = json.loads((folder / f'{index[area]}.json').read_text(encoding='utf-8'))
        called = defaultdict(list)
        for label, lines in ids[area].items():
            for i in lines:
                called[i[:ID_HEX]].append(label)
        for r in doc['resorts']:
            shared = {n: Counter(label for i in lines for label in called[i]) for n, lines in r['slopes'].items()}
            r['runs'] = {n: sorted(c, key=lambda label: (-c[label], label)) for n, c in shared.items() if c}
        out[area] = _write(folder, doc)
    return out


def mark_status(rows: list[dict], index: dict[str, str]) -> None:
    for a in rows:
        if a['id'] in index:
            a['status'] = index[a['id']]


def status_hashes(areas_doc: dict) -> set[str]:
    return {a['status'] for a in [*areas_doc.get('areas', []), *areas_doc.get('more', [])] if a.get('status')}
