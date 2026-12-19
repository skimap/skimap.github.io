"""Trim and cut as instructions over an untouched original.

`Edits = {"keep": [a, b] | None, "cuts": [[a, b], ...]}`: inclusive indices into the track's flattened
point list (its pieces concatenated in order). The original is never changed; the build replays the
instructions. Generic over the point type.
"""
from datetime import datetime, timezone

MAX_CUTS = 50


class EditError(Exception):
    """code: bad_edits | nothing_left"""

    def __init__(self, code):
        super().__init__(code)
        self.code = code


def _index(v, total):
    if isinstance(v, bool) or not isinstance(v, int) or not 0 <= v < total:
        raise EditError("bad_edits")
    return v


def _pair(v, total):
    if not isinstance(v, (list, tuple)) or len(v) != 2:
        raise EditError("bad_edits")
    a, b = _index(v[0], total), _index(v[1], total)
    if a > b:
        raise EditError("bad_edits")
    return [a, b]


def normalize_edits(raw, lengths):
    """The canonical Edits for `raw` over pieces of the given lengths, or None when it changes nothing.
    EditError bad_edits for anything malformed or out of range; nothing_left when no output piece
    would have 2 points."""
    if not isinstance(raw, dict) or set(raw) - {"keep", "cuts"}:
        raise EditError("bad_edits")
    total = sum(lengths)
    keep = raw.get("keep")
    cuts = raw.get("cuts", [])
    if not isinstance(cuts, (list, tuple)) or len(cuts) > MAX_CUTS:
        raise EditError("bad_edits")
    keep = None if keep is None else _pair(keep, total)
    cuts = [_pair(c, total) for c in cuts]
    lo, hi = keep if keep else (0, total - 1)
    last = -1
    for a, b in cuts:
        if a < lo or b > hi or a <= last:
            raise EditError("bad_edits")
        last = b
    if keep == [0, total - 1]:
        keep = None
    if keep is None and not cuts:
        return None
    edits = {"keep": keep, "cuts": cuts}
    if not apply_edits([list(range(n)) for n in lengths], edits):
        raise EditError("nothing_left")
    return edits


def apply_edits(pieces, edits):
    """[(source piece index, points)]: the maximal runs of kept points that cross neither a piece boundary
    nor a cut. Runs under 2 points are dropped (no 1-point piece is ever emitted)."""
    keep = (edits or {}).get("keep")
    cuts = (edits or {}).get("cuts") or []
    out, i, c, base = [], 0, 0, 0
    for source, piece in enumerate(pieces):
        run = []
        for j, p in enumerate(piece):
            i = base + j
            while c < len(cuts) and cuts[c][1] < i:
                c += 1
            gone = (keep is not None and not keep[0] <= i <= keep[1]) or (c < len(cuts) and cuts[c][0] <= i)
            if gone:
                if len(run) >= 2:
                    out.append((source, run))
                run = []
            else:
                run.append(p)
        if len(run) >= 2:
            out.append((source, run))
        base += len(piece)
    return out


def pieces_to_gpx(pieces):
    """GPX 1.1 bytes, creator `siterkep`, one <trkseg> per piece of (lat, lon, ele or None, unix time or None);
    <time> is written only for a point that has one."""
    rows = []
    for piece in pieces:
        rows.append("<trkseg>")
        for p in piece:
            lat, lon, ele, t = p[0], p[1], p[2], p[3]
            e = "" if ele is None else f"<ele>{ele:.1f}</ele>"
            tm = "" if t is None else "<time>%s</time>" % datetime.fromtimestamp(
                int(t), timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            rows.append(f'<trkpt lat="{lat:.7f}" lon="{lon:.7f}">{e}{tm}</trkpt>')
        rows.append("</trkseg>")
    return ('<?xml version="1.0" encoding="UTF-8"?>\n'
            '<gpx version="1.1" creator="siterkep" xmlns="http://www.topografix.com/GPX/1/1">'
            "<trk>" + "".join(rows) + "</trk></gpx>\n").encode("utf-8")
