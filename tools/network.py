"""The routing network: official runs and lifts as a directed graph, cut at junctions.

Runs are cut where they cross, where a run end lands on another run's line (30 m), and where a bigger
run overlaps a smaller one (15 m apart for 50 m): the bigger run keeps the edge. Nodes within 10 m
merge. Edges point downhill: the way their piece falls end to end, unless an edge's own terrain heights
contradict that by 10 m or more; an edge dropping under 3 m is flat (both ways). Closed loops are
kept as two edges.
"""
import bisect
import math
from collections import defaultdict
from collections.abc import Callable
from dataclasses import dataclass

import numpy as np
import shapely
from scipy.spatial import cKDTree
from shapely import STRtree
from shapely.geometry import LineString, Point

from tools.rungroups import M_PER_DEG, RunGroup, size_key

JOIN_M = 30         # a run or lift end this close to a line (or a lift end) joins it
MERGE_M = 10        # nodes closer than this are one node
OVERLAP_NEAR_M = 15  # two runs this close...
OVERLAP_MIN_M = 50   # ...for this long are one physical stretch
FLAT_DROP_M = 3     # a drop under this is flat: both directions
OVERRIDE_DROP_M = 10  # an edge reads against its piece's overall direction only when it drops/rises this much
SAME_M = 0.5        # cut positions this close along a line are one cut
SLIVER_M = 1        # leftovers of a run shorter than this are dropped

Heights = Callable[[np.ndarray, np.ndarray], np.ndarray]  # dem_heights' signature


@dataclass
class Span:
    piece: str
    d0: float  # metres along the source piece from its start
    d1: float


@dataclass
class NetEdge:
    a: int
    b: int
    kind: int  # 0 lift (bottom -> top), 1 ski
    coords: list[list[float]]
    run: int  # group index (ski) or lift index (lift)
    spans: list[Span]  # ski: the kept piece first, then any overlapped pieces
    flat: bool = False
    reverse: bool = False  # coords run from the piece's end towards its start


@dataclass
class Network:
    nodes: list[list[float]]
    edges: list[NetEdge]
    heights: np.ndarray | None = None  # per node, from the terrain model; NaN where it has none


class _Piece:
    """A run piece in local metres; positions along it are `s`, metres of the projected line."""

    def __init__(self, idx, pid, run, coords, project):
        self.idx, self.pid, self.run = idx, pid, run
        self.ll = np.asarray(coords, dtype=float)[:, :2]
        self.xy = project(self.ll)
        self.cum = np.concatenate([[0.0], np.cumsum(np.hypot(*np.diff(self.xy, axis=0).T))])
        a, b = self.ll[:-1], self.ll[1:]
        true = np.hypot((b[:, 0] - a[:, 0]) * np.cos(np.radians((a[:, 1] + b[:, 1]) / 2)) * M_PER_DEG,
                        (b[:, 1] - a[:, 1]) * M_PER_DEG)  # as rungroups._length_m measures
        self.cum_m = np.concatenate([[0.0], np.cumsum(true)])
        self.length = self.cum[-1]
        self.line = LineString(self.xy)

    def metres(self, s):
        """Distance along the piece from its start, measured like rungroups._length_m."""
        return float(np.interp(s, self.cum, self.cum_m))

    def at(self, arr, s):
        i = min(max(int(np.searchsorted(self.cum, s, 'right')) - 1, 0), len(self.cum) - 2)
        seg = self.cum[i + 1] - self.cum[i]
        f = min(max((s - self.cum[i]) / seg, 0.0), 1.0) if seg > 0 else 0.0
        return arr[i] + f * (arr[i + 1] - arr[i])

    def cut(self, arr, sa, sb):
        inner = np.nonzero((self.cum > sa) & (self.cum < sb))[0]
        return np.vstack([self.at(arr, sa), arr[inner], self.at(arr, sb)])


class _Frag:
    """The part [sa, sb] of a piece that is kept as its own edges (the rest lies on a bigger run)."""

    def __init__(self, idx, piece, sa, sb):
        self.idx, self.piece, self.sa, self.sb = idx, piece, sa, sb
        self.line = LineString(piece.cut(piece.xy, sa, sb))
        self.cuts = [sa, sb]
        self.reps: list[float] = []

    def pos(self, point):
        return self.sa + self.line.project(point)


def _subtract(a, b, covered):
    out, lo = [], a
    for x, y in sorted(covered):
        if y <= lo or x >= b:
            continue
        if x > lo:
            out.append((lo, x))
        lo = max(lo, y)
    if lo < b:
        out.append((lo, b))
    return out


