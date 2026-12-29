"""The huts, restaurants, bars and toilets beside the slopes of Europe, for the map and the route planner.

huts.tsv.gz beside this file is every such place of OpenStreetMap close to a downhill run or to the end of a
lift, from the `pois` layer of Protomaps' daily build. A build only reads it and writes huts.json. To make it
again (once a season is enough; needs go-pmtiles on the PATH and `pip install mapbox-vector-tile`):

    SKIMAP_OSM_DIR=DIR python -m tools.huts [--build YYYYMMDD]     # about 10 minutes and 500 MB of downloads

The day server tells hut visits from a copy, day/huts.tsv.gz, which it writes too: commit both.

A line is latitude, longitude, the kind (a letter of KINDS) and the name, which may be empty.

huts.json, from south to north:

    {"format": 1, "huts": [[lat, lon, kind, name or nothing], ...]}

A place with hours, a website or a phone (tools/hut_info.py) has them after its name, "" where it has none:
{"h": hours, "w": website, "p": phone}, each only where it is known.
"""
from __future__ import annotations

import argparse
import gzip
import json
import math
import shutil
import subprocess
import sys
import tempfile
from collections.abc import Iterable, Iterator
from pathlib import Path
from typing import NamedTuple

from tools.tilemath import tile_lat, tile_lon, tile_of

HUTS_FILE = Path(__file__).with_name('huts.tsv.gz')
DAY_COPY = HUTS_FILE.parent.parent / 'day' / 'huts.tsv.gz'  # the same for the day server, which gets only day/
ZOOM = 15          # the only zoom of the basemap with every place
RUN_M = 120        # from the middle line of a run
LIFT_END_M = 100   # only from a lift's ends: its middle passes over villages
STEP_M = 40        # between the points a line is measured by
M_PER_DEG = 111_320.0
# r: a hut or restaurant, b: a bar, t: toilets
KINDS = {'alpine_hut': 'r', 'restaurant': 'r', 'cafe': 'r', 'fast_food': 'r', 'food_court': 'r', 'biergarten': 'r',
         'bar': 'b', 'pub': 'b', 'toilets': 't'}
SAME_M = 40        # two of one name nearer than this are one place, mapped as a point and as a building
MAX_NAME = 60


class Hut(NamedTuple):
    lat: float
    lon: float
    kind: str
    name: str


def load_huts(path: Path = HUTS_FILE) -> list[Hut]:
    with gzip.open(path, 'rt', encoding='utf-8') as f:
        rows = [line.rstrip('\n').split('\t') for line in f]
    return [Hut(float(lat), float(lon), kind, name) for lat, lon, kind, name in rows]


def save_huts(huts: Iterable[Hut], path: Path) -> None:
    """The same places give the same bytes, in whatever order they came."""
    text = ''.join(f'{h.lat:.5f}\t{h.lon:.5f}\t{h.kind}\t{h.name}\n' for h in sorted(set(huts)))
    path.write_bytes(gzip.compress(text.encode(), 9, mtime=0))


