"""Run groups: the pieces of one official run (same ski area and ref, or name) joined into one named run."""
import math
import re
from collections import Counter
from dataclasses import dataclass, field

from tools.surface.colors import grade_of_difficulty

M_PER_DEG = 6371000 * math.pi / 180
TOUCH_M = 30  # arealess pieces of one ref/name join only when their ends are this close


def _length_m(coords: list[list[float]]) -> float:
    total = 0.0
    for (lon1, lat1), (lon2, lat2) in zip(coords, coords[1:]):
        total += math.hypot((lon2 - lon1) * math.cos(math.radians((lat1 + lat2) / 2)) * M_PER_DEG,
                            (lat2 - lat1) * M_PER_DEG)
    return total


def _touches(a, b):
    return any(_length_m([p, q]) <= TOUCH_M for p in a for q in b)


PISTE_REF = re.compile(r'^(?:\d+[a-zA-Z]?|[A-Za-z]{1,2}\d+[a-zA-Z]?)$')


def _tokens(value):
    return [t.strip() for t in re.split(r'[;,]', value or '') if t.strip()]


def _refs(value):
    """The piste numbers of a ref tag. OpenSkiData joins refs with ", " (OSM uses ";"), and circuits
    ("The Challenge", "Leogang-Runde") sit in the same tag: only number-like tokens are runs."""
    out = []
    for r in _tokens(value):
        if PISTE_REF.match(r) and r not in out:
            out.append(r)
    return out


def _elements(name):
    return [e.strip() for e in (name or '').split(',') if e.strip()]


def _own_elements(p, ref):
    """The names on a piece that are the run's own. A stretch shared by runs carries all of their names in the
    order of their numbers ("11, 6" is "Nazionale Bassa, Busa Grande"); None when the two lists do not pair up."""
    refs, els = _tokens(p.get('ref')), _elements(p.get('name'))
    if ref not in refs or len(refs) == 1:  # a name-only piece has no number, also when it joined a numbered run
        return els
    return [els[refs.index(ref)]] if len(refs) == len(els) else None


def _piece_keys(p):
    area = p.get('area')
    name = (p.get('name') or '').strip() or None
    refs = _refs(p.get('ref'))
    if refs:
        return [(area, 'ref', r) for r in refs]
    return [(area, 'name', name)] if name else []


def _arealess_components(features):
    """(feature index, key) -> smallest feature index of its component, over arealess pieces whose
    same ref/name pieces touch (an end within TOUCH_M). Independent of the order of the features."""
    items: dict[tuple, list[tuple]] = {}
    for n, f in enumerate(features):
        c = f['geometry']['coordinates']
        ends = (tuple(c[0][:2]), tuple(c[-1][:2]))
        for key in _piece_keys(f.get('properties') or {}):
            if key[0] is None:
                items.setdefault(key, []).append((n, ends))
    comp = {}
    for key, lst in items.items():
        parent = list(range(len(lst)))

        def find(x):
            while parent[x] != x:
                parent[x] = parent[parent[x]]
                x = parent[x]
            return x
        for i in range(len(lst)):
            for j in range(i):
                if _touches(lst[i][1], lst[j][1]):
                    ri, rj = find(i), find(j)
                    if ri != rj:
                        parent[max(ri, rj)] = min(ri, rj)
        for i, (n, _) in enumerate(lst):
            comp[n, key] = lst[find(i)][0]
    return comp


@dataclass
class RunGroup:
    index: int
    ref: str | None
    name: str | None
    label: str | None
    grade: int | None  # 0 blue, 1 red, 2 black (colors.grade_of_difficulty), of the longest share
    pieces: list[str] = field(default_factory=list)
    length_m: float = 0.0
    passes: int = 0


def run_label(ref, name):
    ref, name = (ref or '').strip(), (name or '').strip()
    if ref and name and ref != name:
        return f'{ref} · {name}'
    return ref or name or None


