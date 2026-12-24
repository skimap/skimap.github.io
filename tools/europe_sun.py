"""Sun data for every European ski area, filled in over several builds.

sun-eu.bin uses the sun.bin container (tools/sun_format.py) and lists every area in areas.json, so the app
has a point, a height and a time zone for the weather everywhere. Each area's block is computed once, cached
in the bucket under europe/sun/v1/<area id>.bin, and reused (a failed area is marked with the date and tried
again after 7 days, and an area whose runs have changed much is computed again); a build computes new blocks until its time
budget runs out (largest areas first), and lists the rest with length 0 ("sun data coming soon").

Bump CACHE_PREFIX whenever encode_block or build_resort output changes: older objects are then ignored.
"""
import gzip
import json
import math
import struct
import sys
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from tools.europe_rollout import prioritised
from tools.build_sun import RETRY_DAYS, M_PER_DEG, terrain_only_on, SkiEdge, build_resort, resort_timezone  # noqa: F401  (build_resort patched in tests)
from tools.sun_format import ResortSun, encode_block, pack_cached, unpack_cached, write_sun_blocks  # noqa: F401

CACHE_PREFIX = "europe/sun/v1/"
READ_WORKERS = 16  # cached blocks read at once: about 3000 of them, one round trip each
MAX_CONSECUTIVE_RAISES = 3  # this many builds raising in a row: the terrain model is unreachable
NO_NAME = "Ski area"
SPACING_M = 20.0
CHANGED = 0.2  # an area whose runs are this much longer or shorter than its block's is computed again
MAX_SAMPLES = 16000  # about 31 gzip bytes a sample: keeps a block near the 500 kB the track resorts are held to


def failed_on(info: dict) -> date | None:
    """The date a block failed to build (info["failed"], YYYY-MM-DD), or None when absent or malformed."""
    try:
        return date.fromisoformat(info["failed"])
    except (KeyError, TypeError, ValueError):
        return None


def unique_names(areas: list[dict]) -> dict[str, str]:
    """Area id -> directory name. The app keys sun blocks by name, so names must be unique: a shared name
    (or no name) gets the country, then a number."""
    base = {a["id"]: a.get("name") or NO_NAME for a in areas}
    shared = Counter(base.values())
    out, given = {}, set()
    for a in areas:
        name = base[a["id"]]
        if (shared[name] > 1 or not a.get("name")) and a.get("country"):
            name = f"{name} ({a['country']})"
        label, k = name, 1
        while label in given:  # never a name already given out, numbered or not
            k += 1
            label = f"{name} {k}"
        given.add(label)
        out[a["id"]] = label
    return out


def edges_by_area(runs_geojsonl: Path) -> dict[str, list[SkiEdge]]:
    """The runs of eu_all_runs.geojsonl grouped by ski area; an edge's index is its line in the file."""
    out: dict[str, list[SkiEdge]] = {}
    with open(runs_geojsonl, encoding="utf-8") as f:
        for i, line in enumerate(f):
            if not line.strip():
                continue
            feat = json.loads(line)
            area = feat["properties"].get("area")
            if area:
                out.setdefault(area, []).append(SkiEdge(i, feat["properties"].get("name"),
                                                        [tuple(p[:2]) for p in feat["geometry"]["coordinates"]]))
    return out


def run_metres(edges: list[SkiEdge]) -> float:
    total = 0.0
    for e in edges:
        for (x0, y0), (x1, y1) in zip(e.coords, e.coords[1:]):
            total += math.hypot((x1 - x0) * M_PER_DEG * math.cos(math.radians((y0 + y1) / 2)), (y1 - y0) * M_PER_DEG)
    return total


def runs_changed(info: dict, metres: float) -> bool:
    """Whether a block was computed for clearly other runs than the area has now. One from before `metres` was
    kept with it is judged by its samples, and only for runs it lacks: until 23 December 2026 the recorded
    slopes were left out."""
    if "metres" in info:
        return abs(metres - info["metres"]) > CHANGED * info["metres"]
    return info.get("samples", 0) * info.get("spacing", 0) < (1 - CHANGED) * metres


def _default_tz():
    from timezonefinder import TimezoneFinder
    finder = TimezoneFinder()
    return lambda lat, lon: finder.timezone_at(lat=lat, lng=lon) or "UTC"


def _get(client, bucket: str, key: str) -> bytes | None:
    try:
        return client.get_object(Bucket=bucket, Key=key)["Body"].read()
    except Exception as e:  # botocore ClientError, or LocalClient's NotFound
        code = getattr(e, "response", {}).get("Error", {}).get("Code")
        if code in ("404", "NoSuchKey", "NotFound"):
            return None
        raise


def _read_all(client, bucket: str, keys: list[str]) -> dict:
    """{key: its finished read}; .result() gives the block or raises what that read did. The keys after the
    first failed one are left out, so that an unreachable bucket is not asked for every one of them."""
    reads = {}
    with ThreadPoolExecutor(READ_WORKERS) as pool:
        for key, read in [(k, pool.submit(_get, client, bucket, k)) for k in keys]:
            reads[key] = read
            if read.exception() is not None:
                pool.shutdown(cancel_futures=True)
                break
    return reads


