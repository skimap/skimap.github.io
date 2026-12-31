"""Steepness and speed for network edges: phone measurements first, else the stricter of the signed
grade and the terrain model; and the speed model fitted from recorded descents."""
from __future__ import annotations

import math
import statistics
from collections.abc import Callable

import numpy as np

from tools.network import Heights, NetEdge
from tools.routes import typical_grade
from tools.rungroups import M_PER_DEG, _length_m
from tools.surface.profiles import SAMPLE_M, sample_along

SIGN_FLOOR = {'novice': 0.0, 'easy': 0.0, 'intermediate': 25.1, 'advanced': 40.1,
              'expert': 50.1, 'freeride': 50.1, 'extreme': 50.1}
DEM_STEP_M = 15.0        # heights are read this far either side of a sample
MEASURED_SHARE = 0.8     # an edge is measured when at least this share of its samples is
TYPICAL_SHARE = 0.8      # typical grade: the value this share of samples stays within
BIN_PCT = 5.0
MIN_PER_BIN = 20
FALLBACK_MS = 6.0
STEEP_SAMPLES = 10       # the steepest part of an edge is this many samples long: 100 m
SPEED_BINS = 40          # bins of the published speed table: 0 to 200 %


def dem_steepness(lon: np.ndarray, lat: np.ndarray, heights: Heights) -> np.ndarray:
    """Fall-line steepness in % from heights DEM_STEP_M either side of each point; NaN where unknown."""
    lon, lat = np.asarray(lon, float), np.asarray(lat, float)
    dlat = DEM_STEP_M / M_PER_DEG
    dlon = DEM_STEP_M / (M_PER_DEG * np.cos(np.radians(lat)))
    n = len(lon)
    h = np.asarray(heights(np.concatenate([lon + dlon, lon - dlon, lon, lon]),
                           np.concatenate([lat, lat, lat + dlat, lat - dlat])), float)
    gx = (h[:n] - h[n:2 * n]) / (2 * DEM_STEP_M)
    gy = (h[2 * n:3 * n] - h[3 * n:]) / (2 * DEM_STEP_M)
    return np.hypot(gx, gy) * 100


def _percentile(values: list[float], share: float) -> float:
    v = sorted(values)
    return v[min(len(v) - 1, max(0, math.ceil(share * len(v) - 1e-9) - 1))]


