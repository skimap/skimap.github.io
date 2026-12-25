"""The towns near each ski area, so that the search finds Kreischberg by "Murau".

towns.tsv.gz beside this file is every town and village of OpenStreetMap near a European ski area, from the
`places` layer of Protomaps' daily build. A build only reads it. To make it again (towns hardly change; new
ski areas in new places are the reason to), with mapbox-vector-tile installed, which no build needs:

    python -m tools.europe OUT_DIR
    python -m tools.towns OUT_DIR [--build YYYYMMDD]     # about 20 minutes

A line is latitude, longitude, 1 for a town or city (0 for a village), people, and the names joined by "|":
the local ones first, then the Hungarian, English and German ones that differ.

add_towns writes `towns` into areas.json: [[km, name, other names...], ...], nearest first. It runs after the
europe stage and nothing in that stage may import this file, or a new town list would compute Europe again.
"""
from __future__ import annotations

import argparse
import functools
import gzip
import json
import math
import re
import sys
import urllib.request
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import NamedTuple

import numpy as np

from tools.osm_files import AGENT, retried
from tools.tilemath import tile_lat, tile_lon, tile_of

TOWNS_FILE = Path(__file__).with_name('towns.tsv.gz')
NEAR_KM = 15     # from the slopes
NEAREST = 3
LARGEST = 2
KM_PER_DEG = 111.2
LIST_KM = 20     # the list goes this far, for ski areas that are new or grow beside a known one
ZOOM = 12        # the lowest zoom whose tiles have every village: at 10 Visegrád and Ortisei are missing
KINDS = ('city', 'town', 'village')
LANGUAGES = ('hu', 'en', 'de')


class Town(NamedTuple):
    lat: float
    lon: float
    big: bool
    people: int
    names: tuple[str, ...]


def load_towns(path: Path = TOWNS_FILE) -> list[Town]:
    out = []
    with gzip.open(path, 'rt', encoding='utf-8') as f:
        for line in f:
            lat, lon, big, people, names = line.rstrip('\n').split('\t')
            out.append(Town(float(lat), float(lon), big == '1', int(people), tuple(names.split('|'))))
    return out


def save_towns(towns: list[Town], path: Path) -> None:
    """The same towns give the same bytes, in whatever order they came."""
    text = ''.join(f'{t.lat:.4f}\t{t.lon:.4f}\t{int(t.big)}\t{t.people}\t{"|".join(t.names)}\n' for t in sorted(set(towns)))
    path.write_bytes(gzip.compress(text.encode(), 9, mtime=0))


def _slopes(runs: Path) -> dict[str, np.ndarray]:
    """{area id: (n, 2) lon, lat of every point of its runs}, from eu_all_runs.geojsonl."""
    points = defaultdict(list)
    with open(runs, encoding='utf-8') as f:
        for line in f:
            r = json.loads(line)
            if r['properties'].get('area'):
                points[r['properties']['area']].extend(p[:2] for p in r['geometry']['coordinates'])
    return {k: np.array(v, dtype=float) for k, v in points.items()}


def _km(points: np.ndarray, lons: np.ndarray, lats: np.ndarray) -> np.ndarray:
    """How far each town is from the nearest of the points."""
    k = math.cos(math.radians(float(points[:, 1].mean())))
    best = np.full(len(lons), np.inf)
    for at in range(0, len(points), 512):
        p = points[at:at + 512]
        d = np.hypot((lons[:, None] - p[None, :, 0]) * k, lats[:, None] - p[None, :, 1])
        best = np.minimum(best, d.min(axis=1))
    return best * KM_PER_DEG


def nearby(points: np.ndarray, towns: list[Town], lons: np.ndarray, lats: np.ndarray) -> list[list]:
    """[[km, name, other names...], ...] of the NEAREST and the LARGEST towns within NEAR_KM, nearest first.
    lons and lats are the towns'."""
    (w, s), (e, n) = points.min(axis=0), points.max(axis=0)
    dy = NEAR_KM / KM_PER_DEG
    dx = dy / math.cos(math.radians(min(85.0, max(abs(s), abs(n)) + dy)))
    box = np.flatnonzero((lons >= w - dx) & (lons <= e + dx) & (lats >= s - dy) & (lats <= n + dy))
    if not len(box):
        return []
    km = _km(points, lons[box], lats[box])
    near = sorted((float(d), int(i)) for d, i in zip(km, box) if d <= NEAR_KM)
    # one place can be there twice, as a town and as the village it grew from
    seen, once = set(), []
    for d, i in near:
        if towns[i].names[0] not in seen:
            seen.add(towns[i].names[0])
            once.append((d, i))
    largest = sorted(once, key=lambda x: (not towns[x[1]].big, -towns[x[1]].people, x[0]))[:LARGEST]
    return [[round(d, 1), *towns[i].names] for d, i in sorted({*once[:NEAREST], *largest})]


