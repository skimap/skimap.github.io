"""Self-hosted Protomaps basemap: a low-zoom region around the tracks plus full detail right around them.
The areas come from the heat archive, so they follow where people actually skied.

    python -m tools.build_basemap --dry-run HEAT.pmtiles   # print how big the extracts would be
    python -m tools.build_basemap HEAT.pmtiles OUT.pmtiles # build the merged archive
"""
import hashlib
import json
import re
from datetime import date, timedelta
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Callable, Iterator

from pmtiles.reader import MmapSource, Reader
from pmtiles.tile import Compression, TileType, deserialize_directory, deserialize_header, tileid_to_zxy
from pmtiles.writer import Writer

from tools.tilemath import load_config, tile_lat, tile_lon

REPO = Path(__file__).resolve().parent.parent
# Fonts and sprites the Protomaps style asks for; pinned so a build is reproducible.
ASSETS_REPO = 'https://github.com/protomaps/basemaps-assets'
ASSETS_COMMIT = '028c18f713baecad011301ff7a69acc39bcc2ae7'
FONTSTACKS = ['Noto Sans Regular', 'Noto Sans Medium', 'Noto Sans Italic']
SPRITE_FLAVOR = 'light'
# What the map's style reads of the background map; style.test.ts compares the list with the style. A change
# reaches the small file (build_low_basemap) with the next cut of the basemap.
STYLE_READS = REPO / 'tools' / 'basemap_style.json'


# Protomaps publishes one build a day and deletes old ones, so a pinned date stops working.
LOOK_BACK_DAYS = 14


def source_url(cfg: dict) -> str:
    return f'https://build.protomaps.com/{cfg["protomaps_build"]}.pmtiles'


class BasemapUnavailable(RuntimeError):
    """The Protomaps build could not be extracted (most often: the dated build was deleted)."""


Tiles = set[tuple[int, int]]


def _zooms(cfg: dict) -> list[int]:
    return [cfg['region_zoom'], cfg['detail_zoom'], cfg['region_max_zoom'], cfg['resort_max_zoom'],
            cfg['world_max_zoom']]


def area_key(region_tiles: Tiles, detail_tiles: Tiles, cfg: dict) -> str:
    """Changes whenever the extracted area would change: the areas or the zooms.
    The areas are tile sets, so new tracks inside an area already covered keep the key."""
    ident = {'region': sorted(region_tiles), 'detail': sorted(detail_tiles), 'zooms': _zooms(cfg)}
    return hashlib.sha256(json.dumps(ident, sort_keys=True).encode()).hexdigest()[:12]


def area_record(region_tiles: Tiles, detail_tiles: Tiles, cfg: dict) -> dict:
    """What a basemap holds, kept beside it as base/<key>/area.json."""
    return {'region': sorted(map(list, region_tiles)), 'detail': sorted(map(list, detail_tiles)), 'zooms': _zooms(cfg)}


def basemap_key(region_tiles: Tiles, detail_tiles: Tiles, cfg: dict) -> str:
    """The bucket folder of one basemap: its area key, then the Protomaps build (YYYYMMDD) it was cut from.
    cfg["protomaps_build"] must already be a date here (see plan_base)."""
    return f'{area_key(region_tiles, detail_tiles, cfg)}-{cfg["protomaps_build"]}'


def _probe_build(build: str) -> bool:
    """Whether Protomaps still serves the daily build of that date (pmtiles reads its header)."""
    try:
        return subprocess.run(['pmtiles', 'show', source_url({'protomaps_build': build})],
                              capture_output=True, text=True, timeout=60).returncode == 0
    except (subprocess.SubprocessError, OSError):
        return False


def newest_build(probe: Callable[[str], bool] | None = None, today: date | None = None) -> str:
    """The date (YYYYMMDD) of the newest daily build Protomaps still serves, looking back LOOK_BACK_DAYS days."""
    day = today or date.today()
    for back in range(LOOK_BACK_DAYS):
        build = (day - timedelta(days=back)).strftime('%Y%m%d')
        if (probe or _probe_build)(build):
            return build
    raise BasemapUnavailable(f'no Protomaps daily build of the last {LOOK_BACK_DAYS} days answered '
                             f'(https://build.protomaps.com/YYYYMMDD.pmtiles)')


# Squares added around a newly missing one, so that tracks moving on a little do not cut the basemap again.
DETAIL_MARGIN = 2
REGION_MARGIN = 1


