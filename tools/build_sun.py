"""Build sun.bin: per-resort skyline horizons and slope aspects along every ski edge.

    python -m tools.build_sun SITE_DIR [--dem real|synthetic] [--no-trees]

builds SITE_DIR/v/<version>/sun.bin from the site's routes.json and lists it as "sun" in latest.json.
"""
import argparse
import gzip
import hashlib
import json
import math
import sys
from datetime import date, datetime, timedelta, timezone
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

import numpy as np
from scipy.spatial import cKDTree

from tools.canopy import CanopyUnavailable
from tools.build_hillshade import dem_heights
from tools.canopy import eth_canopy_heights
from tools.offline_index import ASSIGN_KM, _km_between, load_resorts
from tools.sun_format import (ResortSun, encode_block, pack_cached, quant_aspect, quant_horizon, sun_area_bytes,  # noqa: F401
                              sun_entry, unpack_cached, write_sun, write_sun_blocks)
from tools.sun_horizon import DIRS, FAR_M, Grid, LocalFrame, aspect_deg, horizon_angles, near_ground

Heights = Callable[[np.ndarray, np.ndarray], np.ndarray]
CanopyFetch = Callable[[np.ndarray, np.ndarray], "np.ndarray | None"]

TERRAIN_STEP_M, CANOPY_STEP_M, CANOPY_MARGIN_M = 30.0, 10.0, 300.0
PISTE_CLEAR_M = 12.0   # the ETH model is smooth and puts 20-30 m trees over open pistes; a piste is cleared ground
CHUNK_ROWS = 256
WARN_BYTES = 300_000
FALLBACK_SPACING_M = 30.0
# Bump SUN_VERSION whenever build_resort, encode_block, the hard-cap fallback rule or any helper or constant they
# use changes (PISTE_CLEAR_M, TERRAIN_STEP_M, CANOPY_STEP_M, CANOPY_MARGIN_M, sun_horizon's FAR_M/DIRS/
# horizon_angles/near_ground, the sun_format quantisers, resample, clear_canopy_near_edges). It is part of every
# key and of CACHE_PREFIX, so older objects are then ignored.
SUN_VERSION = 1
CACHE_PREFIX = f"sun/v{SUN_VERSION}/"
RETRY_DAYS = 7  # a block built terrain-only (canopy asked for, not served) is kept this long, then retried
INFO_KEYS = {"name", "lat", "lon", "elev", "tz", "trees", "bbox", "spacing", "samples"}
SPACING_M = 20.0
M_PER_DEG = math.radians(1) * 6371008.8


@dataclass
class SkiEdge:
    index: int
    name: str | None
    coords: list  # (lon, lat)


def ski_edges(routes: dict) -> list[SkiEdge]:
    out = []
    for i, e in enumerate(routes["edges"]):
        if e[2] == 1:
            out.append(SkiEdge(i, routes["runs"][e[6]][0], [tuple(p) for p in routes["geoms"][e[7]]]))
    return out


def resample(coords, spacing_m: float) -> np.ndarray:
    """Points every spacing_m along the line, both ends kept; a line under 1 m gives its first point."""
    pts = np.asarray(coords, dtype=float)
    kx = M_PER_DEG * math.cos(math.radians(pts[0, 1]))
    seg = np.hypot(np.diff(pts[:, 0]) * kx, np.diff(pts[:, 1]) * M_PER_DEG)
    cum = np.concatenate([[0.0], np.cumsum(seg)])
    total = float(cum[-1])
    if total < 1.0:
        return pts[:1].copy()
    at = np.append(np.arange(0.0, total, spacing_m), total)
    return np.stack([np.interp(at, cum, pts[:, 0]), np.interp(at, cum, pts[:, 1])], axis=1)


