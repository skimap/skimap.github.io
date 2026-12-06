"""Self-hosted Protomaps basemap: a low-zoom region around every resort plus detailed resort extracts.

    python -m tools.build_basemap --dry-run     # print how big the extracts would be
    python -m tools.build_basemap OUT.pmtiles   # build the merged archive
"""
import hashlib
import json
import math
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Iterator

from pmtiles.reader import MmapSource, Reader
from pmtiles.tile import Compression, TileType, deserialize_directory, deserialize_header
from pmtiles.writer import Writer

from tools.tilemath import load_config, resort_bboxes

REPO = Path(__file__).resolve().parent.parent
MAP_DATA = REPO / 'frontend' / 'public' / 'map_data.json'
# Fonts and sprites the Protomaps style asks for; pinned so a build is reproducible.
ASSETS_REPO = 'https://github.com/protomaps/basemaps-assets'
ASSETS_COMMIT = '028c18f713baecad011301ff7a69acc39bcc2ae7'
FONTSTACKS = ['Noto Sans Regular', 'Noto Sans Medium', 'Noto Sans Italic']
SPRITE_FLAVOR = 'light'


def source_url(cfg: dict) -> str:
    return f'https://build.protomaps.com/{cfg["protomaps_build"]}.pmtiles'


def basemap_key(bboxes: dict, cfg: dict) -> str:
    """Changes whenever the extract would change: resort boxes, Protomaps build or zooms."""
    boxes = sorted([round(v, 4) for v in box] for box in bboxes.values())
    ident = {'boxes': boxes, 'build': cfg['protomaps_build'],
             'region_pad_km': cfg.get('region_pad_km'),
             'region_max_zoom': cfg['region_max_zoom'], 'resort_max_zoom': cfg['resort_max_zoom']}
    return hashlib.sha256(json.dumps(ident, sort_keys=True).encode()).hexdigest()[:12]


def region_geojson(bboxes: dict, cfg: dict) -> dict:
    """One padded box per resort, as a MultiPolygon: resorts sit far apart (one is in Utah),
    so a single union box would pull in most of the northern hemisphere."""
    pad = cfg['region_pad_km']
    polys = []
    for w, s, e, n in sorted(bboxes.values()):
        dlat = pad / 110.57
        dlon = pad / (111.32 * math.cos(math.radians((s + n) / 2)))
        w, e = max(-180.0, w - dlon), min(180.0, e + dlon)
        s, n = max(-85.0, s - dlat), min(85.0, n + dlat)
        polys.append([[[w, s], [e, s], [e, n], [w, n], [w, s]]])
    return {'type': 'MultiPolygon', 'coordinates': polys}


def extract_cmds(bboxes: dict, cfg: dict, tmp: Path) -> list[list[str]]:
    src = source_url(cfg)
    zr = cfg['region_max_zoom']
    cmds = [['pmtiles', 'extract', src, str(tmp / 'region.pmtiles'),
             f'--region={tmp / "region.geojson"}', f'--maxzoom={zr}']]
    for i, (_, box) in enumerate(sorted(bboxes.items())):
        bbox = ','.join(f'{v:.6f}' for v in box)
        cmds.append(['pmtiles', 'extract', src, str(tmp / f'resort{i:03d}.pmtiles'), f'--bbox={bbox}',
                     f'--minzoom={zr + 1}', f'--maxzoom={cfg["resort_max_zoom"]}'])
    return cmds


def tile_entries(path: Path) -> Iterator[tuple[int, bytes]]:
    """Every (tile_id, raw tile bytes) in an archive, in tile id order."""
    with open(path, 'rb') as f:
        get = MmapSource(f)
        header = deserialize_header(get(0, 127))

        def walk(offset, length):
            for e in deserialize_directory(get(offset, length)):
                if e.run_length == 0:
                    yield from walk(header['leaf_directory_offset'] + e.offset, e.length)
                else:
                    data = get(header['tile_data_offset'] + e.offset, e.length)
                    for i in range(e.run_length):
                        yield e.tile_id + i, data

        yield from walk(header['root_offset'], header['root_length'])