def _age_days(build: str, today: date) -> int | None:
    """Days since the daily build of that date (YYYYMMDD), None when it is no date."""
    if not re.fullmatch(r'\d{8}', build):
        return None
    try:
        return (today - date(int(build[:4]), int(build[4:6]), int(build[6:]))).days
    except ValueError:
        return None


def _around(tiles: Tiles, r: int, z: int) -> Tiles:
    """The zoom-z tiles within r tiles of any of these, themselves included."""
    n = 2 ** z
    return {(x + dx, y + dy) for x, y in tiles for dx in range(-r, r + 1) for dy in range(-r, r + 1)
            if 0 <= x + dx < n and 0 <= y + dy < n}


def plan_base(region: Tiles, detail: Tiles, cfg: dict, prev_key: str | None, prev_area: dict | None, today: date,
              probe: Callable[[str], bool] | None = None) -> tuple[str, Tiles, Tiles, dict] | None:
    """What to cut for the wanted squares: None while the live basemap (prev_key, holding prev_area) has
    them all at the same zooms and is at most basemap_max_age_days old, else (key, region, detail, cfg with
    the Protomaps build). A cut for missing squares keeps the live ones and takes a margin around the
    missing ones; one for age or zooms takes the wanted squares alone, so old ones go. A date in
    "protomaps_build" is used as it is and does not age. Without prev_area (a basemap from before it was
    recorded) only the very same squares count as covered. Raises BasemapUnavailable when the newest
    build cannot be found."""
    pinned = cfg['protomaps_build']
    prev_hash, _, built = (prev_key or '').partition('-')
    age = _age_days(built, today)
    young = built == pinned if pinned != 'latest' else age is not None and 0 <= age <= cfg['basemap_max_age_days']
    try:
        old_region, old_detail = ({(x, y) for x, y in prev_area[k]} for k in ('region', 'detail'))
        same_zooms = prev_area['zooms'] == _zooms(cfg)
    except (KeyError, TypeError, ValueError):
        if young and prev_hash == area_key(region, detail, cfg):
            return None
    else:
        missing_region, missing_detail = region - old_region, detail - old_detail
        if young and same_zooms and not missing_region and not missing_detail:
            return None
        if same_zooms and (young or pinned != 'latest'):
            region = region | old_region | _around(missing_region, REGION_MARGIN, cfg['region_zoom'])
            detail = detail | old_detail | _around(missing_detail, DETAIL_MARGIN, cfg['detail_zoom'])
    cfg = {**cfg, 'protomaps_build': newest_build(probe, today) if pinned == 'latest' else pinned}
    return basemap_key(region, detail, cfg), region, detail, cfg


def footprint(heat: Path, z: int, pad: int) -> Tiles:
    """The zoom-z tiles that hold tracks (read from the heat archive), grown by pad tiles each way."""
    n = 2 ** z
    out: Tiles = set()
    for tid, _ in tile_entries(heat):
        tz, x, y = tileid_to_zxy(tid)
        if tz != z:
            continue
        for dx in range(-pad, pad + 1):
            for dy in range(-pad, pad + 1):
                if 0 <= x + dx < n and 0 <= y + dy < n:
                    out.add((x + dx, y + dy))
    return out


def tiles_geojson(tiles: Tiles, z: int) -> dict:
    """The tiles as one MultiPolygon of squares, for pmtiles extract --region."""
    polys = []
    for x, y in sorted(tiles):
        w, e, n, s = tile_lon(x, z), tile_lon(x + 1, z), tile_lat(y, z), tile_lat(y + 1, z)
        polys.append([[[w, s], [e, s], [e, n], [w, n], [w, s]]])
    return {'type': 'MultiPolygon', 'coordinates': polys}


def extract_cmds(cfg: dict, tmp: Path) -> list[list[str]]:
    """The whole world at low zoom, a region around the tracks in the middle zooms and the full
    detail right around them. The region comes first: merge_archives takes its metadata."""
    src = source_url(cfg)
    zw, zr = cfg['world_max_zoom'], cfg['region_max_zoom']
    return [['pmtiles', 'extract', src, str(tmp / 'region.pmtiles'), f'--region={tmp / "region.geojson"}',
             f'--minzoom={zw + 1}', f'--maxzoom={zr}'],
            ['pmtiles', 'extract', src, str(tmp / 'detail.pmtiles'), f'--region={tmp / "detail.geojson"}',
             f'--minzoom={zr + 1}', f'--maxzoom={cfg["resort_max_zoom"]}'],
            ['pmtiles', 'extract', src, str(tmp / 'world.pmtiles'), '--bbox=-180,-85.05,180,85.05',
             f'--maxzoom={zw}']]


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