def assign_resorts(edges: list[SkiEdge], resorts: dict[str, list[float]]) -> dict[str, list[SkiEdge]]:
    out: dict[str, list[SkiEdge]] = {name: [] for name in resorts}
    for e in edges:
        lon, lat = e.coords[len(e.coords) // 2]
        best = min(((_km_between(lat, lon, p[0], p[1]), name) for name, p in resorts.items()),
                   default=None)
        if best is not None and best[0] <= ASSIGN_KM:
            out[best[1]].append(e)
    return out


def resort_timezone(lat: float, lon: float) -> str:
    from timezonefinder import TimezoneFinder
    return TimezoneFinder().timezone_at(lat=lat, lng=lon) or "UTC"


def _grid(frame: LocalFrame, fetch, xmin, ymin, xmax, ymax, step, dtype) -> Grid | None:
    """Heights on a regular grid, fetched in row chunks; None if fetch reports no data source."""
    cols = int(math.ceil((xmax - xmin) / step)) + 1
    rows = int(math.ceil((ymax - ymin) / step)) + 1
    xs = xmin + np.arange(cols) * step
    z = np.empty((rows, cols), dtype=dtype)
    for r0 in range(0, rows, CHUNK_ROWS):
        r1 = min(rows, r0 + CHUNK_ROWS)
        gx, gy = np.meshgrid(xs, ymin + np.arange(r0, r1) * step)
        lon, lat = frame.to_lonlat(gx, gy)
        h = fetch(lon, lat)
        if h is None:
            return None
        z[r0:r1] = h
    return Grid(z=z, x0=xmin, y0=ymin, step=step)


def clear_canopy_near_edges(trees: Grid, frame: LocalFrame, edges: list[SkiEdge], radius_m: float = PISTE_CLEAR_M) -> Grid:
    """Copy of the canopy grid with every cell within radius_m of a ski-edge centreline set to 0."""
    pts = []
    for e in edges:
        p = resample(e.coords, trees.step / 4)
        x, y = frame.to_xy(p[:, 0], p[:, 1])
        pts.append(np.column_stack([x, y]))
    if not pts:
        return trees
    tree = cKDTree(np.concatenate(pts))
    rows, cols = trees.z.shape
    gx, gy = np.meshgrid(trees.x0 + np.arange(cols) * trees.step, trees.y0 + np.arange(rows) * trees.step)
    d, _ = tree.query(np.column_stack([gx.ravel(), gy.ravel()]), distance_upper_bound=radius_m + 1e-9)
    near = (d <= radius_m).reshape(rows, cols)
    return Grid(z=np.where(near, 0.0, trees.z).astype(trees.z.dtype), x0=trees.x0, y0=trees.y0, step=trees.step)


def build_resort(name: str, point: list[float], edges: list[SkiEdge], dem: Heights, canopy: CanopyFetch | None,
                 tz: str, spacing_m: float = 20.0) -> ResortSun | None:
    frame = LocalFrame(point[0], point[1])
    pts, owner = [], []
    for k, e in enumerate(edges):
        r = resample(e.coords, spacing_m)
        pts.append(r)
        owner.append(np.full(len(r), k))
    if not pts:
        return None
    pts, owner = np.concatenate(pts), np.concatenate(owner)
    x, y = frame.to_xy(pts[:, 0], pts[:, 1])
    x0, x1, y0, y1 = x.min(), x.max(), y.min(), y.max()

    terrain = _grid(frame, dem, x0 - FAR_M, y0 - FAR_M, x1 + FAR_M, y1 + FAR_M, TERRAIN_STEP_M, np.float64)
    trees = None
    if canopy is not None:
        def fetch(lon, lat):
            try:
                c = canopy(lon, lat)
            except CanopyUnavailable:
                return None
            return None if c is None else np.nan_to_num(np.asarray(c, dtype=np.float32), nan=0.0)

        m = CANOPY_MARGIN_M
        trees = _grid(frame, fetch, x0 - m, y0 - m, x1 + m, y1 + m, CANOPY_STEP_M, np.float32)
        if trees is None:
            print(f"warning: {name}: canopy unavailable, terrain-only", file=sys.stderr)
        else:
            trees = clear_canopy_near_edges(trees, frame, edges)

    # The 90 m minimum filter only exists so canopy can be added on top of bare ground. Without trees the
    # surface model (which already holds the forest) is the near field as it is.
    ground_near = near_ground(terrain) if trees is not None else terrain

    keep, horizon, aspect, heights = [], [], [], []
    for i in range(len(pts)):
        h = horizon_angles(x[i], y[i], terrain, ground_near, trees)
        if h is None:
            continue
        keep.append(i)
        horizon.append([quant_horizon(a) for a in h])
        a = aspect_deg(terrain, x[i], y[i])
        aspect.append(quant_aspect(a))
        heights.append(float(terrain.sample(x[i], y[i])))
    if not keep:
        return None
    keep = np.array(keep)
    kept_owner = owner[keep]

    names, name_idx, out_edges = [], {}, []
    for k, e in enumerate(edges):
        n = int((kept_owner == k).sum())
        if n == 0:
            continue
        if e.name is None:
            ni = -1
        else:
            ni = name_idx.setdefault(e.name, len(names))
            if ni == len(names):
                names.append(e.name)
        out_edges.append((e.index, ni, n))

    lons, lats = pts[keep, 0], pts[keep, 1]
    return ResortSun(
        name=name, lat=float(point[0]), lon=float(point[1]), elev=int(round(float(np.nanmedian(heights)))),
        tz=tz, trees=trees is not None, spacing=int(round(spacing_m)),
        bbox=(float(lons.min()), float(lats.min()), float(lons.max()), float(lats.max())),
        names=names, edges=out_edges, lons=lons, lats=lats,
        aspect=np.array(aspect, dtype=np.uint8), horizon=np.array(horizon, dtype=np.uint8).reshape(-1, DIRS))


def _gz_size(r: ResortSun) -> int:
    return len(gzip.compress(encode_block(r), 9, mtime=0))


def cache_key(name: str, point: list[float], tz: str, edges: list[SkiEdge], hard_cap_bytes: int,
              with_canopy: bool) -> str:
    """sha1 over everything a resort's final block depends on (the DEM and canopy data themselves excepted)."""
    spec = [SUN_VERSION, name, [float(point[0]), float(point[1])], tz, int(hard_cap_bytes), SPACING_M,
            FALLBACK_SPACING_M, bool(with_canopy), [[e.index, e.name, [[float(c[0]), float(c[1])] for c in e.coords]] for e in edges]]
    return hashlib.sha1(json.dumps(spec, separators=(",", ":"), ensure_ascii=False).encode("utf-8")).hexdigest()


def _get(client, bucket: str, key: str) -> bytes | None:
    try:
        return client.get_object(Bucket=bucket, Key=key)["Body"].read()
    except Exception as e:  # botocore ClientError, or LocalClient's NotFound
        code = getattr(e, "response", {}).get("Error", {}).get("Code")
        if code in ("404", "NoSuchKey", "NotFound"):
            return None
        raise


def terrain_only_on(info: dict) -> date | None:
    """The date a cached block was built terrain-only (info["terrain_only"], YYYY-MM-DD), or None."""
    try:
        return date.fromisoformat(info["terrain_only"])
    except (KeyError, TypeError, ValueError):
        return None


def _construct(name, point, edges, dem, canopy, tz, hard_cap_bytes) -> ResortSun | None:
    r = build_resort(name, point, edges, dem, canopy, tz, SPACING_M) if edges else None
    if r is None:
        return None
    size = _gz_size(r)
    print(f"{name}: {len(r.lons)} samples, {size} bytes gzipped")
    if size > WARN_BYTES:
        print(f"warning: {name} block is {size} bytes (above {WARN_BYTES})")
    if size > hard_cap_bytes:
        print(f"warning: {name} block exceeds {hard_cap_bytes} bytes, rebuilding at {FALLBACK_SPACING_M:.0f} m")
        r = build_resort(name, point, edges, dem, canopy, tz, FALLBACK_SPACING_M)
        print(f"{name}: {len(r.lons)} samples, {_gz_size(r)} bytes gzipped at {FALLBACK_SPACING_M:.0f} m")
    return r


def build_sun(routes_json: Path, resorts: dict[str, list[float]], out: Path, dem: Heights,
              canopy: CanopyFetch | None = None, tz_of: Callable[[float, float], str] = resort_timezone,
              hard_cap_bytes: int = 500_000, client=None, bucket: str | None = None,
              today: date | None = None) -> Path:
    """With client and bucket each resort's final block (after the hard-cap fallback) is cached under
    sun/v1/<key>.bin; a hit skips build_resort. A resort with no edges or no samples is not cached (None is
    cheap to rebuild only when it has no edges; kept as today). Without them nothing is cached."""
    today = today or datetime.now(timezone.utc).date()
    routes = json.loads(Path(routes_json).read_text())
    entries, hits = [], 0
    for name, edges in assign_resorts(ski_edges(routes), resorts).items():
        point = resorts[name]
        tz = tz_of(point[0], point[1])
        key = CACHE_PREFIX + cache_key(name, point, tz, edges, hard_cap_bytes, canopy is not None) + ".bin" \
            if client is not None and edges else None
        if key is not None:
            try:
                cached = _get(client, bucket, key)
            except Exception as e:
                print(f"warning: {key} not readable, treating as a miss: {e}", file=sys.stderr)
                cached = None
            if cached is not None:
                try:
                    info, block = unpack_cached(cached)
                    if not isinstance(info, dict) or not block or not INFO_KEYS <= info.keys():
                        raise ValueError("empty or malformed entry")
                    gzip.decompress(block)
                    made = terrain_only_on(info) if "terrain_only" in info else None
                    if "terrain_only" not in info or (made is not None and today - made < timedelta(days=RETRY_DAYS)):
                        entries.append(({k: v for k, v in info.items() if k != "terrain_only"}, block))
                        hits += 1
                        continue
                except Exception as e:
                    print(f"warning: {key} unreadable, rebuilding: {e}", file=sys.stderr)
        r = _construct(name, point, edges, dem, canopy, tz, hard_cap_bytes) if edges else None
        if r is None:
            continue
        entry = sun_entry(r)
        if key is not None:
            # a block built without the canopy it asked for is kept dated, and retried after RETRY_DAYS
            cached_info = entry[0] if r.trees or canopy is None else {**entry[0], "terrain_only": today.isoformat()}
            try:
                client.put_object(Bucket=bucket, Key=key, Body=pack_cached(cached_info, entry[1]))
            except Exception as e:
                print(f"warning: {key} not stored: {e}", file=sys.stderr)
        entries.append(entry)
    print(f"sun.bin: {len(entries)} resorts, {hits} from cache")
    return write_sun_blocks(Path(out), entries)


def synthetic_dem(lon: np.ndarray, lat: np.ndarray) -> np.ndarray:
    """A smooth deterministic landscape for offline checks: east-west ridges 8 km apart, 500 m crest to trough,
    over gently rolling ground, so the slopes north of a ridge lose their winter mornings."""
    lon, lat = np.asarray(lon, dtype=float), np.asarray(lat, dtype=float)
    x = (lon - 12.0) * M_PER_DEG * math.cos(math.radians(47.0))
    y = (lat - 47.0) * M_PER_DEG
    return 1800.0 + 250.0 * np.sin(2 * math.pi * y / 8000.0) + 80.0 * np.sin(x / 900.0) * np.cos(y / 1300.0)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("site", type=Path)
    ap.add_argument("--dem", choices=("real", "synthetic"), default="real")
    ap.add_argument("--no-trees", action="store_true", help="terrain only, no canopy heights")
    args = ap.parse_args(argv)
    latest = args.site / "latest.json"
    manifest = json.loads(latest.read_text())
    out = build_sun(args.site / manifest["routes"], load_resorts(),
                    args.site / "v" / manifest["version"] / "sun.bin",
                    dem_heights if args.dem == "real" else synthetic_dem,
                    None if args.no_trees else eth_canopy_heights)
    manifest["sun"] = out.relative_to(args.site).as_posix()
    latest.write_text(json.dumps(manifest, indent=1))
    print(f"wrote {out}: {out.stat().st_size} bytes")
    for name, size in sun_area_bytes(out).items():
        print(f"  {name}: {size} bytes")


if __name__ == "__main__":
    main()
