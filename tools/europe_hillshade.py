"""Terrain shading under every European ski run, filled in over several builds.

The z10 tiles covering each run's bounds, and their parents down to z8, are rendered once each (terrarium
PNG, as tools/build_hillshade.py makes them) and stored in the bucket as europe/hillshade/v1/{z}/{x}/{y}.png.
The app reads them as a plain raster-dem tile template and stretches z10 above that. A build renders the
missing tiles, lowest zoom first, until its time budget runs out. Bump the version when the encoding changes.
"""
import json
import math
import time
from pathlib import Path

from tools.tilemath import tile_of as _tile
from tools.upload_r2 import IMMUTABLE, _list

PREFIX = "europe/hillshade/v1/"
TEMPLATE = PREFIX + "{z}/{x}/{y}.png"
ZOOM, LOW = 10, 8


def eu_tiles_by_area(runs_geojsonl: Path, zoom: int = ZOOM, skip=frozenset(),
                     skip_zoom: int = 12) -> dict[str | None, set[tuple[int, int]]]:
    """The tiles at `zoom` covering the bounds of each ski area's runs in eu_all_runs.geojsonl (None for runs
    without an area), less any tile holding one of the `skip` tiles (at skip_zoom): there the track resorts'
    finer hillshade draws, and two would add up."""
    out: dict[str | None, set[tuple[int, int]]] = {}
    with open(runs_geojsonl, encoding="utf-8") as f:
        for line in f:
            if not line.strip():
                continue
            feat = json.loads(line)
            c = feat["geometry"]["coordinates"]
            lons, lats = [p[0] for p in c], [p[1] for p in c]
            x0, y0 = _tile(min(lons), max(lats), zoom)
            x1, y1 = _tile(max(lons), min(lats), zoom)
            out.setdefault(feat["properties"].get("area") or None, set()).update(
                (x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1))
    s = skip_zoom - zoom
    covered = {(x >> s, y >> s) for x, y in skip}
    return {a: t - covered for a, t in out.items()}


def eu_tiles(runs_geojsonl: Path, zoom: int = ZOOM, skip=frozenset(), skip_zoom: int = 12) -> set[tuple[int, int]]:
    """The tiles at `zoom` covering the bounds of every run in eu_all_runs.geojsonl (see eu_tiles_by_area)."""
    return set().union(*eu_tiles_by_area(runs_geojsonl, zoom, skip, skip_zoom).values())


def pyramid(tiles: set[tuple[int, int]], zoom: int = ZOOM, low: int = LOW) -> list[tuple[int, int, int]]:
    """(z, x, y) for the tiles and their parents down to `low`, lowest zoom first."""
    out = []
    for z in range(low, zoom + 1):
        s = zoom - z
        out += sorted({(z, x >> s, y >> s) for x, y in tiles})
    return out


def _render(z: int, x: int, y: int) -> bytes:
    import rasterio
    from tools.build_hillshade import GDAL_ENV, encode_tile, tile_elevation
    with rasterio.Env(**GDAL_ENV):
        return encode_tile(tile_elevation(z, x, y))


def build_eu_hillshade(runs_geojsonl: Path, client, bucket: str, budget_s: float, clock=time.monotonic,
                       render=_render, skip=frozenset(), skip_zoom: int = 12, priority=(),
                       progress: dict | None = None) -> str | None:
    """Render and store the missing tiles within the budget, the owner's `priority` areas first (each one's
    pyramid, lowest zoom first), then everything else lowest zoom first; the tile template once any tile
    exists. When `progress` is a dict, progress["shade"] gets the areas whose whole pyramid is present."""
    by_area = eu_tiles_by_area(runs_geojsonl, skip=skip, skip_zoom=skip_zoom)
    everything = set().union(*by_area.values())
    wanted = []
    for aid in dict.fromkeys(priority):
        if aid in by_area:
            wanted += pyramid(by_area[aid])
    wanted = list(dict.fromkeys(wanted + pyramid(everything)))
    have = set(_list(client, bucket, PREFIX))
    start, drawn = clock(), 0
    for z, x, y in wanted:
        key = f"{PREFIX}{z}/{x}/{y}.png"
        if key in have:
            continue
        if clock() - start >= budget_s:
            break
        client.put_object(Bucket=bucket, Key=key, Body=render(z, x, y), ContentType="image/png",
                          CacheControl=IMMUTABLE)
        have.add(key)
        drawn += 1
    done = sum(1 for z, x, y in wanted if f"{PREFIX}{z}/{x}/{y}.png" in have)
    if isinstance(progress, dict):
        progress["shade"] = [a for a, t in by_area.items() if a is not None
                             and all(f"{PREFIX}{z}/{x}/{y}.png" in have for z, x, y in pyramid(t))]
    print(f"europe hillshade: {done}/{len(wanted)} tiles ({drawn} rendered this build)")
    return TEMPLATE if done else None
