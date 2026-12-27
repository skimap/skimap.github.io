"""Official ski runs (OpenSkiData): load them for an area, match measured segments to the run
they overlap most, and compare the measured grade with the signed one."""
from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree

from tools.rungroups import group_runs, size_key

from .area import Area, to_xy
from .colors import GRADE_TOPS, STEEPER_MARGIN, grade_of_difficulty

PAD_M = 1000.0  # runs with a vertex within this of the area's point bounding box are kept
DENSIFY_M = 3.0
RUN_TIE_SHARE = 0.8  # a run group within this share of the best cell count ties with it
THROUGH_SHARE = 0.8  # a run beside this much of a segment's length goes through it


@dataclass
class OfficialRun:
    id: str
    name: str | None
    grade: int | None
    xy: np.ndarray
    group: int | None = None   # index of the run group this piece belongs to (None: a run of its own)
    size: tuple = (0.0, 0, 0)  # the group's size_key, smallest = biggest run
    label: str | None = None   # the group's label, e.g. '18 · Märchenwald'


@dataclass
class Match:
    run: OfficialRun | None
    k: int | None
    n: int | None


def read_runs(path: Path) -> list[dict]:
    """Parse the runs file once; load_runs filters the features per area."""
    return json.loads(Path(path).read_text(encoding='utf-8'))['features']


def load_runs(source, a: Area, grouped=None) -> list[OfficialRun]:
    """source: the parsed features from read_runs, or a path to the file. grouped: group_runs of the
    features, when the caller has it (it is of the whole file, the same for every area)."""
    features = read_runs(source) if isinstance(source, (str, Path)) else source
    xy = np.asarray(a.xy, float)
    lo, hi = xy.min(axis=0) - PAD_M, xy.max(axis=0) + PAD_M
    groups, piece_groups = grouped or group_runs(features)
    out = []
    for n, f in enumerate(features):
        g, p = f['geometry'], f['properties']
        if g['type'] != 'LineString':
            continue
        c = np.asarray([v[:2] for v in g['coordinates']], float)
        if len(c) == 0:
            continue
        pts = to_xy(a, c[:, 0], c[:, 1])
        if not ((pts >= lo) & (pts <= hi)).all(axis=1).any():
            continue
        rid = str(p['id']) if p.get('id') is not None else f'unnamed-{n}'
        # a piece of two runs (ref '5;18') is one OfficialRun for each of them
        for gi in piece_groups.get(p.get('id') or f'_{n}', [None]):
            grp = None if gi is None else groups[gi]
            out.append(OfficialRun(rid, p.get('name') or p.get('ref') or None, grade_of_difficulty(p.get('difficulty')), pts,
                                   None if grp is None else grp.index, (0.0, 0, 0) if grp is None else size_key(grp),
                                   None if grp is None else grp.label))
    return out


def _densify(xy, step=DENSIFY_M):
    xy = np.asarray(xy, float)
    if len(xy) < 2:
        return xy
    parts = []
    for p, q in zip(xy[:-1], xy[1:]):
        n = max(int(np.ceil(np.hypot(*(q - p)) / step)), 1)
        t = np.arange(n) / n
        parts.append(p + (q - p) * t[:, None])
    parts.append(xy[-1:])
    return np.concatenate(parts)


def group_key(r: OfficialRun):
    """The run group a piece belongs to: its group index, or its own id when it has none."""
    return ('id', r.id) if r.group is None else r.group


def pick_group(found):
    """The tie rule. found: (count, size, piece id, piece) per run group. Groups with at least
    RUN_TIE_SHARE of the best count tie, and the bigger run (smallest size) wins. None when empty."""
    if not found:
        return None
    top_cnt = max(f[0] for f in found)
    return min((f for f in found if f[0] >= RUN_TIE_SHARE * top_cnt), key=lambda f: (f[1], -f[0], f[2]))


def match_segments(segs, labels, s, runs, cfg) -> dict[str, Match]:
    """Each segment takes the run group with most of its cells within run_match_m (a cell counts once
    however many pieces of the group reach it). Groups with at least RUN_TIE_SHARE of the best count
    tie, and the bigger run (smallest size) wins; the winner must still cover run_match_share of the
    segment's cells, or go through it from end to end: no run covers that share of a segment much wider than twice
    run_match_m. (A hub has no ends: there only the share counts.) Its match is the piece of the group nearest to
    most cells (ties: lowest id).
    Segments on one run are numbered k = 1.. from the top (NaN-safe mean height), n of them."""
    ny, nx = s.shape
    reach, share = cfg['run_match_m'], cfg['run_match_share']
    members: dict = {}
    for r in sorted(runs, key=lambda r: r.id):
        members.setdefault(group_key(r), []).append((r, cKDTree(_densify(r.xy))))
    best, height = {}, {}
    for sg in segs:
        cells = np.asarray(sg.cells, np.int64)
        rows, cols = cells // nx, cells % nx
        pts = np.stack([s.x0 + (cols + 0.5) * s.cell, s.y0 + (rows + 0.5) * s.cell], axis=1)
        z = np.asarray(s.z)[rows, cols]
        z = z[np.isfinite(z)]
        height[sg.id] = float(z.mean()) if len(z) else -np.inf
        found = []  # (count, size, piece id, piece) per group with any cell in reach
        for pieces in members.values():
            hit, top, top_n = np.zeros(len(pts), bool), None, 0
            for r, tree in pieces:
                d, _ = tree.query(pts, distance_upper_bound=reach)
                ok = np.isfinite(d)
                hit |= ok
                if int(ok.sum()) > top_n:
                    top, top_n = r, int(ok.sum())
            if top is not None:
                found.append((int(hit.sum()), top.size, top.id, top))
        win = pick_group(found) if len(cells) else None
        need = share * len(cells)
        if sg.kind != 'hub' and sg.length_m > 0:
            need = min(need, THROUGH_SHARE * 2 * reach * sg.length_m / s.cell ** 2)
        if win is not None and win[0] < need:
            win = None
        best[sg.id] = None if win is None else win[3]
    out = {sg.id: Match(None, None, None) for sg in segs}
    by_run = {}
    for sg in segs:
        r = best[sg.id]
        if r is not None:
            by_run.setdefault(group_key(r), []).append(sg.id)
    for ids in by_run.values():
        ids.sort(key=lambda i: (-height[i], i))
        for k, i in enumerate(ids, start=1):
            out[i] = Match(best[i], k, len(ids))
    return out


def verdict(measured: int, signed: int | None, avg: float | None):
    """('steeper', grades) when the average clears the signed grade's upper limit by more than
    STEEPER_MARGIN (one step per limit cleared, never more than measured - signed), ('within', 0)
    otherwise, None when the run is unsigned or there is no average."""
    if signed is None or avg is None or not np.isfinite(avg):
        return None
    steps = sum(1 for g in range(signed, len(GRADE_TOPS)) if avg > GRADE_TOPS[g] + STEEPER_MARGIN + 1e-9)
    steps = min(steps, max(measured - signed, 0))
    return ('steeper', steps) if steps > 0 else ('within', 0)
