"""Run groups: the pieces of one official run (same ski area and ref, or name) joined into one named run."""
import math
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


def group_runs(features):
    """Returns (groups, piece_groups); piece_groups maps a piece id to the indexes of its groups."""
    keys: dict[tuple, int] = {}
    groups: list[RunGroup] = []
    shares: list[dict[int, float]] = []
    ends: list[list[tuple]] = []  # per group: the end points of its pieces
    piece_groups: dict[str, list[int]] = {}
    for n, f in enumerate(features):
        p = f.get('properties') or {}
        pid = p.get('id') or f'_{n}'
        length = _length_m(f['geometry']['coordinates'])
        grade = grade_of_difficulty(p.get('difficulty'))
        name = (p.get('name') or '').strip() or None
        refs = [r.strip() for r in (p.get('ref') or '').split(';') if r.strip()]
        area = p.get('area')
        if refs:
            wanted = [((area, 'ref', r), r, name) for r in refs]
        elif name:
            wanted = [((area, 'name', name), None, name)]
        else:
            wanted = [(('piece', pid), None, None)]
        c = f['geometry']['coordinates']
        my_ends = [tuple(c[0][:2]), tuple(c[-1][:2])]
        for key, ref, nm in wanted:
            if area is None and key[0] is None:
                # no ski area: join a same-ref/name group only if it touches this piece
                i = next((j for j in keys.get(key, []) if _touches(my_ends, ends[j])), None)
                if i is None:
                    i = len(groups)
                    keys.setdefault(key, []).append(i)
            else:
                i = keys.get(key)
                if i is None:
                    i = keys[key] = len(groups)
            if i == len(groups):
                groups.append(RunGroup(i, ref, nm, run_label(ref, nm), None))
                shares.append({})
                ends.append([])
            ends[i].extend(my_ends)
            g = groups[i]
            g.name = g.name or nm
            g.label = run_label(g.ref, g.name)
            g.pieces.append(pid)
            g.length_m += length
            if grade is not None:
                shares[i][grade] = shares[i].get(grade, 0.0) + length
            piece_groups.setdefault(pid, []).append(i)
    for g, sh in zip(groups, shares):
        g.grade = max(sh, key=sh.get) if sh else None
    return groups, piece_groups


def size_key(g):
    return (-g.length_m, -g.passes, g.index)