def _name_hosts(features, comp):
    """Where a name-only piece may fold in: the numbered runs that carry its name on a piece.
    {(area, name): [(ref, key, ends)]} for areas; arealess ones are matched by touching ends."""
    hosts: dict[tuple, list] = {}
    for n, f in enumerate(features):
        p = f.get('properties') or {}
        area = p.get('area')
        refs = _refs(p.get('ref'))
        name = (p.get('name') or '').strip()
        if not refs or not name:
            continue
        c = f['geometry']['coordinates']
        ends = (tuple(c[0][:2]), tuple(c[-1][:2]))
        for r in refs:
            key = (area, 'ref', r)
            if area is None:
                key += (comp[n, key],)
            hosts.setdefault((area, name), []).append((r, key, ends))
    return hosts


def _fold_target(hosts, area, name, ends):
    """(ref, key) of the single numbered run in the area that carries `name`, else None."""
    found = {}
    for r, key, h_ends in hosts.get((area, name), []):
        if area is None and not _touches(ends, h_ends):
            continue
        found[key] = r
    if len(found) != 1:
        return None
    (key, r), = found.items()
    return r, key


def group_runs(features):
    """Returns (groups, piece_groups); piece_groups maps a piece id to the indexes of its groups.
    A piece with only a name joins the one numbered run of its area that carries that name."""
    keys: dict[tuple, int] = {}
    groups: list[RunGroup] = []
    shares: list[dict[int, float]] = []
    piece_groups: dict[str, list[int]] = {}
    comp = _arealess_components(features)
    hosts = _name_hosts(features, comp)
    names: list[dict[str, None]] = []   # the group's own names, in the order they come
    shared: list[dict[str, None]] = []  # names on its pieces that may be another run's
    areas: list[str | None] = []
    for n, f in enumerate(features):
        p = f.get('properties') or {}
        pid = p.get('id') or f'_{n}'
        length = _length_m(f['geometry']['coordinates'])
        grade = grade_of_difficulty(p.get('difficulty'))
        name = (p.get('name') or '').strip() or None
        refs = _refs(p.get('ref'))
        area = p.get('area')
        if refs:
            wanted = [((area, 'ref', r), r, name) for r in refs]
        elif name:
            c = f['geometry']['coordinates']
            host = _fold_target(hosts, area, name, (tuple(c[0][:2]), tuple(c[-1][:2])))
            wanted = [(host[1], host[0], name)] if host else [((area, 'name', name), None, name)]
        else:
            wanted = [(('piece', pid), None, None)]
        for key, ref, nm in wanted:
            if area is None and key[0] is None and len(key) == 3:
                key = key + (comp[n, key],)  # arealess: one group per connected component
            i = keys.get(key)
            if i is None:
                i = keys[key] = len(groups)
            if i == len(groups):
                groups.append(RunGroup(i, ref, nm, None, None))
                shares.append({})
                names.append({})
                shared.append({})
                areas.append(area)
            g = groups[i]
            g.name = g.name or nm
            g.pieces.append(pid)
            g.length_m += length
            own = _own_elements(p, ref)
            if own is None:
                shared[i].update(dict.fromkeys(_elements(nm)))
            else:
                names[i].update(dict.fromkeys(own))
            if grade is not None:
                shares[i][grade] = shares[i].get(grade, 0.0) + length
            piece_groups.setdefault(pid, []).append(i)
    # a label is the piste number plus the most specific of its own names: the one fewest pieces carry
    carried = Counter()
    for f in features:
        p = f.get('properties') or {}
        for e in set(_elements(p.get('name'))):
            carried[p.get('area'), e] += 1
    for g, sh, own, others in zip(groups, shares, names, shared):
        g.grade = max(sh, key=sh.get) if sh else None
        els = own or others
        best = min(els, key=lambda e: carried[areas[g.index], e]) if els else None
        g.label = run_label(g.ref, best if best is not None else g.name)
    return groups, piece_groups


def size_key(g):
    return (-g.length_m, -g.passes, g.index)