def _points(geom):
    if geom.is_empty:
        return []
    if geom.geom_type == 'Point':
        return [geom]
    if geom.geom_type == 'LineString':
        return [Point(geom.coords[0]), Point(geom.coords[-1])]
    return [p for g in geom.geoms for p in _points(g)]


def plane_at(ll) -> tuple[np.ndarray, np.ndarray]:
    """(origin, metres per degree) of a flat plane for these [lon, lat]: laid at the middle of the whole degree
    their mean is in. At the mean itself, every added slope would shift all the others a little."""
    origin = np.floor(np.mean(ll, axis=0)) + 0.5
    return origin, np.array([math.cos(math.radians(origin[1])) * M_PER_DEG, M_PER_DEG])


class _UnionFind:
    def __init__(self, n):
        self.parent = list(range(n))

    def find(self, x):
        while self.parent[x] != x:
            self.parent[x] = self.parent[self.parent[x]]
            x = self.parent[x]
        return x

    def union(self, a, b):
        a, b = self.find(a), self.find(b)
        if a != b:
            self.parent[max(a, b)] = min(a, b)


def build_network(features: list[dict], groups: list[RunGroup], piece_groups: dict[str, list[int]],
                  lifts: list[dict], heights: Heights | None) -> Network:
    all_ll = [c[:2] for f in features for c in f['geometry']['coordinates']]
    all_ll += [c[:2] for lf in lifts for c in lf['coords']]
    if not all_ll:
        return Network([], [])
    origin, per_degree = plane_at(all_ll)

    def project(ll):
        return (ll - origin) * per_degree

    # pieces, each in the biggest of its groups
    pieces: list[_Piece] = []
    for n, f in enumerate(features):
        coords = f['geometry']['coordinates']
        if f['geometry'].get('type') != 'LineString' or len(coords) < 2:
            continue
        pid = (f.get('properties') or {}).get('id') or f'_{n}'
        run = min(piece_groups[pid], key=lambda i: size_key(groups[i]))
        p = _Piece(len(pieces), pid, run, coords, project)
        if p.length > 1e-6:
            pieces.append(p)
    rank = {p.idx: (size_key(groups[p.run]), -p.length, p.idx) for p in pieces}

    # overlaps: smaller pieces give up the stretches that lie on a bigger run's kept line
    frags: dict[int, list[_Frag]] = {}
    all_frags: list[_Frag] = []
    attaches: list[tuple] = []  # (owner frag, piece, pa, pb, qlo, qhi, same direction)
    unions: list[tuple] = []  # pairs of ('p', frag, s) / ('l', lift, end)
    ptree = STRtree([p.line for p in pieces])
    buffers: dict[int, object] = {}
    for p in sorted(pieces, key=lambda p: rank[p.idx]):
        parts = []
        for qi in ptree.query(p.line, predicate='dwithin', distance=OVERLAP_NEAR_M):
            if rank[qi] >= rank[p.idx]:
                continue
            for fr in frags[qi]:
                buf = buffers.get(fr.idx)
                if buf is None:
                    buf = buffers[fr.idx] = fr.line.buffer(OVERLAP_NEAR_M)
                inter = p.line.intersection(buf)
                if inter.is_empty:
                    continue
                pieces_of = [inter] if inter.geom_type == 'LineString' else [
                    g for g in getattr(shapely.line_merge(inter), 'geoms', [shapely.line_merge(inter)])
                    if g.geom_type == 'LineString']
                for g in pieces_of:
                    ends = sorted(p.line.project(Point(c)) for c in (g.coords[0], g.coords[-1]))
                    parts.append((rank[qi], fr.idx, ends[0], ends[1], fr))
        covered: list[tuple[float, float]] = []
        own: list[tuple] = []  # (x, y, owner frag, qa, qb) of this piece's trimmed stretches
        for _, _, a, b, fr in sorted(parts, key=lambda t: t[:2]):
            for x, y in _subtract(a, b, covered):
                if y - x < OVERLAP_MIN_M:
                    continue
                qa = fr.pos(Point(p.at(p.xy, x)))
                qb = fr.pos(Point(p.at(p.xy, y)))
                fr.cuts += [qa, qb]
                attaches.append((fr, p, x, y, min(qa, qb), max(qa, qb), qa <= qb))
                own.append((x, y, fr, qa, qb))
                covered.append((x, y))
        kept = [_Frag(-1, p, x, y) for x, y in _subtract(0.0, p.length, covered)
                if y - x >= SLIVER_M or not covered]
        for fr in kept:
            fr.idx = len(all_frags)
            all_frags.append(fr)
        frags[p.idx] = kept
        for x, y, owner, qa, qb in own:  # a trimmed end joins the bigger run where it was cut
            for fr in kept:
                if abs(fr.sb - x) < 1e-6:
                    unions.append((('p', fr, fr.sb), ('p', owner, qa)))
                if abs(fr.sa - y) < 1e-6:
                    unions.append((('p', fr, fr.sa), ('p', owner, qb)))

    # junctions: crossings, run ends and lift ends landing on lines, run ends on lift ends
    ftree = STRtree([fr.line for fr in all_frags])
    lines = np.array([fr.line for fr in all_frags], dtype=object)
    if len(all_frags):
        left, right = ftree.query(lines, predicate='intersects')
        for i, j in zip(left, right):
            if i < j and all_frags[i].piece is not all_frags[j].piece:
                for pt in _points(all_frags[i].line.intersection(all_frags[j].line)):
                    sa, sb = all_frags[i].pos(pt), all_frags[j].pos(pt)
                    all_frags[i].cuts.append(sa)
                    all_frags[j].cuts.append(sb)
                    unions.append((('p', all_frags[i], sa), ('p', all_frags[j], sb)))

    def land(ref, point, own_piece):
        """Join an end to every other piece's line within JOIN_M (its nearest part), cutting each there."""
        best: dict[int, tuple] = {}
        for j in ftree.query(point, predicate='dwithin', distance=JOIN_M):
            g = all_frags[j]
            d = point.distance(g.line)
            if g.piece is not own_piece and (g.piece.idx not in best or d < best[g.piece.idx][0]):
                best[g.piece.idx] = (d, g)
        for _, g in best.values():
            s = g.pos(point)
            g.cuts.append(s)
            unions.append((ref, ('p', g, s)))

    lift_xy = [project(np.asarray(lf['coords'], dtype=float)[:, :2]) for lf in lifts]
    lift_end = [(xy[0], xy[-1]) for xy in lift_xy]
    for fr in all_frags:
        for s in (fr.sa, fr.sb):
            land(('p', fr, s), Point(fr.piece.at(fr.piece.xy, s)), fr.piece)
    for li, ends in enumerate(lift_end):
        for e, xy in enumerate(ends):
            land(('l', li, e), Point(xy), None)
    if lifts:
        ltree = cKDTree(np.array([xy for ends in lift_end for xy in ends]))
        for fr in all_frags:
            for s in (fr.sa, fr.sb):
                for k in ltree.query_ball_point(fr.piece.at(fr.piece.xy, s), JOIN_M):
                    unions.append((('p', fr, s), ('l', k // 2, k % 2)))

    # nodes: one per cut of each kept piece, one per lift end
    base, count = [], 0
    for fr in all_frags:
        mid = [s for s in sorted(fr.cuts) if s - fr.sa >= SAME_M and fr.sb - s >= SAME_M]
        fr.reps = [fr.sa]
        for s in mid:
            if s - fr.reps[-1] >= SAME_M:
                fr.reps.append(s)
        fr.reps.append(fr.sb)
        base.append(count)
        count += len(fr.reps)
    lift_base = count
    total = count + 2 * len(lifts)

    def node(ref):
        if ref[0] == 'l':
            return lift_base + 2 * ref[1] + ref[2]
        fr, s = ref[1], ref[2]
        k = bisect.bisect_left(fr.reps, s)
        if k == len(fr.reps) or (k > 0 and s - fr.reps[k - 1] < fr.reps[k] - s):
            k -= 1
        return base[fr.idx] + k

    node_xy = np.zeros((total, 2))
    node_ll = np.zeros((total, 2))
    for fr in all_frags:
        for k, s in enumerate(fr.reps):
            node_xy[base[fr.idx] + k] = fr.piece.at(fr.piece.xy, s)
            node_ll[base[fr.idx] + k] = fr.piece.at(fr.piece.ll, s)
    for li, lf in enumerate(lifts):
        for e, c in enumerate((lf['coords'][0], lf['coords'][-1])):
            node_ll[lift_base + 2 * li + e] = c[:2]
            node_xy[lift_base + 2 * li + e] = lift_end[li][e]
    uf = _UnionFind(total)
    for a, b in unions:
        uf.union(node(a), node(b))
    if total > 1:
        for a, b in cKDTree(node_xy).query_pairs(MERGE_M, output_type='ndarray'):
            uf.union(int(a), int(b))

    attached = defaultdict(list)
    for owner, q, pa, pb, qlo, qhi, same in attaches:
        attached[owner.idx].append((q, pa, pb, qlo, qhi, same))

    # edges, before direction
    raw = []  # (a, b, kind, coords, run, spans, piece)
    for fr in all_frags:
        p = fr.piece
        for k in range(len(fr.reps) - 1):
            sa, sb = fr.reps[k], fr.reps[k + 1]
            a, b = uf.find(base[fr.idx] + k), uf.find(base[fr.idx] + k + 1)
            if a == b and p.metres(sb) - p.metres(sa) < 2 * MERGE_M:
                continue  # a degenerate loop
            parts = [(a, b, sa, sb)]
            if a == b:  # a closed loop: a node at its midpoint makes it two edges
                sm = (sa + sb) / 2
                m = len(uf.parent)
                uf.parent.append(m)
                node_ll = np.vstack([node_ll, p.at(p.ll, sm)])
                total += 1
                parts = [(a, m, sa, sm), (m, b, sm, sb)]
            for a, b, sa, sb in parts:
                spans = [Span(p.pid, p.metres(sa), p.metres(sb))]
                for q, pa, pb, qlo, qhi, same in attached[fr.idx]:
                    lo, hi = max(sa, qlo), min(sb, qhi)
                    if hi - lo < 0.5 * (sb - sa) or qhi <= qlo:
                        continue
                    t0, t1 = (lo - qlo) / (qhi - qlo), (hi - qlo) / (qhi - qlo)
                    if not same:
                        t0, t1 = 1 - t0, 1 - t1
                    x0, x1 = sorted((pa + t0 * (pb - pa), pa + t1 * (pb - pa)))
                    spans.append(Span(q.pid, q.metres(x0), q.metres(x1)))
                raw.append((a, b, 1, p.cut(p.ll, sa, sb).tolist(), p.run, spans, p))
    for li, lf in enumerate(lifts):
        a, b = uf.find(lift_base + 2 * li), uf.find(lift_base + 2 * li + 1)
        if a != b:
            raw.append((a, b, 0, [c[:2] for c in lf['coords']], li, [], None))

    # merged nodes: the mean of their members; only those an edge uses
    used = sorted({n for r in raw for n in r[:2]})
    index = {n: i for i, n in enumerate(used)}
    members = defaultdict(list)
    for n in range(total):
        r = uf.find(n)
        if r in index:
            members[r].append(n)
    nodes = [node_ll[members[n]].mean(axis=0).tolist() for n in used]

    h = None
    piece_drop: dict[int, float] = {}  # a piece's own drop, start to end: a long baseline
    if heights is not None and nodes:
        arr = np.asarray(nodes)
        h = np.asarray(heights(arr[:, 0], arr[:, 1]), dtype=float)
        used_pieces = sorted({r[6].idx: r[6] for r in raw if r[6] is not None}.values(), key=lambda q: q.idx)
        if used_pieces:
            ends = np.array([q.ll[end] for q in used_pieces for end in (0, -1)])
            he = np.asarray(heights(ends[:, 0], ends[:, 1]), dtype=float).reshape(-1, 2)
            piece_drop = {q.idx: float(d) for q, d in zip(used_pieces, he[:, 0] - he[:, 1])}

    edges: list[NetEdge] = []
    for a, b, kind, coords, run, spans, piece in raw:
        ia, ib = index[a], index[b]
        if kind == 0:
            edges.append(NetEdge(ia, ib, 0, coords, run, spans))
            continue
        drop = h[ia] - h[ib] if h is not None else float('nan')
        whole = piece_drop.get(piece.idx, float('nan'))
        if not math.isnan(drop) and abs(drop) < FLAT_DROP_M:
            edges.append(NetEdge(ia, ib, 1, coords, run, spans, flat=True))
            edges.append(NetEdge(ib, ia, 1, coords[::-1], run, spans, flat=True, reverse=True))
            continue
        # the piece's own drop directs its edges; one overrides it only when its heights contradict it clearly
        if not math.isnan(whole) and abs(whole) >= FLAT_DROP_M:
            down = whole > 0
            if not math.isnan(drop) and (drop > 0) != down and abs(drop) >= OVERRIDE_DROP_M:
                down = not down
        elif not math.isnan(drop):
            down = drop > 0
        else:
            edges.append(NetEdge(ia, ib, 1, coords, run, spans))
            continue
        if down:
            edges.append(NetEdge(ia, ib, 1, coords, run, spans))
        else:
            edges.append(NetEdge(ib, ia, 1, coords[::-1], run, spans, reverse=True))
    return Network(nodes, edges, h)
