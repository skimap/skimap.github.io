#!/usr/bin/env python3
"""Pack a {z}/{x}/{y}.png tile folder into one PMTiles archive.

One file instead of tens of thousands: uploads become a single PUT, and the browser reads
tiles out of it with HTTP range requests (Backblaze B2 supports them). Identical tiles,
such as the many empty-edge tiles, are stored once.

    python tools/pack_pmtiles.py tiles/piste tiles/piste.pmtiles
"""
import math
import sys
from pathlib import Path

from pmtiles.tile import Compression, TileType, zxy_to_tileid
from pmtiles.writer import Writer


def tile_lon(x, z):
    return x / 2 ** z * 360.0 - 180.0


def tile_lat(y, z):
    return math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / 2 ** z))))


def pack(src: Path, dst: Path):
    tiles = []
    for png in src.glob('*/*/*.png'):
        try:
            z, x, y = int(png.parent.parent.name), int(png.parent.name), int(png.stem)
        except ValueError:
            continue
        tiles.append((zxy_to_tileid(z, x, y), z, x, y, png))
    if not tiles:
        sys.exit(f'No tiles found under {src}')
    tiles.sort()
    zmax = max(t[1] for t in tiles)
    top = [t for t in tiles if t[1] == zmax]
    bounds = (tile_lon(min(t[2] for t in top), zmax), tile_lat(max(t[3] for t in top) + 1, zmax),
              tile_lon(max(t[2] for t in top) + 1, zmax), tile_lat(min(t[3] for t in top), zmax))
    tmp = dst.with_suffix('.pmtiles.tmp')
    with open(tmp, 'wb') as f:
        w = Writer(f)
        for tid, *_, png in tiles:
            w.write_tile(tid, png.read_bytes())
        w.finalize({
            'tile_type': TileType.PNG, 'tile_compression': Compression.NONE,
            'min_zoom': min(t[1] for t in tiles), 'max_zoom': zmax,
            'min_lon_e7': int(bounds[0] * 1e7), 'min_lat_e7': int(bounds[1] * 1e7),
            'max_lon_e7': int(bounds[2] * 1e7), 'max_lat_e7': int(bounds[3] * 1e7),
            'center_zoom': 8, 'center_lon_e7': int((bounds[0] + bounds[2]) / 2 * 1e7),
            'center_lat_e7': int((bounds[1] + bounds[3]) / 2 * 1e7),
        }, {'name': f'siterkep.hu {src.name}', 'attribution': 'siterkep.hu'})
    tmp.replace(dst)
    print(f'{dst}: {len(tiles)} tiles, {dst.stat().st_size / 1e6:.1f} MB')


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    pack(Path(sys.argv[1]), Path(sys.argv[2]))
