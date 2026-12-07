"""Official ski runs (OpenSkiData): load them for an area, match measured segments to the run
they overlap most, and compare the measured grade with the signed one."""
from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree

from .area import Area, to_xy
from .colors import GRADE_TOPS, STEEPER_MARGIN, grade_of_difficulty

PAD_M = 1000.0  # runs with a vertex within this of the area's point bounding box are kept
DENSIFY_M = 3.0


@dataclass
class OfficialRun:
    id: str
    name: str | None
    grade: int | None
    xy: np.ndarray


@dataclass
class Match:
    run: OfficialRun | None
    k: int | None
    n: int | None


def read_runs(path: Path) -> list[dict]:
    """Parse the runs file once; load_runs filters the features per area."""
    return json.loads(Path(path).read_text(encoding='utf-8'))['features']


def load_runs(source, a: Area) -> list[OfficialRun]:
    """source: the parsed features from read_runs, or a path to the file."""
    features = read_runs(source) if isinstance(source, (str, Path)) else source
    xy = np.asarray(a.xy, float)
    lo, hi = xy.min(axis=0) - PAD_M, xy.max(axis=0) + PAD_M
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
        out.append(OfficialRun(str(p['id']) if p.get('id') is not None else f'unnamed-{n}', p.get('name') or p.get('ref') or None,
                               grade_of_difficulty(p.get('difficulty')), pts))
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


def match_segments(segs, labels, s, runs, cfg) -> dict[str, Match]:
    """Each segment takes the run with most of its cells within run_match_m (ties: lowest run id),
    provided that is at least run_match_share of its cells. Segments on one run are numbered
    k = 1.. from the top (NaN-safe mean height), n of them."""
    ny, nx = s.shape
    reach, share = cfg['run_match_m'], cfg['run_match_share']
    trees = [(r, cKDTree(_densify(r.xy))) for r in sorted(runs, key=lambda r: r.id)]
    best, height = {}, {}
    for sg in segs:
        cells = np.asarray(sg.cells, np.int64)
        rows, cols = cells // nx, cells % nx
        pts = np.stack([s.x0 + (cols + 0.5) * s.cell, s.y0 + (rows + 0.5) * s.cell], axis=1)
        z = np.asarray(s.z)[rows, cols]
        z = z[np.isfinite(z)]
        height[sg.id] = float(z.mean()) if len(z) else -np.inf
        top, top_n = None, 0
        for r, tree in trees:
            d, _ = tree.query(pts, distance_upper_bound=reach)
            cnt = int(np.isfinite(d).sum())
            if cnt > top_n:
                top, top_n = r, cnt
        best[sg.id] = top if top is not None and len(cells) and top_n >= share * len(cells) else None
    out = {sg.id: Match(None, None, None) for sg in segs}
    by_run = {}
    for sg in segs:
        if best[sg.id] is not None:
            by_run.setdefault(best[sg.id].id, []).append(sg.id)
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
