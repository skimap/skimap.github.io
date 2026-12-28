"""Opening hours, website and phone of the huts beside the slopes, where OpenStreetMap has them.

hut_info.tsv.gz beside this file goes with huts.tsv.gz (tools/huts.py), whose source leaves these out. A build only
reads it. To make it again after huts.tsv.gz (needs curl and `pip install osmium`; it reads OpenStreetMap's whole world
file twice, 90 GB each time and about 40 minutes on a fast line, and keeps none of it):

    python -m tools.hut_info WORK_DIR [--planet URL]

A line is latitude, longitude and kind of the hut as in huts.tsv.gz, then the hours in OpenStreetMap's notation
(wiki.openstreetmap.org/wiki/Key:opening_hours), the website and the phone; any of the last three may be empty.
"""
from __future__ import annotations

import argparse
import gzip
import itertools
import json
import math
import re
import struct
import subprocess
import sys
import time
import unicodedata
from collections import defaultdict
from collections.abc import Iterable
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from typing import NamedTuple

from tools.huts import KINDS, Hut, _metres, load_huts

INFO_FILE = Path(__file__).with_name('hut_info.tsv.gz')
PLANET = 'https://osm-planet-eu-central-1.s3.dualstack.eu-central-1.amazonaws.com/planet/pbf/2026/planet-261221.osm.pbf'
HOURS, WEB = ('opening_hours',), ('website', 'contact:website', 'url')
PHONE = ('phone', 'contact:phone', 'contact:mobile')
SAME_NAME_M = 150   # a building's first corner lies this far from its middle at most
NAMELESS_M = 25     # without a name on both sides only the place counts
MAX_HOURS, MAX_WEB = 160, 200
CELL = 0.002        # degrees, more than SAME_NAME_M to the north
CHUNK, OVER = 160_000_000, 36_000_000  # bytes read at once, and how far the last block of them may reach
WORKERS = 6  # about 500 MB of memory each


class Info(NamedTuple):
    hours: str
    web: str
    phone: str


def fold(name: str) -> str:
    return ''.join(c for c in unicodedata.normalize('NFKD', name.lower()) if c.isalnum())


def info_of(tags: dict[str, str]) -> Info | None:
    """What the app can show of a place's tags; None when that is nothing."""
    first = lambda keys: next((' '.join(tags[k].split()) for k in keys if tags.get(k, '').strip()), '')
    hours, web, phone = first(HOURS), first(WEB).split(';')[0].strip(), re.split('[;,/]', first(PHONE))[0].strip()
    phone = re.sub(r'^(\+\d+)\s*\(0\)\s*', r'\1 ', phone)  # that 0 is dialled only inside the country
    if web and not re.match('https?://', web, re.I):
        web = f'https://{web}'
    if not re.fullmatch(r'https?://[^\s"\'<>@]+\.[^\s"\'<>@]+', web, re.I) or len(web) > MAX_WEB:
        web = ''
    if not re.fullmatch(r'\+?[\d\s().-]{6,24}', phone):
        phone = ''
    out = Info(hours if len(hours) <= MAX_HOURS else '', web, phone)
    return out if any(out) else None