def _along(edge: NetEdge, profiles: dict[str, list[float | None]]) -> tuple[np.ndarray, float, list]:
    """The edge's sample points, its length, and the measured steepness (or None) at each."""
    pts = sample_along(edge.coords)
    length = _length_m(edge.coords)
    t = np.minimum(np.arange(len(pts)) * SAMPLE_M, length)
    t[-1] = length
    span = edge.spans[0]
    d = span.d1 - t if edge.reverse else span.d0 + t
    d = np.clip(d, min(span.d0, span.d1), max(span.d0, span.d1))
    prof = profiles.get(span.piece) or []
    measured: list[float | None] = []
    for x in d:
        i = int(x // SAMPLE_M)
        measured.append(prof[i] if prof and i < len(prof) else None)
    return pts, length, measured


def climb_edge(edge: NetEdge, profiles: dict[str, list[float | None]]) -> float:
    """Metres climbed along a ski edge, from the measured steepness where it is negative."""
    if not edge.spans:
        return 0.0
    _, length, measured = _along(edge, profiles)
    steps = np.diff(np.minimum(np.arange(len(measured)) * SAMPLE_M, length), append=length)
    return float(sum(-m / 100 * s for m, s in zip(measured, steps) if m is not None and m < 0))


def grade_edge(edge: NetEdge, profiles: dict[str, list[float | None]], difficulty: dict[str, str | None],
               heights: Heights | None) -> tuple[float | None, bool]:
    """(typical grade %, estimated?) of a ski edge. None when no sample has any value."""
    if not edge.spans:
        return None, True
    pts, _, measured = _along(edge, profiles)
    n = len(pts)
    floors = [SIGN_FLOOR[difficulty.get(s.piece)] for s in edge.spans if difficulty.get(s.piece) in SIGN_FLOOR]
    floor = max(floors) if floors else None
    dem = None
    if heights is not None and any(m is None for m in measured):
        dem = dem_steepness(pts[:, 0], pts[:, 1], heights)
    values: list[float] = []
    for k, m in enumerate(measured):
        if m is not None:
            values.append(max(float(m), 0.0))  # a climb counts as flat
            continue
        g = float(dem[k]) if dem is not None and not math.isnan(dem[k]) else None
        if g is not None and floor is not None:
            values.append(max(g, floor))
        elif g is not None:
            values.append(g)
        elif floor is not None:
            values.append(floor)
    est = sum(m is not None for m in measured) < MEASURED_SHARE * n
    if not values:
        return None, est
    return round(_percentile(values, TYPICAL_SHARE), 1), est


def steepest_part(edge: NetEdge, profiles: dict[str, list[float | None]],
                  heights: Heights | None) -> tuple[int, int] | None:
    """(grade %, metres from the start) of the steepest 100 m of a ski edge: height lost along the line, measured where
    phones were, else from the terrain model. None when no 100 m of it are known from end to end."""
    if not edge.spans:
        return None
    pts, length, measured = _along(edge, profiles)
    n = min(int(length / SAMPLE_M + 1e-3), len(pts) - 1)  # whole samples: the last one may be shorter
    if n < STEEP_SAMPLES:
        return None
    grade = np.array([math.nan if m is None else m for m in measured[:n]], float)
    unknown = np.isnan(grade)
    if heights is not None and unknown.any():
        z = np.asarray(heights(pts[:n + 1, 0], pts[:n + 1, 1]), float)
        grade[unknown] = ((z[:-1] - z[1:]) / SAMPLE_M * 100)[unknown]
    mean = np.convolve(grade, np.ones(STEEP_SAMPLES), 'valid') / STEEP_SAMPLES
    if np.isnan(mean).all():
        return None
    k = int(np.nanargmax(np.round(mean, 6)))
    return max(0, round(float(mean[k]))), round(k * SAMPLE_M)


def speed_model(descents: list[dict]) -> Callable[[float | None], float]:
    """Speed (m/s) for a typical grade: median of length / duration in 5% bins, thin bins borrowing
    from neighbouring bins. None, or too few descents overall, gives the overall median or 6 m/s."""
    bins: dict[int, list[float]] = {}
    for dsc in descents:
        g = typical_grade(dsc.get('prof'))
        length = _length_m(dsc['track'])
        if g is None or not dsc.get('dur') or length <= 0:
            continue
        bins.setdefault(int(g // BIN_PCT), []).append(length / dsc['dur'])
    total = sum(len(v) for v in bins.values())
    if total < MIN_PER_BIN:
        return lambda grade: FALLBACK_MS
    overall = statistics.median(s for v in bins.values() for s in v)
    lo, hi = min(bins), max(bins)
    cache: dict[int, float] = {}

    def speed(grade: float | None) -> float:
        if grade is None:
            return overall
        b = int(max(grade, 0.0) // BIN_PCT)
        if b not in cache:
            r = 0
            while True:
                pool = [s for k in range(b - r, b + r + 1) for s in bins.get(k, [])]
                if len(pool) >= MIN_PER_BIN or (b - r <= lo and b + r >= hi):
                    break
                r += 1
            cache[b] = statistics.median(pool) if pool else overall
        return cache[b]

    return speed


def speed_table(speed: Callable[[float | None], float]) -> dict:
    """The model as published: the speed for an unknown grade, and at the middle of each bin."""
    return {'format': 1, 'overall': round(speed(None), 3),
            'bins': [round(speed(k * BIN_PCT + BIN_PCT / 2), 3) for k in range(SPEED_BINS)]}


def _is_speed(v) -> bool:
    return type(v) in (int, float) and math.isfinite(v) and v > 0


def keep_still(new: dict, old: dict | None, tolerance: float = 0.05) -> dict:
    """`new`, with each speed of the published table `old` kept while the time over the same distance
    differs from it by `tolerance` or less: route files then change only when a time really moves.
    Compared with what was published, not with the last fit, so slow drift still gets through."""
    if not (isinstance(old, dict) and old.get('format') == 1 and isinstance(old.get('bins'), list)
            and len(old['bins']) == SPEED_BINS and all(map(_is_speed, [old.get('overall'), *old['bins']]))):
        return new

    def still(n: float, o: float) -> float:
        return o if abs(o / n - 1) <= tolerance + 1e-9 else n

    return {'format': 1, 'overall': still(new['overall'], old['overall']),
            'bins': [still(n, o) for n, o in zip(new['bins'], old['bins'])]}


def table_speed(table: dict) -> Callable[[float | None], float]:
    """The speed (m/s) for a typical grade, read from a speed table."""
    def speed(grade: float | None) -> float:
        if grade is None:
            return table['overall']
        return table['bins'][min(int(max(grade, 0.0) // BIN_PCT), SPEED_BINS - 1)]

    return speed