def merge_archives(parts: list[Path], out: Path) -> int:
    """Merge MVT archives into one; the first archive holding a tile wins.
    Header bounds are the union, metadata comes from the first (region) part."""
    owner: dict[int, int] = {}
    headers = []
    for i, part in enumerate(parts):
        with open(part, 'rb') as f:
            headers.append(Reader(MmapSource(f)).header())
        for tid, _ in tile_entries(part):
            owner.setdefault(tid, i)
    with open(parts[0], 'rb') as f:
        metadata = Reader(MmapSource(f)).metadata()
    tmp = out.with_suffix('.pmtiles.tmp')
    with open(tmp, 'wb') as f:
        w = Writer(f)
        # Read each part once, in order, and keep the tiles it owns; the writer sorts entries.
        for i, part in enumerate(parts):
            for tid, data in tile_entries(part):
                if owner.get(tid) == i:
                    w.write_tile(tid, data)
                    owner[tid] = -1
        first = headers[0]
        w.finalize({
            'tile_type': TileType.MVT, 'tile_compression': Compression.GZIP,
            'min_zoom': min(h['min_zoom'] for h in headers), 'max_zoom': max(h['max_zoom'] for h in headers),
            'min_lon_e7': min(h['min_lon_e7'] for h in headers), 'min_lat_e7': min(h['min_lat_e7'] for h in headers),
            'max_lon_e7': max(h['max_lon_e7'] for h in headers), 'max_lat_e7': max(h['max_lat_e7'] for h in headers),
            'center_zoom': first['center_zoom'], 'center_lon_e7': first['center_lon_e7'],
            'center_lat_e7': first['center_lat_e7'],
        }, metadata)
    tmp.replace(out)
    return len(owner)


def _run(cmd: list[str], cfg: dict) -> subprocess.CompletedProcess:
    try:
        return subprocess.run(cmd, check=True, capture_output=True, text=True)
    except subprocess.CalledProcessError as e:
        sys.exit(f'{" ".join(cmd)} failed:\n{e.stdout}{e.stderr}\n'
                 f'If {source_url(cfg)} no longer exists, set "protomaps_build" in '
                 f'tools/tiles_config.json to a current build (YYYYMMDD) from https://maps.protomaps.com/builds/')


def build_basemap(bboxes: dict, cfg: dict, out: Path, dry_run: bool = False) -> Path:
    with tempfile.TemporaryDirectory() as tmp_name:
        tmp = Path(tmp_name)
        (tmp / 'region.geojson').write_text(json.dumps(region_geojson(bboxes, cfg)))
        cmds = extract_cmds(bboxes, cfg, tmp)
        for cmd in cmds:
            res = _run(cmd + (['--dry-run'] if dry_run else []), cfg)
            if dry_run:
                print(' '.join(cmd[3:]), '\n', (res.stdout + res.stderr).strip(), sep='')
        if dry_run:
            return out
        out.parent.mkdir(parents=True, exist_ok=True)
        n = merge_archives([Path(c[3]) for c in cmds], out)
        print(f'{out}: {n} tiles, {out.stat().st_size / 1e6:.1f} MB')
    return out


def copy_fonts(out_dir: Path) -> Path:
    """Glyphs and the light sprite from protomaps/basemaps-assets into out_dir/assets/."""
    assets = out_dir / 'assets'
    with tempfile.TemporaryDirectory() as tmp_name:
        repo = Path(tmp_name) / 'basemaps-assets'
        paths = [f'fonts/{f}' for f in FONTSTACKS] + ['sprites/v4']
        for cmd in (['git', 'init', '-q', str(repo)],
                    ['git', '-C', str(repo), 'remote', 'add', 'origin', ASSETS_REPO],
                    ['git', '-C', str(repo), 'sparse-checkout', 'set', '--no-cone', *paths],
                    ['git', '-C', str(repo), 'fetch', '-q', '--depth', '1', '--filter=blob:none',
                     'origin', ASSETS_COMMIT],
                    ['git', '-C', str(repo), 'checkout', '-q', 'FETCH_HEAD']):
            subprocess.run(cmd, check=True)
        for font in FONTSTACKS:
            shutil.copytree(repo / 'fonts' / font, assets / 'fonts' / font, dirs_exist_ok=True)
        sprites = assets / 'sprites' / 'v4'
        sprites.mkdir(parents=True, exist_ok=True)
        for f in (repo / 'sprites' / 'v4').glob(f'{SPRITE_FLAVOR}*'):
            shutil.copy(f, sprites / f.name)
    return assets


def project_bboxes(cfg: dict) -> dict:
    ski_areas = json.loads(MAP_DATA.read_text())['ski_areas']
    return resort_bboxes(ski_areas, cfg['resort_pad_km'])


if __name__ == '__main__':
    args = sys.argv[1:]
    cfg = load_config()
    if args == ['--dry-run']:
        build_basemap(project_bboxes(cfg), cfg, Path('basemap.pmtiles'), dry_run=True)
    elif len(args) == 1:
        build_basemap(project_bboxes(cfg), cfg, Path(args[0]))
    else:
        sys.exit(__doc__)