def join(huts: Iterable[Hut], places: Iterable[tuple[float, float, str, dict[str, str]]]) -> dict[Hut, Info]:
    """The tags of the nearest place (lat, lon, name, tags) of the same name; toilets are left out."""
    cells = defaultdict(list)
    for lat, lon, name, tags in places:
        info = info_of(tags)
        if info:
            cells[int(lat // CELL), int(lon // CELL)].append((lat, lon, fold(name), info))
    out = {}
    for h in huts:
        if h.kind == 't':
            continue
        y, x, name = int(h.lat // CELL), int(h.lon // CELL), fold(h.name)
        near = [(_metres((h.lon, h.lat), (lon, lat)), info) for dy, dx in itertools.product((-1, 0, 1), repeat=2)
                for lat, lon, other, info in cells.get((y + dy, x + dx), ()) if other == name]
        near = [n for n in near if n[0] <= (SAME_NAME_M if name else NAMELESS_M)]
        if near:
            out[h] = min(near)[1]
    return out


def save_info(info: dict[Hut, Info], path: Path = INFO_FILE) -> None:
    text = ''.join('\t'.join((f'{h.lat:.5f}', f'{h.lon:.5f}', h.kind, *i)) + '\n' for h, i in sorted(info.items()))
    path.write_bytes(gzip.compress(text.encode(), 9, mtime=0))


def load_info(path: Path = INFO_FILE) -> dict[tuple[float, float, str], Info]:
    with gzip.open(path, 'rt', encoding='utf-8') as f:
        rows = [line.rstrip('\n').split('\t') for line in f]
    return {(float(lat), float(lon), kind): Info(*rest) for lat, lon, kind, *rest in rows}


# -- reading the world file in pieces: it is a row of blocks that can each be read alone --

def _bytes(url: str, start: int, end: int) -> bytes:
    for wait in (2, 5, 20, 0):
        got = subprocess.run(['curl', '-sS', '--fail', '-m', '170', '-r', f'{start}-{end - 1}', url], capture_output=True).stdout
        if len(got) == end - start:
            return got
        time.sleep(wait)
    raise OSError(f'bytes {start} to {end} of the world file did not come')


def _block_size(header: bytes) -> int:
    """The length that a block's header gives for its content: the number after the field mark 0x18."""
    value = shift = 0
    for c in header[header.rfind(b'\x18') + 1:]:
        value |= (c & 127) << shift
        shift += 7
    return value


def _piece(url: str, size: int, i: int, head: bytes, work: Path) -> Path | None:
    """The blocks that begin in the i-th piece, as a file of their own."""
    data = _bytes(url, i * CHUNK, min(size, (i + 1) * CHUNK + OVER))
    at, out = data.find(b'\x0a\x07OSMData') - 4, [head]
    if at < 0:
        return None
    while at < CHUNK and at < len(data):
        n = struct.unpack('>I', data[at:at + 4])[0]
        header = data[at + 4:at + 4 + n]
        if not header.startswith(b'\x0a\x07OSMData'):
            raise ValueError(f'piece {i}: no block at {at}')
        end = at + 4 + n + _block_size(header)
        out.append(data[at:end])
        at = end
    path = work / f'{i}.pbf'
    path.write_bytes(b''.join(out))
    return path


def _read(job) -> list:
    """The first time the places with tags we want: [lat, lon, name, tags], or [node, None, name, tags] for a building
    that is called like a hut. The second time [node, lat, lon] of the buildings' corners."""
    import osmium  # only here: no build needs it
    url, size, i, head, work, cells, names, ids = job
    path, out = _piece(url, size, i, head, work), []
    if path is None:
        return out
    osm = osmium.osm
    kinds = [('tourism', k) if k == 'alpine_hut' else ('amenity', k) for k, v in KINDS.items() if v != 't']
    try:
        if ids:
            for o in osmium.FileProcessor(path, osm.NODE).with_filter(osmium.filter.IdFilter(ids)):
                out.append([o.id, o.location.lat, o.location.lon])
            return out
        for o in osmium.FileProcessor(path, osm.NODE | osm.WAY).with_filter(osmium.filter.TagFilter(*kinds)):
            tags = {k: o.tags[k] for k in HOURS + WEB + PHONE if k in o.tags}
            name = o.tags.get('name', '')
            if tags and o.is_node():
                if (int(o.location.lat // CELL), int(o.location.lon // CELL)) in cells:
                    out.append([o.location.lat, o.location.lon, name, tags])
            elif tags and fold(name) in names:
                out.append([o.nodes[0].ref, None, name, tags])
    finally:
        path.unlink()
    return out


def places_of_planet(url: str, huts: list[Hut], work: Path) -> list:
    head = subprocess.run(['curl', '-sSI', '--fail', url], capture_output=True, text=True, check=True).stdout
    size = int(re.search(r'(?im)^content-length:\s*(\d+)', head)[1])
    start = _bytes(url, 0, 100_000)
    n = struct.unpack('>I', start[:4])[0]
    first = start[:4 + n + _block_size(start[4:4 + n])]
    cells = {(int(h.lat // CELL) + dy, int(h.lon // CELL) + dx) for h in huts for dy in (-1, 0, 1) for dx in (-1, 0, 1)}
    names = {fold(h.name) for h in huts if h.kind != 't'} - {''}

    def run(ids: list[int]) -> list:
        jobs = [(url, size, i, first, work, cells, names, ids) for i in range(math.ceil(size / CHUNK))]
        with ProcessPoolExecutor(WORKERS) as pool:
            return [row for rows in pool.map(_read, jobs) for row in rows]

    places = run([])
    corners = [p[0] for p in places if p[1] is None]
    where = {i: (lat, lon) for i, lat, lon in run(corners)} if corners else {}
    return [p if p[1] is not None else [*where[p[0]], *p[2:]] for p in places if p[1] is not None or p[0] in where]


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('work', type=Path, help='an empty folder for the pieces, up to 2 GB at once; the places found stay in it')
    ap.add_argument('--planet', default=PLANET, help='the address of the world file [%(default)s]')
    args = ap.parse_args(argv)
    args.work.mkdir(parents=True, exist_ok=True)
    huts, kept = load_huts(), args.work / 'places.json'
    if not kept.exists():
        kept.write_text(json.dumps(places_of_planet(args.planet, huts, args.work), ensure_ascii=False))
    info = join(huts, json.loads(kept.read_text()))
    save_info(info)
    print(f'{INFO_FILE}: {len(info)} of {sum(h.kind != "t" for h in huts)} places; '
          + ', '.join(f'{k} {sum(bool(getattr(i, k)) for i in info.values())}' for k in Info._fields))


if __name__ == '__main__':
    sys.exit(main())
