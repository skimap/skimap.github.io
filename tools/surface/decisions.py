"""Slope-section decisions from the day server, matched to the segments the build just cut.

A decision remembers a place (its shape), not a segment id: segment ids change when the tracks do.
Each night a decision is matched to whatever segments now lie on its shape and then applied, shown
as drifted, or reported lost."""
import json
import math
from dataclasses import dataclass
from pathlib import Path

import shapely
from shapely import STRtree
from shapely.errors import GEOSException
from shapely.geometry import mapping, shape
from shapely.geometry.base import BaseGeometry

from day.resorts import guess_resort
from tools.surface.officials import verdict

M_PER_DEG = 111320.0
EPS = 1e-9


@dataclass(frozen=True)
class Decision:
    id: str
    shape: BaseGeometry
    accept: bool
    hide: bool
    run: str | None
    signed: int | None
    grade: int | None


@dataclass
class Outcome:
    hidden: set[str]
    edits: dict[str, Decision]
    accepted: set[str]
    status: dict[str, dict]


def _int_or_none(v):
    return v if isinstance(v, int) and not isinstance(v, bool) else None


def _decision(e) -> Decision | None:
    try:
        if not isinstance(e, dict) or not isinstance(e.get('id'), str) or not e['id']:
            return None
        g = e.get('shape')
        if not isinstance(g, dict) or g.get('type') not in ('Polygon', 'MultiPolygon'):
            return None
        geom = shape(g)
        if not geom.is_valid:
            geom = geom.buffer(0)
        if geom.is_empty or geom.area <= 0:
            return None
        run = e.get('run')
        return Decision(e['id'], geom, bool(e.get('accept')), bool(e.get('hide')),
                        run if isinstance(run, str) and run else None,
                        _int_or_none(e.get('signed')), _int_or_none(e.get('grade')))
    except (ValueError, TypeError, KeyError, AttributeError):
        return None


def load_decisions(path: Path | None) -> list[Decision]:
    if path is None or not Path(path).exists():
        return []
    raw = json.loads(Path(path).read_text(encoding='utf-8'))
    if not isinstance(raw, list):
        return []
    return [d for d in map(_decision, raw) if d is not None]


def overlap(a: BaseGeometry, b: BaseGeometry) -> tuple[float, float]:
    """(IoU, area(a ∩ b) / area(a)), both shapes projected to metres around their joint centroid."""
    x0, y0, x1, y1 = (f(v) for f, v in zip((min, min, max, max), zip(a.bounds, b.bounds)))
    lon0, lat0 = (x0 + x1) / 2, (y0 + y1) / 2
    k = math.cos(math.radians(lat0)) * M_PER_DEG

    def metres(xy):
        return (xy - (lon0, lat0)) * (k, M_PER_DEG)

    pa, pb = shapely.transform(a, metres), shapely.transform(b, metres)
    if pa.area <= 0 or pb.area <= 0:
        return 0.0, 0.0
    inter = pa.intersection(pb).area
    union = pa.area + pb.area - inter
    return (inter / union if union > 0 else 0.0), inter / pa.area


def _valid(g: BaseGeometry) -> BaseGeometry:
    """The polygonal part of a repaired shape (a bow-tie segment ring becomes its two lobes)."""
    if g.is_valid:
        return g
    fixed = shapely.make_valid(g)
    if fixed.geom_type in ('Polygon', 'MultiPolygon'):
        return fixed
    parts = [p for p in getattr(fixed, 'geoms', []) if p.geom_type in ('Polygon', 'MultiPolygon')]
    return shapely.union_all(parts) if parts else g.buffer(0)


def _overlap_or_zero(seg: BaseGeometry, d: BaseGeometry) -> tuple[float, float]:
    """overlap(), but a shape GEOS cannot intersect scores 0 instead of failing the whole stage."""
    try:
        return overlap(seg, d)
    except GEOSException:
        return 0.0, 0.0