def add_towns(areas: Path, runs: Path, towns: list[Town]) -> int:
    """Writes the towns near each named ski area into areas.json, measured from its slopes in `runs`
    (eu_all_runs.geojsonl), or from its centre when it has none there. Returns how many areas have one."""
    doc = json.loads(areas.read_text(encoding='utf-8'))
    slopes = _slopes(runs)
    lons, lats = np.array([t.lon for t in towns]), np.array([t.lat for t in towns])
    n = 0
    for a in doc['areas'] + doc.get('more', []):
        if not a.get('name'):  # the search leaves these out
            continue
        found = nearby(slopes.get(a['id'], np.array([[a['lon'], a['lat']]], dtype=float)), towns, lons, lats)
        if found:
            a['towns'] = found
            n += 1
    areas.write_text(json.dumps(doc, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    return n


def town_names(props: dict) -> tuple[str, ...]:
    """The local name, each part of one in two languages ("Sëlva/Wolkenstein", "Bolzano - Bozen"), then the
    names in LANGUAGES."""
    names = []
    for text in [props.get('name'), *(props.get(f'name:{x}') for x in LANGUAGES)]:
        names += re.split(r'\s*/\s*|\s+[-–]\s+', text or '')
    return tuple(dict.fromkeys(re.sub(r'[\s|]+', ' ', n).strip() for n in names if n.strip(' |\t\n')))


def tiles_around(points: np.ndarray, z: int = ZOOM, km: float = LIST_KM) -> set[tuple[int, int]]:
    """The zoom-z tiles within km of any of the points (lon, lat)."""
    out = set()
    for lon, lat in np.unique(np.round(points, 2), axis=0).tolist():  # a kilometre apart is fine enough
        dy = km / KM_PER_DEG
        dx = dy / math.cos(math.radians(lat))
        x0, y0 = tile_of(lon - dx, lat + dy, z)
        x1, y1 = tile_of(lon + dx, lat - dy, z)
        out |= {(x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)}
    return out


def towns_of(places: list[dict], x: int, y: int, z: int, extent: int = 4096) -> list[Town]:
    """The towns and villages of one tile's `places` features (y down)."""
    out = []
    for f in places:
        p = f['properties']
        px, py = f['geometry']['coordinates']
        names = town_names(p)
        # what lies in the margin belongs to the next tile
        if p.get('kind_detail') in KINDS and names and 0 <= px < extent and 0 <= py < extent:
            out.append(Town(round(tile_lat(y + py / extent, z), 4), round(tile_lon(x + px / extent, z), 4),
                            p['kind_detail'] != 'village', int(p.get('population') or 0), names))
    return out


def fetch_towns(points: np.ndarray, build: str | None) -> list[Town]:
    """The towns around the points (lon, lat), from Protomaps' build of that date (the newest without one)."""
    import mapbox_vector_tile  # only here: no build needs it
    from mapbox_vector_tile.Mapbox import vector_tile_pb2
    from pmtiles.tile import deserialize_directory, deserialize_header, find_tile, zxy_to_tileid

    from tools.build_basemap import newest_build, source_url
    url = source_url({'protomaps_build': build or newest_build(_served)})

    def read(offset, length):
        headers = {**AGENT, 'Range': f'bytes={offset}-{offset + length - 1}'}
        with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=60) as r:
            return r.read()

    header = deserialize_header(read(0, 127))
    # Reader.get unpacks the directories again for every tile, which takes longer than everything else
    directory = functools.lru_cache(maxsize=None)(lambda at, length: deserialize_directory(retried(lambda: read(at, length))))

    def place_of(xy):
        """(offset, length) of the tile in the archive; None when it has none (sea)."""
        at, length = header['root_offset'], header['root_length']
        while entry := find_tile(directory(at, length), zxy_to_tileid(ZOOM, *xy)):
            if entry.run_length:
                return header['tile_data_offset'] + entry.offset, entry.length
            at, length = header['leaf_directory_offset'] + entry.offset, entry.length
        return None

    def tile(xy, where):
        data = where and retried(lambda: read(*where))
        if not data:
            return []
        # the other layers are nearly all of the tile, and slow to decode
        whole, places = vector_tile_pb2.tile(), vector_tile_pb2.tile()
        whole.ParseFromString(gzip.decompress(data))
        places.layers.extend(layer for layer in whole.layers if layer.name == 'places')
        layers = mapbox_vector_tile.decode(places.SerializeToString(), default_options={'y_coord_down': True})
        return towns_of(layers.get('places', {}).get('features', []), *xy, ZOOM)

    tiles = sorted(tiles_around(points))
    print(f'{len(tiles)} tiles of {url}')
    with ThreadPoolExecutor(32) as pool:
        return [t for found in pool.map(tile, tiles, map(place_of, tiles)) for t in found]


def _served(build: str) -> bool:
    from tools.build_basemap import source_url
    try:
        request = urllib.request.Request(source_url({'protomaps_build': build}), headers={**AGENT, 'Range': 'bytes=0-6'})
        with urllib.request.urlopen(request, timeout=30) as r:
            return r.read(7) == b'PMTiles'
    except OSError:
        return False


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('folder', type=Path, help='what tools.europe wrote: areas.json and eu_all_runs.geojsonl')
    ap.add_argument('--build', help='the date of the Protomaps build [the newest]')
    ap.add_argument('--out', type=Path, default=TOWNS_FILE)
    args = ap.parse_args(argv)
    areas = json.loads((args.folder / 'areas.json').read_text(encoding='utf-8'))['areas']
    points = np.concatenate([[[a['lon'], a['lat']] for a in areas], *_slopes(args.folder / 'eu_all_runs.geojsonl').values()])
    save_towns(fetch_towns(points, args.build), args.out)
    print(f'{args.out}: {len(load_towns(args.out))} towns, {args.out.stat().st_size / 1e3:.0f} kB')


if __name__ == '__main__':
    sys.exit(main())
