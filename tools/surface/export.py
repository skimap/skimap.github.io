"""Publishable forms of a shaped surface: wash tiles, contour/segment/break vectors, per-segment numbers."""
from __future__ import annotations

import io
import math

import numpy as np
from PIL import Image
from scipy import ndimage
from shapely.geometry import LineString, MultiLineString, MultiPolygon, Polygon, mapping
from shapely.ops import linemerge
from skimage.measure import find_contours

from tools.surface.area import M_LAT, M_LON, to_lonlat
from tools.surface.colors import FLAT_RGB, RISE_BELOW, RISE_RGB, SHADES, grade_of_steepness, shade_index
from tools.surface.officials import verdict
from tools.surface.segments import heading_at_middle

TILE = 512
ALPHA = 0.82
THIN_ALPHA = 0.45
STRIPE_PERIOD, STRIPE_WIDTH, STRIPE_BLEND = 16, 4, 0.6
NO_DATA_RGB = (150, 150, 150)
FLAT_SHARE = 0.75  # of the flat areas' colour in their middle; the steepness shows through
FLAT_FADE_M = 12  # the colour fades over this far on both sides of a flat area's border with a slope
PALETTE = np.array([[int(h[i:i + 2], 16) for i in (1, 3, 5)] for h in SHADES], np.float64)
BREAK_REACH_CELLS = 1.5
SHAPE_SIGMA = 0.8
ARROW_EVERY_M = 40
DARK_SHADES = (2, 4, 5, 6, 7)  # of SHADES: a white arrow reads better on these
LINE_MAX_POINTS = 12


def _smoothstep(lo, hi, v):
    t = np.clip((v - lo) / (hi - lo), 0.0, 1.0)
    return t * t * (3 - 2 * t)


# ---------------------------------------------------------------- wash tiles

def flat_share(segs, labels, cell: float, hidden: frozenset[str] = frozenset()) -> np.ndarray | None:
    """How much of the flat areas' colour each cell takes, 0..1, or None without one. It fades into the slopes
    around them; at the edge of the skied ground it does not."""
    flat = np.isin(labels, [i for i, sg in enumerate(segs)
                            if sg.kind == 'hub' and _has_numbers(sg) and sg.id not in hidden])
    if not flat.any():
        return None
    out = np.zeros(labels.shape, np.float32)
    pad = int(FLAT_FADE_M / cell) + 2  # further off nothing changes
    sl = tuple(slice(max(int(v.min()) - pad, 0), int(v.max()) + pad + 1) for v in np.nonzero(flat))
    flat, slope = flat[sl], (labels[sl] >= 0) & ~flat[sl]
    to_flat = ndimage.distance_transform_edt(~flat) * cell
    to_slope = ndimage.distance_transform_edt(~slope) * cell if slope.any() else np.inf
    # ground that no segment holds takes the colour only right beside a flat area
    out[sl] = np.where(to_flat < FLAT_FADE_M, _smoothstep(-FLAT_FADE_M, FLAT_FADE_M, to_slope - to_flat), 0.0)
    return out


def _tile_axes(z, x, y):
    """Lon of each pixel column centre and lat of each pixel row centre, plus global pixel indices."""
    n = TILE * 2 ** z
    gx = x * TILE + np.arange(TILE)
    gy = y * TILE + np.arange(TILE)
    lon = (gx + 0.5) / n * 360.0 - 180.0
    lat = np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * (gy + 0.5) / n))))
    return lon, lat, gx, gy