def match_decisions(decisions: list[Decision], segs: dict[str, BaseGeometry], cfg: dict) -> Outcome:
    out = Outcome(set(), {}, set(), {})
    segs = {k: _valid(g) for k, g in segs.items()}
    ids = list(segs)
    tree = STRtree([segs[i] for i in ids]) if ids else None
    best_iou: dict[str, float] = {}  # segment -> IoU of the decision whose edits it carries
    for d in decisions:
        cand = [ids[i] for i in tree.query(d.shape)] if tree is not None else []
        if d.hide:
            shares = {s: _overlap_or_zero(segs[s], d.shape)[1] for s in cand}
            hit = {s for s, v in shares.items() if v >= cfg['decision_hide_share'] - EPS}
            if hit:
                top = max(hit, key=lambda s: (shares[s], s))
                out.hidden |= hit
                out.status[d.id] = {'seg': top, 'score': round(shares[top], 2), 'status': 'applied'}
            else:
                out.status[d.id] = {'seg': None, 'score': round(max(shares.values(), default=0.0), 2),
                                    'status': 'lost'}
            continue
        ious = {s: _overlap_or_zero(segs[s], d.shape)[0] for s in cand}
        top = max(ious, key=lambda s: (ious[s], s), default=None)
        score = ious[top] if top is not None else 0.0
        if top is None or score < cfg['decision_match_iou']:
            out.status[d.id] = {'seg': None, 'score': round(score, 2), 'status': 'lost'}
            continue
        applied = score >= cfg['decision_accept_iou']
        out.status[d.id] = {'seg': top, 'score': round(score, 2), 'status': 'applied' if applied else 'drift'}
        if score > best_iou.get(top, -1.0):
            if top in out.edits:  # the displaced decision no longer applies anywhere
                out.accepted.discard(top)
                _lose(out, out.edits[top].id, best_iou[top])
            best_iou[top] = score
            out.edits[top] = d
            if applied and d.accept:
                out.accepted.add(top)
        else:
            _lose(out, d.id, score)
    return out


def _lose(out: Outcome, decision_id: str, score: float) -> None:
    """A decision that lost its segment to a better overlap: the studio asks the editor to look again."""
    out.status[decision_id] = {'seg': None, 'score': round(score, 2), 'status': 'lost'}


def merge_status(into: dict, new: dict) -> None:
    for k, v in new.items():
        if k not in into or v['score'] > into[k]['score']:
            into[k] = v


def apply_to_stats(stats: dict[str, dict], out: Outcome) -> dict[str, dict]:
    """Drop the hidden segments (returned) and write the edits into the rest."""
    gone = {s: stats.pop(s) for s in out.hidden if s in stats}
    for s, d in out.edits.items():
        st = stats.get(s)
        if st is None:
            continue
        if d.run is not None:
            st['run'], st['signed'] = d.run, d.signed
        if d.grade is not None:
            st['measured'] = d.grade
        if st.get('measured') is not None:
            avg = st.get('avg')
            v = verdict(st['measured'], st.get('signed'), None if avg is None else avg / 100)
            st['verdict'], st['steps'] = (None, 0) if v is None else (v[0], int(v[1]))
    return gone


def apply_to_features(features: list[dict], out: Outcome) -> list[dict]:
    kept = []
    for f in features:
        sid = f['properties']['id']
        if sid in out.hidden:
            continue
        d = out.edits.get(sid)
        if d is not None and d.grade is not None:
            f['properties']['g'] = d.grade
        kept.append(f)
    return kept


def low_confidence(st: dict, cfg: dict) -> bool:
    return st['passes'] < cfg['decision_low_passes'] or bool(st['rough']) or st['run'] is None


def _round(c, nd=6):
    return round(c, nd) if isinstance(c, float) else [_round(x, nd) for x in c]


def studio_segments(features, stats, hidden_stats, resorts, cfg) -> dict[str, dict]:
    """The studio's view of one area: every segment's shape (hidden ones too), resort and flags."""
    out = {}
    for f in features:
        sid = f['properties']['id']
        hidden = sid in hidden_stats
        st = hidden_stats[sid] if hidden else stats.get(sid)
        if st is None:
            continue
        geom = shape(f['geometry'])
        try:
            geom = geom.simplify(cfg['studio_simplify_deg'], preserve_topology=True)
        except GEOSException:  # an odd ring is kept as it is rather than failing the stage
            pass
        g = mapping(geom)
        lon, lat = st['c']
        entry = {'shape': {'type': g['type'], 'coordinates': _round(g['coordinates'])},
                 'resort': guess_resort([(lat, lon)], resorts), 'low': low_confidence(st, cfg), 'hidden': hidden}
        if hidden:
            entry['stats'] = st
        out[sid] = entry
    return out