def write_huts(out: Path, huts: list[Hut], info: dict[tuple[float, float, str], tuple[str, str, str]] | None = None) -> Path:
    """huts.json for the app. `info`: hours, website and phone by latitude, longitude and kind."""
    rows = []
    for h in sorted(huts):
        more = {k: v for k, v in zip('hwp', (info or {}).get(h[:3], ())) if v}
        rows.append([*h[:3], *([h.name] if h.name or more else []), *([more] if more else [])])
    out.write_text(json.dumps({'format': 1, 'huts': rows}, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    return out


def _metres(a: tuple[float, float], b: tuple[float, float]) -> float:
    """Between two (lon, lat)."""
    return math.hypot((a[0] - b[0]) * math.cos(math.radians(a[1])), a[1] - b[1]) * M_PER_DEG


def along(line: list) -> Iterator[tuple[float, float]]:
    """Points on a line of [lon, lat, ...], at most STEP_M apart."""
    for a, b in zip(line, line[1:]):
        n = max(1, math.ceil(_metres(a, b) / STEP_M))
        for i in range(n):
            yield a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n
    yield line[-1][0], line[-1][1]


class Near:
    """Answers whether a place is within reach of any of the points it was given."""

    def __init__(self) -> None:
        self.cells: dict[tuple[int, int], list[tuple[float, float, float]]] = {}

    @staticmethod
    def _cell(lon: float, lat: float) -> tuple[int, int]:
        # 0.004 degrees is over 120 m in both directions up to 74 degrees north
        return int(lon // 0.004), int(lat // 0.004)

    def add(self, lon: float, lat: float, reach: float) -> None:
        self.cells.setdefault(self._cell(lon, lat), []).append((lon, lat, reach))

    def __contains__(self, place: tuple[float, float]) -> bool:
        x, y = self._cell(*place)
        return any(_metres(place, (lon, lat)) <= reach for i in (x - 1, x, x + 1) for j in (y - 1, y, y + 1)
                   for lon, lat, reach in self.cells.get((i, j), ()))

    def tiles(self, z: int = ZOOM) -> set[tuple[int, int]]:
        """The tiles that anything within reach can lie in."""
        out = set()
        for points in self.cells.values():
            for lon, lat, reach in points:
                dy = reach / M_PER_DEG
                dx = dy / math.cos(math.radians(lat))
                out |= {tile_of(lon + i * dx, lat + j * dy, z) for i in (-1, 1) for j in (-1, 1)}
        return out


def beside_slopes(runs: Iterable[list], lifts: Iterable[list]) -> Near:
    """What lies beside the lines of the runs and the ends of the lifts."""
    near = Near()
    for line in runs:
        for lon, lat in along(line):
            near.add(lon, lat, RUN_M)
    for line in lifts:
        for lon, lat in (line[0][:2], line[-1][:2]):
            near.add(lon, lat, LIFT_END_M)
    return near


def huts_of(pois: list[dict], x: int, y: int, z: int, extent: int = 4096) -> list[Hut]:
    """The places of one tile's `pois` features (y down)."""
    out = []
    for f in pois:
        kind = KINDS.get(f['properties'].get('kind'))
        if kind is None or f['geometry']['type'] != 'Point':
            continue
        px, py = f['geometry']['coordinates']
        if 0 <= px < extent and 0 <= py < extent:  # what lies in the margin belongs to the next tile
            name = ' '.join(str(f['properties'].get('name') or '').split())[:MAX_NAME]
            out.append(Hut(round(tile_lat(y + py / extent, z), 5), round(tile_lon(x + px / extent, z), 5), kind, name))
    return out


def once(huts: Iterable[Hut]) -> list[Hut]:
    """Without the second of two that are one place."""
    kept: dict[tuple[str, str], list[Hut]] = {}
    for h in sorted(set(huts)):
        same = kept.setdefault((h.kind, h.name), [])
        if not any(_metres((h.lon, h.lat), (k.lon, k.lat)) <= SAME_M for k in same):
            same.append(h)
    return sorted(h for same in kept.values() for h in same)


def fetch_huts(near: Near, build: str | None) -> list[Hut]:
    """The places beside the slopes, from Protomaps' build of that date (the newest without one)."""
    import mapbox_vector_tile  # only here: no build needs it
    from mapbox_vector_tile.Mapbox import vector_tile_pb2
    from pmtiles.tile import tileid_to_zxy

    from tools.build_basemap import newest_build, source_url, tile_entries, tiles_geojson
    from tools.towns import _served
    url = source_url({'protomaps_build': build or newest_build(_served)})
    tiles = near.tiles()
    print(f'{len(tiles)} tiles of {url}', flush=True)
    found = []
    with tempfile.TemporaryDirectory() as tmp:
        region, cut = Path(tmp) / 'region.geojson', Path(tmp) / 'cut.pmtiles'
        region.write_text(json.dumps(tiles_geojson(tiles, ZOOM)))
        subprocess.run(['pmtiles', 'extract', url, str(cut), f'--region={region}', f'--minzoom={ZOOM}', f'--maxzoom={ZOOM}'],
                       check=True)
        for tile_id, data in tile_entries(cut):
            z, x, y = tileid_to_zxy(tile_id)
            # the other layers are nearly all of the tile, and slow to decode
            whole, pois = vector_tile_pb2.tile(), vector_tile_pb2.tile()
            whole.ParseFromString(gzip.decompress(data))
            pois.layers.extend(layer for layer in whole.layers if layer.name == 'pois')
            layers = mapbox_vector_tile.decode(pois.SerializeToString(), default_options={'y_coord_down': True})
            found += [h for h in huts_of(layers.get('pois', {}).get('features', []), x, y, z) if (h.lon, h.lat) in near]
    return once(found)


def main(argv=None):
    from tools.europe import LIFTS_URL, RUNS_URL, keep_run, lift_line
    from tools.osm_files import env_folder, features
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--build', help='the date of the Protomaps build [the newest]')
    ap.add_argument('--out', type=Path, default=HUTS_FILE)
    args = ap.parse_args(argv)
    osm = env_folder()
    near = beside_slopes((r['c'] for r in map(keep_run, features(RUNS_URL, osm)) if r),
                         (lf['c'] for lf in map(lift_line, features(LIFTS_URL, osm)) if lf and lf['areas']))
    save_huts(fetch_huts(near, args.build), args.out)
    if args.out == HUTS_FILE:
        shutil.copyfile(HUTS_FILE, DAY_COPY)
    huts = load_huts(args.out)
    print(f'{args.out}: {len(huts)} places, {args.out.stat().st_size / 1e3:.0f} kB; '
          + ', '.join(f'{k} {sum(h.kind == k for h in huts)}' for k in sorted(set(KINDS.values()))))


if __name__ == '__main__':
    sys.exit(main())