def _layer_rgba(a, sh, lon, lat):
    """Bilinear colour and alpha of one area over a tile's pixels, or None when it misses."""
    ny, nx = sh.mask.shape
    xs = (lon - a.lon0) * M_LON * math.cos(math.radians(a.lat0))
    ys = (lat - a.lat0) * M_LAT
    cols = (xs - sh.x0) / sh.cell - 0.5
    rows = (ys - sh.y0) / sh.cell - 0.5
    c0, c1 = int(math.floor(cols.min())) - 1, int(math.ceil(cols.max())) + 2
    r0, r1 = int(math.floor(rows.min())) - 1, int(math.ceil(rows.max())) + 2
    if c1 <= 0 or r1 <= 0 or c0 >= nx or r0 >= ny:
        return None
    c0, c1, r0, r1 = max(c0, 0), min(c1, nx), max(r0, 0), min(r1, ny)
    sl = (slice(r0, r1), slice(c0, c1))
    edge = np.asarray(sh.edge[sl], np.float64)
    if edge.max() <= 0.45:
        return None
    rr, cc = np.meshgrid(rows - r0, cols - c0, indexing='ij')
    pos = [rr, cc]

    def samp(v):
        return ndimage.map_coordinates(v, pos, order=1, mode='constant', cval=0.0)

    e = samp(edge)
    alpha = ALPHA * 255 * _smoothstep(0.45, 0.55, e)
    if not (alpha > 0).any():
        return None
    steep_raw = np.asarray(sh.steep[sl], np.float64)
    ok = np.isfinite(steep_raw)
    num = samp(np.where(ok, steep_raw, 0.0))
    den = samp(ok.astype(np.float64))
    has = den > 0.25
    steep = np.where(has, num / np.where(has, den, 1.0), 0.0)
    rgb = np.where(has[..., None], PALETTE[shade_index(steep)], np.array(NO_DATA_RGB, np.float64))
    rgb = np.where((has & (steep < RISE_BELOW))[..., None], np.array(RISE_RGB, np.float64), rgb)
    if sh.flat is not None:
        share = FLAT_SHARE * samp(np.asarray(sh.flat[sl], np.float64))[..., None]
        rgb = rgb * (1 - share) + np.array(FLAT_RGB, np.float64) * share
    thin = samp(np.asarray(sh.thin[sl] | sh.dem_fill[sl], np.float64)) > 0.5
    thin |= ~has
    alpha = np.where(thin, alpha * THIN_ALPHA, alpha)
    return rgb, alpha, thin


def wash_tile(z: int, x: int, y: int, layers) -> bytes | None:
    lon, lat, gx, gy = _tile_axes(z, x, y)
    rgb = np.zeros((TILE, TILE, 3))
    alpha = np.zeros((TILE, TILE))
    thin = np.zeros((TILE, TILE), bool)
    for a, sh in layers:
        got = _layer_rgba(a, sh, lon, lat)
        if got is None:
            continue
        r, al, th = got
        win = al > alpha
        rgb[win], alpha[win], thin[win] = r[win], al[win], th[win]
    a8 = np.rint(alpha).astype(np.uint8)
    if not a8.any():
        return None
    stripe = thin & (((gx[None, :] + gy[:, None]) % STRIPE_PERIOD) < STRIPE_WIDTH)
    rgb = np.where(stripe[..., None], rgb * (1 - STRIPE_BLEND) + 255.0 * STRIPE_BLEND, rgb)
    out = np.dstack([np.rint(rgb).astype(np.uint8), a8])
    buf = io.BytesIO()
    Image.fromarray(out, 'RGBA').save(buf, 'PNG')
    return buf.getvalue()


def merge_tiles(first: bytes, second: bytes) -> bytes:
    """Two finished wash tiles of different areas over one tile: each pixel keeps the more opaque one."""
    a = np.asarray(Image.open(io.BytesIO(first)).convert('RGBA'))
    b = np.asarray(Image.open(io.BytesIO(second)).convert('RGBA'))
    out = np.where((b[..., 3] > a[..., 3])[..., None], b, a)
    buf = io.BytesIO()
    Image.fromarray(out, 'RGBA').save(buf, 'PNG')
    return buf.getvalue()