def _run(cmd: list[str], cfg: dict, capture: bool = False) -> subprocess.CompletedProcess:
    """Run a pmtiles command. Its output goes straight to the log, so a long download shows its
    progress as it happens (capture only for --dry-run, whose summary is printed afterwards)."""
    print(f'basemap: $ {" ".join(cmd)}', flush=True)
    try:
        if capture:
            return subprocess.run(cmd, check=True, capture_output=True, text=True)
        return subprocess.run(cmd, check=True)
    except (subprocess.CalledProcessError, OSError) as e:
        out = f'{getattr(e, "stdout", "") or ""}{getattr(e, "stderr", "") or ""}' or str(e)
        raise BasemapUnavailable(
            f'{" ".join(cmd)} failed:\n{out}\nIf {source_url(cfg)} no longer exists, set "protomaps_build" in '
            f'tools/tiles_config.json to "latest", or to a current build (YYYYMMDD) from '
            f'https://maps.protomaps.com/builds/') from e


def build_basemap(region_tiles: Tiles, detail_tiles: Tiles, cfg: dict, out: Path, dry_run: bool = False) -> Path:
    with tempfile.TemporaryDirectory() as tmp_name:
        tmp = Path(tmp_name)
        (tmp / 'region.geojson').write_text(json.dumps(tiles_geojson(region_tiles, cfg['region_zoom'])))
        (tmp / 'detail.geojson').write_text(json.dumps(tiles_geojson(detail_tiles, cfg['detail_zoom'])))
        cmds = extract_cmds(cfg, tmp)
        for cmd in cmds:
            res = _run(cmd + (['--dry-run'] if dry_run else []), cfg, capture=dry_run)
            if dry_run:
                print('basemap:', ' '.join(cmd[3:]), '\n', (res.stdout + res.stderr).strip(), sep='')
        if dry_run:
            return out
        out.parent.mkdir(parents=True, exist_ok=True)
        n = merge_archives([Path(c[3]) for c in cmds], out)
        print(f'basemap: {out}: {n} tiles, {out.stat().st_size / 1e6:.1f} MB')
    return out


def low_cmd(basemap: Path, out: Path, cfg: dict) -> list[str]:
    reads = json.loads(STYLE_READS.read_text())
    return ['tile-join', '-f', '-q', '-pk', '-pg', f'-z{cfg["region_max_zoom"]}', '-o', str(out),
            *(a for name in reads['attributes'] for a in ('-y', name)),
            '-j', json.dumps({'landuse': ['in', 'kind', *reads['landuse']]}), str(basemap)]


def build_low_basemap(basemap: Path, out: Path, cfg: dict) -> Path:
    """The zooms up to region_max_zoom of a basemap as a file of their own, with only what the style draws. A phone
    opens the map with it: Cloudflare keeps it (the whole basemap is over its 512 MB) and its directory
    comes with the first request."""
    # in the folder, by name: the command line is written into the archive
    subprocess.run(low_cmd(Path(basemap.name), out.absolute(), cfg), cwd=basemap.parent, check=True)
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


def track_areas(heat: Path, cfg: dict) -> tuple[Tiles, Tiles]:
    """(region tiles, detail tiles) around the tracks in the heat archive. The detail area (full basemap
    and hillshade) reaches detail_pad tiles past the tracks, so a wide screen at resort zoom rarely sees
    where it ends; the region reaches footprint_pad tiles."""
    return (footprint(heat, cfg['region_zoom'], cfg['footprint_pad']),
            footprint(heat, cfg['detail_zoom'], cfg['detail_pad']))


if __name__ == '__main__':
    args = sys.argv[1:]
    cfg = load_config()
    if len(args) == 2 and args[0] == '--dry-run':
        build_basemap(*track_areas(Path(args[1]), cfg), cfg, Path('basemap.pmtiles'), dry_run=True)
    elif len(args) == 2:
        build_basemap(*track_areas(Path(args[0]), cfg), cfg, Path(args[1]))
    else:
        sys.exit(__doc__)