def _info(r: ResortSun) -> dict:
    return {"lat": float(r.lat), "lon": float(r.lon), "elev": int(r.elev), "tz": r.tz, "trees": bool(r.trees),
            "bbox": [float(v) for v in r.bbox], "spacing": int(r.spacing), "samples": len(r.lons)}


def build_eu_sun(areas: list[dict], runs_geojsonl: Path, out: Path, client, bucket: str, dem, canopy,
                 budget_s: float, tz_of=None, clock=time.monotonic,
                 today: date | None = None, priority=(), progress: dict | None = None) -> Path:
    """Compute the missing blocks within the budget, the owner's `priority` areas first, then the largest.
    The budget starts once the cached blocks are read.
    When `progress` is a dict, progress["sun"] gets each area with runs that has a block ("done") or an
    empty failure marker ("failed"); areas not yet built are left out."""
    today = today or datetime.now(timezone.utc).date()
    tz_of = tz_of or _default_tz()
    edges = edges_by_area(runs_geojsonl)
    names = unique_names(areas)
    found: dict[str, tuple[dict, bytes]] = {}
    new = 0
    raised = 0  # consecutive builds that raised
    stopped = False
    # stable: areas.json order within a size; the owner's listed areas go first
    order = prioritised(sorted(areas, key=lambda a: -len(edges.get(a["id"], []))), lambda a: a["id"], priority)
    todo = [(a, CACHE_PREFIX + f"{a['id']}.bin") for a in order if edges.get(a["id"])]
    reads = _read_all(client, bucket, [key for _, key in todo])
    start = clock()
    for a, key in todo:
        aid = a["id"]
        metres = run_metres(edges[aid])
        cached = reads[key].result()
        stale = None
        if cached is not None:
            try:
                info, block = unpack_cached(cached)
                failed = failed_on(info)
                if block and "terrain_only" in info and canopy is not None:
                    made = terrain_only_on(info)
                    if made is None or today - made >= timedelta(days=RETRY_DAYS):
                        stale = (info, block)  # retry the canopy; this one stays if the budget runs out first
                elif block and runs_changed(info, metres):
                    stale = (info, block)
                elif block or (failed is not None and today - failed < timedelta(days=RETRY_DAYS)):
                    found[aid] = (info, block)
                    continue
                if block and "terrain_only" in info and canopy is not None and stale is None:
                    found[aid] = (info, block)  # a young terrain-only block, used as is
                    continue
            except (struct.error, ValueError) as e:
                print(f"warning: {key} unreadable, rebuilding: {e}", file=sys.stderr)
        if stopped or clock() - start >= budget_s:
            if stale is not None:
                found[aid] = stale
            continue
        tz = tz_of(a["lat"], a["lon"])
        spacing = max(SPACING_M, metres / MAX_SAMPLES)
        try:
            r = build_resort(names[aid], [a["lat"], a["lon"]], edges[aid], dem, canopy, tz, spacing_m=spacing)
        except Exception as e:
            print(f"warning: sun block for {names[aid]} failed: {e}", file=sys.stderr)
            raised += 1
            if raised >= MAX_CONSECUTIVE_RAISES:  # no marker: the area is not at fault, retry next build
                print(f"terrain model looks unreachable ({raised} builds in a row raised): "
                      f"sun stage stopped early after {new} computed")
                stopped = True  # cached areas still join the directory; nothing more is built
                if stale is not None:
                    found[aid] = stale
                continue
            r = None
        else:
            raised = 0
        if r is None and stale is not None:
            found[aid] = stale  # the retry failed: the terrain-only block keeps serving and is tried again next build
            continue
        found[aid] = ({"failed": today.isoformat()}, b"") if r is None \
            else ({**_info(r), "metres": round(metres)}, gzip.compress(encode_block(r), 9, mtime=0))
        if r is not None and canopy is not None and not r.trees:
            # built without the canopy it asked for: kept dated, retried after RETRY_DAYS
            print(f"warning: {names[aid]} built without canopy, retried in {RETRY_DAYS} days", file=sys.stderr)
            client.put_object(Bucket=bucket, Key=key,
                              Body=pack_cached({**found[aid][0], "terrain_only": today.isoformat()}, found[aid][1]))
        else:
            client.put_object(Bucket=bucket, Key=key, Body=pack_cached(*found[aid]))
        new += 1

    if isinstance(progress, dict):
        progress["sun"] = {aid: "done" if block else "failed" for aid, (_, block) in found.items()}
    entries = []
    for a in areas:
        info, block = found.get(a["id"], ({}, b""))
        if not block:
            lat, lon = round(float(a["lat"]), 5), round(float(a["lon"]), 5)
            info = {"lat": lat, "lon": lon, "elev": int(a.get("elev") or 0), "tz": tz_of(a["lat"], a["lon"]),
                    "trees": False, "bbox": [lon, lat, lon, lat], "spacing": 0, "samples": 0}
        entries.append(({"name": names[a["id"]], **{k: v for k, v in info.items() if k not in ("terrain_only", "metres")}}, block))
    with_sun = sum(1 for _, b in entries if b)
    print(f"sun-eu.bin: {len(entries)} areas, {with_sun} with sun data ({new} computed this build)")
    return write_sun_blocks(Path(out), entries)
