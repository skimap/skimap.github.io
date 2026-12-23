"""Measured steepness every 10 m along each official run piece, read from the shaped surface."""
from __future__ import annotations

import numpy as np

from tools.surface.area import M_LAT, M_LON, to_xy

SAMPLE_M = 10.0
_END_TOL = 0.05  # metres: an end this close to a sample is not repeated


def sample_along(coords: list[list[float]], step: float = SAMPLE_M) -> np.ndarray:
    """(n, 2) lon/lat at 0, step, 2*step ... metres along the line, then the end point."""
    c = np.asarray([v[:2] for v in coords], float)
    if len(c) == 1:
        return c.copy()
    k = np.array([M_LON * np.cos(np.radians(c[:, 1].mean())), M_LAT])
    seg = np.hypot(*(np.diff(c, axis=0) * k).T)
    cum = np.concatenate([[0.0], np.cumsum(seg)])
    d = np.arange(0.0, cum[-1], step)
    if len(d) and cum[-1] - d[-1] < _END_TOL and len(d) > 1:
        d = d[:-1]
    d = np.append(d, cum[-1])
    return np.stack([np.interp(d, cum, c[:, 0]), np.interp(d, cum, c[:, 1])], axis=1)


def _sampled(features: list[dict]):
    """(id, sample_along points) of every piece that gets a profile, in file order."""
    for f in features:
        g, p = f['geometry'], f['properties']
        if g['type'] == 'LineString' and len(g['coordinates']) and p.get('id') is not None:
            yield str(p['id']), sample_along(g['coordinates'])


def blank_profiles(features: list[dict]) -> dict[str, list[None]]:
    """run_profiles of a surface that covers none of the pieces."""
    return {pid: [None] * len(pts) for pid, pts in _sampled(features)}


def run_profiles(a, sh, features: list[dict]) -> dict[str, list[float | None]]:
    """Piece id -> steepness in percent (rounded to 0.1, climbs negative) at each sample_along point, None off the shaped surface."""
    ny, nx = sh.mask.shape
    out: dict[str, list[float | None]] = {}
    for pid, pts in _sampled(features):
        xy = to_xy(a, pts[:, 0], pts[:, 1])
        ci = np.floor((xy[:, 0] - sh.x0) / sh.cell).astype(int)
        ri = np.floor((xy[:, 1] - sh.y0) / sh.cell).astype(int)
        inside = (ci >= 0) & (ci < nx) & (ri >= 0) & (ri < ny)
        prof: list[float | None] = []
        for ok, r, c in zip(inside, ri, ci):
            v = float(sh.steep[r, c]) if ok and sh.mask[r, c] else float('nan')
            prof.append(round(v * 100, 1) if np.isfinite(v) else None)  # fraction -> percent
        out[pid] = prof
    return out


def merge_profiles(into: dict[str, list[float | None]], more: dict[str, list[float | None]]) -> None:
    """Fill the Nones of `into` from `more`; values already there stay."""
    for pid, prof in more.items():
        have = into.get(pid)
        if have is None:
            into[pid] = list(prof)
        else:
            into[pid] = [h if h is not None else m for h, m in zip(have, prof)]
