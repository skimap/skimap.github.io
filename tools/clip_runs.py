"""Which stretches of an official run a drawn segment covers, so europe.pmtiles dashes only the rest.

A stretch is covered when the run is inside a segment, or beside one: within BESIDE_M of the drawn
segments for BESIDE_MIN_M or more. A way from one segment to the next counts as beside them only from
BETWEEN_MIN_M (60 m). A run that only meets a segment's edge is covered from the edge on: the way in and
out of it is left uncovered unless it stays that close for BESIDE_MIN_M or more. An untracked stretch
under GAP_MIN_M between or beside covered ones counts as covered too, and each untracked stretch that
stays reaches OVERLAP_M into its neighbour, so no break shows.
"""
from __future__ import annotations

import math
from typing import NamedTuple

import numpy as np
import shapely
from shapely.geometry import box, shape

M_PER_DEG = 111_320.0
BESIDE_M = 25.0
BESIDE_MIN_M = 40.0
GAP_MIN_M = 30.0
BETWEEN_MIN_M = 60.0  # a way from one segment to the next counts as beside them only from this long
OVERLAP_M = 15.0
STEP_M = 2.0  # spacing of the samples along a run
HOLD_M = 3.0  # keep the segment in hand unless another is nearer by more than this


class Stretch(NamedTuple):
    coords: list  # [[lon, lat], ...]
    seg: str | None  # the covering segment's id; None: untracked
    start: float  # metres along the run that coords span
    end: float


def _cumulative(a: np.ndarray) -> np.ndarray:
    """Metres along the line at each vertex of an (n, 2+) array of lon, lat."""
    kx = M_PER_DEG * math.cos(math.radians(a[0, 1]))
    step = np.hypot(np.diff(a[:, 0]) * kx, np.diff(a[:, 1]) * M_PER_DEG)
    return np.concatenate([[0.0], np.cumsum(step)])


def line_between(coords, start: float, end: float) -> list:
    """The line from `start` to `end` metres along coords, as [[lon, lat], ...] with its vertices kept."""
    a = np.asarray([p[:2] for p in coords], float)
    cum = _cumulative(a)

    def at(s):
        return [round(float(np.interp(s, cum, a[:, i])), 6) for i in (0, 1)]

    inside = [[round(float(v), 6) for v in a[i]] for i in np.flatnonzero((cum > start + 0.05) & (cum < end - 0.05))]
    return [at(start), *inside, at(end)]


def _spans(mask: np.ndarray):
    """(first, past the last) index of every run of True."""
    edge = np.flatnonzero(np.diff(np.concatenate([[False], mask, [False]]).astype(np.int8)))
    return zip(edge[::2], edge[1::2])


def _covered(d: np.ndarray, s: np.ndarray) -> np.ndarray:
    """Which samples are covered, from the distance to the nearest segment (0: inside one) at s metres.
    A part outside every segment counts when it stays beside one for BESIDE_MIN_M; between two parts
    inside only from BETWEEN_MIN_M: a shorter one is a gap, dashed or filled by the gap rule."""
    out = d <= 0
    for i, j in _spans(d <= BESIDE_M):
        for p, q in _spans(d[i:j] > 0):
            between = p > 0 and i + q < j
            if s[i + q - 1] - s[i + p] >= (BETWEEN_MIN_M if between else BESIDE_MIN_M):
                out[i + p:i + q] = True
    return out


class Cover:
    """The drawn segments, to split runs against."""

    def __init__(self, features):
        self.ids, self.shapes = [], []
        for f in features:
            g = shapely.make_valid(shape(f['geometry']))
            self.ids.append(f['properties']['id'])
            self.shapes.append(g)
        self.tree = shapely.STRtree(self.shapes)

    def _labels(self, xy: np.ndarray, s: np.ndarray, near: list, project) -> np.ndarray:
        """For each sample, the index into self.ids of the covering segment, or -1."""
        reach = BESIDE_M + 1.0
        dist = np.full((len(near), len(s)), np.inf)
        for row, k in enumerate(near):
            poly = shapely.transform(self.shapes[k], project)
            x0, y0, x1, y1 = poly.bounds
            close = ((xy[:, 0] >= x0 - reach) & (xy[:, 0] <= x1 + reach)
                     & (xy[:, 1] >= y0 - reach) & (xy[:, 1] <= y1 + reach))
            if close.any():
                shapely.prepare(poly)
                dist[row, close] = shapely.distance(poly, shapely.points(xy[close]))
        covered = _covered(dist.min(axis=0), s)
        out = np.full(len(s), -1)
        held = None
        for i in range(len(s)):
            if not covered[i]:
                held = None
                continue
            col = dist[:, i]
            best = int(np.argmin(col))
            stepped_in = held is not None and col[best] <= 0 < col[held]
            if held is None or stepped_in or not col[held] <= min(col[best] + HOLD_M, BESIDE_M):
                held = best
            out[i] = near[held]
        return out

    def split(self, coords) -> list[Stretch]:
        """The run as stretches in order along it. Covered stretches are exact; untracked ones reach
        OVERLAP_M into the covered neighbour. A run nothing covers is one stretch, its points as given."""
        a = np.asarray([p[:2] for p in coords], float)
        cum = _cumulative(a)
        total = float(cum[-1])
        whole = [Stretch([list(p[:2]) for p in coords], None, 0.0, total)]
        if not self.shapes or total <= 0:
            return whole
        dlat = BESIDE_M / M_PER_DEG
        dlon = dlat / math.cos(math.radians(a[0, 1]))
        (w, south), (e, n) = a.min(axis=0), a.max(axis=0)
        near = sorted(int(k) for k in self.tree.query(box(w - dlon, south - dlat, e + dlon, n + dlat)))
        if not near:
            return whole

        kx = M_PER_DEG * math.cos(math.radians(a[0, 1]))

        def project(c):
            return np.column_stack([(c[:, 0] - a[0, 0]) * kx, (c[:, 1] - a[0, 1]) * M_PER_DEG])

        s = np.linspace(0.0, total, int(math.ceil(total / STEP_M)) + 1)
        line = project(a)
        xy = np.column_stack([np.interp(s, cum, line[:, 0]), np.interp(s, cum, line[:, 1])])
        labels = self._labels(xy, s, near, project)
        if (labels < 0).all():
            return whole

        cuts = np.flatnonzero(np.diff(labels)) + 1
        bounds = [0.0, *((s[cuts - 1] + s[cuts]) / 2).tolist(), total]
        parts = [[bounds[i], bounds[i + 1], int(labels[j])] for i, j in enumerate([0, *cuts])]
        for i, p in enumerate(parts):  # a short gap goes to the longer neighbour
            if p[2] < 0 and p[1] - p[0] < GAP_MIN_M:
                sides = [parts[j] for j in (i - 1, i + 1) if 0 <= j < len(parts)]
                p[2] = max(sides, key=lambda q: q[1] - q[0])[2]
        merged = [parts[0]]
        for p in parts[1:]:
            if p[2] == merged[-1][2]:
                merged[-1][1] = p[1]
            else:
                merged.append(p)

        out = []
        for i, (start, end, k) in enumerate(merged):
            if k < 0:
                if i > 0:
                    start -= min(OVERLAP_M, merged[i - 1][1] - merged[i - 1][0])
                if i + 1 < len(merged):
                    end += min(OVERLAP_M, merged[i + 1][1] - merged[i + 1][0])
            out.append(Stretch(line_between(coords, start, end), self.ids[k] if k >= 0 else None, start, end))
        return out