def wash_tile_ids(a, sh, z: int) -> set[tuple[int, int]]:
    """Tiles at zoom z that touch the area's mask. Blocks of the mask are tested by their corners."""
    block = 16
    ny, nx = sh.mask.shape
    py, px = (-ny) % block, (-nx) % block
    m = np.pad(sh.mask, ((0, py), (0, px)))
    occ = m.reshape(m.shape[0] // block, block, m.shape[1] // block, block).any(axis=(1, 3))
    br, bc = np.nonzero(occ)
    if len(br) == 0:
        return set()
    ids = set()
    n = 2 ** z
    for dr in (0, block):
        for dc in (0, block):
            x = sh.x0 + (bc * block + dc) * sh.cell
            yv = sh.y0 + (br * block + dr) * sh.cell
            lon, lat = to_lonlat(a, x, yv)
            fx = (lon + 180) / 360 * n
            fy = (1 - np.arcsinh(np.tan(np.radians(lat))) / np.pi) / 2 * n
            ids.update(zip(np.floor(fx).astype(int).tolist(), np.floor(fy).astype(int).tolist()))
    return ids


# ---------------------------------------------------------------- vectors

def chaikin(pts: np.ndarray, rounds: int = 3, closed: bool = False) -> np.ndarray:
    for _ in range(rounds):
        if len(pts) < 3:
            break
        p, q = pts[:-1], pts[1:]
        mid = np.empty((2 * len(p), 2))
        mid[0::2] = 0.75 * p + 0.25 * q
        mid[1::2] = 0.25 * p + 0.75 * q
        pts = np.vstack([pts[:1], mid, pts[-1:]]) if not closed else np.vstack([mid, mid[:1]])
    return pts


def _lonlat(a, sh, rc: np.ndarray) -> list[list[float]]:
    """Index-space (row, col) points to [lon, lat] with 7 decimals."""
    x = sh.x0 + (rc[:, 1] + 0.5) * sh.cell
    y = sh.y0 + (rc[:, 0] + 0.5) * sh.cell
    lon, lat = to_lonlat(a, x, y)
    return np.round(np.stack([lon, lat], axis=1), 7).tolist()


def _feature(geom, props=None):
    return {'type': 'Feature', 'geometry': geom, 'properties': props or {}}


CONTOUR_BLOCK = 256  # rows per block


def _level_lines(zc, mask, e0: int, step: int):
    """{level: [lines in (row, col)]} of the cropped grid. The grid is cut into row blocks that share
    one row; a block only scans the levels its heights span, and lines cut at a block edge are joined
    again (both sides compute the same crossings on the shared row)."""
    ny = zc.shape[0]
    pieces: dict[int, list] = {}
    for r0 in range(0, max(ny - 1, 1), CONTOUR_BLOCK):
        r1 = min(r0 + CONTOUR_BLOCK + 1, ny)
        mb = mask[r0:r1]
        if not mb.any():
            continue
        zb = zc[r0:r1].astype(np.float64)
        zv = zb[mb]
        lo = math.ceil(zv.min() / step) * step
        hi = math.floor(zv.max() / step) * step
        for e in range(int(lo), int(hi) + 1, step):
            for line in find_contours(zb, e, mask=mb):
                pieces.setdefault(e, []).append(line + (r0, 0))
    out = {}
    for e, lines in pieces.items():
        if len(lines) > 1:
            merged = linemerge(MultiLineString([[tuple(np.round(p, 4)) for p in ln] for ln in lines]))
            lines = [np.asarray(g.coords) for g in getattr(merged, 'geoms', [merged])]
        out[e] = lines
    return out


def contour_features(a, sh, cfg) -> list[dict]:
    inside = sh.edge > cfg['contour_inside']
    ok = inside & np.isfinite(sh.z)
    if not ok.any():
        return []
    rr = np.flatnonzero(ok.any(axis=1))
    cc = np.flatnonzero(ok.any(axis=0))
    r0, r1, c0, c1 = max(rr[0] - 1, 0), rr[-1] + 2, max(cc[0] - 1, 0), cc[-1] + 2
    mask = ok[r0:r1, c0:c1]
    zc = np.where(mask, sh.z[r0:r1, c0:c1], np.float32(0)).astype(np.float32)
    del inside, ok
    out = []
    for e, lines in sorted(_level_lines(zc, mask, 0, int(cfg['contour_step_m'])).items()):
        for line in lines:
            if len(line) < 4:
                continue
            line = chaikin(line + (r0, c0), 3)
            out.append(_feature({'type': 'LineString', 'coordinates': _lonlat(a, sh, line)},
                                {'e': int(e), 'm': int(e % cfg['contour_major_m'] == 0)}))
    return out


def _boxes(labels):
    """Bounding slices of every segment label in one pass (segment i at index i)."""
    return ndimage.find_objects(np.asarray(labels, np.int64) + 1) if labels.size else []


def _rings(labels, i, box, pad=3):
    """Closed contours (row, col) of one segment's smoothed shape, in full-grid indices."""
    if box is None:
        return []
    ny, nx = labels.shape
    r0, r1 = max(box[0].start - pad, 0), min(box[0].stop + pad, ny)
    c0, c1 = max(box[1].start - pad, 0), min(box[1].stop + pad, nx)
    m = np.pad((labels[r0:r1, c0:c1] == i).astype(float), 1)
    sm = ndimage.gaussian_filter(m, SHAPE_SIGMA)
    out = []
    for line in find_contours(sm, 0.5):
        if len(line) >= 4 and np.allclose(line[0], line[-1]):
            out.append(line - 1 + (r0, c0))
    return out


def _polygon(rings):
    """Outer rings and holes by nesting depth; shapely geometry or None."""
    polys = sorted((Polygon(r[:, ::-1]) for r in rings), key=lambda p: -p.area)
    polys = [p for p in polys if p.is_valid and p.area > 0] or [p.buffer(0) for p in polys if p.area > 0]
    outers = []  # [outer polygon, [holes]]
    depth = []
    for p in polys:
        cont = [k for k, q in enumerate(polys[:len(depth)]) if q.contains(p)]
        depth.append(len(cont))
        if len(cont) % 2 == 0:
            outers.append([p, []])
        else:
            parent = polys[cont[-1]]
            for o in outers:
                if o[0] is parent:
                    o[1].append(p)
    if not outers:
        return None
    parts = [Polygon(o.exterior.coords, [h.exterior.coords for h in holes]) for o, holes in outers]
    return parts[0] if len(parts) == 1 else MultiPolygon(parts)


def _to_lonlat_geom(a, sh, geom):
    def conv(coords):
        rc = np.array(coords)[:, ::-1]
        return _lonlat(a, sh, rc)
    g = mapping(geom)
    if g['type'] == 'Polygon':
        return {'type': 'Polygon', 'coordinates': [conv(r) for r in g['coordinates']]}
    return {'type': 'MultiPolygon', 'coordinates': [[conv(r) for r in poly] for poly in g['coordinates']]}


def _has_numbers(sg) -> bool:
    """A segment with no average (no phone fit and no terrain-model fill) is not published."""
    return bool(np.isfinite(sg.avg))


def segment_features(a, segs, labels, sh) -> list[dict]:
    out = []
    boxes = _boxes(labels)
    for i, sg in enumerate(segs):
        if not _has_numbers(sg):
            continue
        geom = _polygon(_rings(labels, i, boxes[i] if i < len(boxes) else None))
        if geom is None:
            continue
        up = {} if sg.up is None else {'u': 1}
        flat = {'f': 1} if sg.kind == 'hub' else {}  # flat ground where slopes meet: the map marks it
        out.append(_feature(_to_lonlat_geom(a, sh, geom), {'id': sg.id, 'r': int(sg.rough), **up, **flat}))
    return out


def _spaced(a, sh, labels, i, box, heading: float, every: float):
    """Points about `every` metres apart along segment i: [((row, col), bearing)]. Its cells are cut into
    equal stretches along the heading; each point is the cell nearest a stretch's centre, and points
    towards the next one."""
    if box is None:
        return []
    rc = np.argwhere(labels[box] == i) + (box[0].start, box[1].start)
    if not len(rc):
        return []
    h = math.radians(heading)
    s = (rc[:, 1] * math.sin(h) + rc[:, 0] * math.cos(h)) * sh.cell  # metres along the heading
    span = float(s.max() - s.min())
    n = max(1, round(span / every))
    which = np.minimum(((s - s.min()) / (span / n or 1)).astype(int), n - 1)
    parts = [rc[which == k] for k in range(n) if (which == k).any()]
    mids = np.array([p.mean(axis=0) for p in parts])
    out = []
    for k, p in enumerate(parts):
        d = mids[min(k + 1, len(parts) - 1)] - mids[max(k - 1, 0)]  # (north, east) in cells
        b = heading if not d.any() else math.degrees(math.atan2(d[1], d[0]))
        near = p[np.argmin(((p - mids[k]) ** 2).sum(axis=1))]
        out.append((near, int(round(b)) % 360))
    return out


def arrow_features(a, segs, labels, sh) -> list[dict]:
    """Direction marks of the drawn segments, with the compass bearing `b` of travel and the kind `k`: along an
    uphill one a point every ARROW_EVERY_M ('u'); else one at the middle of the centre line, 'a' or, for a
    two-way link, '2', with the segment's length `len` and `w` 1 where the shade asks for a white one. A hub has
    no direction."""
    out, boxes = [], None
    for i, sg in enumerate(segs):
        if sg.kind == 'hub' or not _has_numbers(sg):
            continue
        if sg.up is None:
            out.append(_middle_arrow(a, sg))
            continue
        boxes = boxes or _boxes(labels)
        box = boxes[i] if i < len(boxes) else None
        for rc, b in _spaced(a, sh, labels, i, box, sg.heading, ARROW_EVERY_M):
            out.append(_feature({'type': 'Point', 'coordinates': _lonlat(a, sh, rc[None].astype(float))[0]},
                                {'id': sg.id, 'b': b, 'k': 'u'}))
    return out


def _centre_line(a, line) -> list[list[float]]:
    """The centre line as at most LINE_MAX_POINTS [lon, lat], for the tilt arrows."""
    tolerance, simple = 1.0, LineString(line)
    while len(simple.coords) > LINE_MAX_POINTS:
        simple, tolerance = LineString(line).simplify(tolerance), tolerance * 1.5
    x, y = np.asarray(simple.coords).T
    return np.round(np.stack(to_lonlat(a, x, y), axis=1), 5).tolist()


def _middle_arrow(a, sg) -> dict:
    d = np.r_[0.0, np.cumsum(np.hypot(*np.diff(sg.line, axis=0).T))]
    x, y = (np.interp(d[-1] / 2, d, sg.line[:, k]) for k in (0, 1))
    lon, lat = to_lonlat(a, x, y)
    # a rough segment's wash is faded, so it is light whatever its steepness
    dark = not sg.rough and sg.avg >= RISE_BELOW and int(shade_index(sg.avg)) in DARK_SHADES
    return _feature({'type': 'Point', 'coordinates': [round(float(lon), 7), round(float(lat), 7)]},
                    {'id': sg.id, 'b': int(round(heading_at_middle(sg.line))) % 360,
                     'k': '2' if sg.kind == 'link' else 'a', 'len': int(round(sg.length_m)), 'w': int(dark)})


def break_features(a, segs, labels, sh, hidden: frozenset[str] = frozenset()) -> list[dict]:
    """Lines between neighbouring segments; a hidden segment counts as not shown. None around a flat area: its
    colour fades into the slopes."""
    ny, nx = labels.shape
    reach = int(math.ceil(BREAK_REACH_CELLS))
    offs = [(dr, dc) for dr in range(-reach, reach + 1) for dc in range(-reach, reach + 1)
            if dr * dr + dc * dc <= BREAK_REACH_CELLS ** 2 + 1e-9]
    out = []
    boxes = _boxes(labels)
    shown = [_has_numbers(sg) and sg.id not in hidden and sg.kind != 'hub' for sg in segs]
    for i in range(len(segs)):
        if not shown[i]:
            continue
        for ring in _rings(labels, i, boxes[i] if i < len(boxes) else None):
            r = np.clip(np.rint(ring[:, 0]).astype(int), 0, ny - 1)
            c = np.clip(np.rint(ring[:, 1]).astype(int), 0, nx - 1)
            near = {}  # other label -> bool flag per vertex
            for dr, dc in offs:
                lab = labels[np.clip(r + dr, 0, ny - 1), np.clip(c + dc, 0, nx - 1)]
                for j in np.unique(lab[(lab > i)]):  # pairs written once: higher label only
                    if not shown[j]:
                        continue
                    near.setdefault(int(j), np.zeros(len(ring), bool))[lab == j] = True
            for j, flag in sorted(near.items()):
                for line in _runs(ring, flag):
                    out.append(_feature({'type': 'LineString', 'coordinates': _lonlat(a, sh, line)}))
    return out


def _runs(ring, flag):
    """Maximal stretches of a closed ring where flag holds (the ring's last point repeats its first)."""
    pts, f = ring[:-1], flag[:-1]
    n = len(pts)
    if not f.any():
        return []
    if f.all():
        return [ring]
    start = int(np.flatnonzero(~f)[0])
    pts, f = np.roll(pts, -start, axis=0), np.roll(f, -start)
    runs, cur = [], []
    for k in range(n):
        if f[k]:
            cur.append(pts[k])
        elif cur:
            runs.append(cur)
            cur = []
    if cur:
        runs.append(cur)
    return [np.array(r) for r in runs if len(r) >= 2]


# ---------------------------------------------------------------- numbers

def _r(v, nd=0):
    return None if v is None or not np.isfinite(v) else round(float(v), nd)


def segment_stats(a, segs, matches) -> dict[str, dict]:
    out = {}
    for sg in segs:
        if not _has_numbers(sg):
            continue
        m = matches.get(sg.id)
        run = m.run if m else None
        signed = run.grade if run is not None else None
        measured = grade_of_steepness(sg.steepest) if np.isfinite(sg.steepest) else None
        v = None if measured is None else verdict(measured, signed, sg.avg)
        lon, lat = to_lonlat(a, *sg.centre)
        tilt = sg.tilt
        out[sg.id] = {
            'avg': _r(sg.avg * 100, 1), 'max': _r(sg.steepest * 100, 1),
            'tilt': None if tilt is None else _r(tilt * 100, 1),
            'drop': None if tilt is None else int(round(abs(tilt) * sg.width_m)),
            'len': int(round(sg.length_m)), 'width': int(round(sg.width_m)),
            'passes': int(sg.passes), 'rough': bool(sg.rough),
            'c': [round(float(lon), 6), round(float(lat), 6)],
            'heading': int(round(sg.heading)) % 360,
            'fall': None if sg.fall is None else int(round(sg.fall)) % 360,
            'run': None if run is None else run.label or run.name or None,
            'signed': signed, 'measured': measured,
            'verdict': None if v is None else v[0], 'steps': 0 if v is None else int(v[1]),
            'k': None if m is None or m.k is None else int(m.k),
            'n': None if m is None or m.n is None else int(m.n),
            'ends': list(sg.ends),
            'time_s': None if sg.time_s is None else int(round(sg.time_s)),
            'd': [int(d) for d in sg.descents],  # the descents that make it up: tracks to report
        }
        if tilt is not None and sg.line is not None:
            out[sg.id]['line'] = _centre_line(a, sg.line)
        if sg.kind != 'run':
            out[sg.id]['kind'] = sg.kind  # 'link' or 'hub'
        if sg.up is not None:
            out[sg.id]['up'] = int(round(sg.up))  # metres climbed
    return out
