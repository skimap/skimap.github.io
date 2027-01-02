"""Build every tile archive and publish it: to R2, or with --local into a folder.

    python -m tools.build_tiles                      # build and publish to R2 (needs R2_* env vars)
    python -m tools.build_tiles --dry-run            # build only, upload nothing
    python -m tools.build_tiles --local DIR          # publish into DIR, laid out like the bucket
    python -m tools.build_tiles --skip-basemap ...   # never build the basemap or hillshade

The basemap and hillshade cover the areas around the tracks (read from the heat archive) and are
cut again only when the live one no longer covers those areas, the zooms change or its Protomaps build is older
than basemap_max_age_days (see plan_base). The cut runs beside the other stages; one still running when they
are done is swapped into the published build afterwards. If no Protomaps build can be found or extracted,
the tracks are still published over the previous basemap.

A file with the same bytes as the live map's keeps its address there (tools/upload_r2.py), so it is not
uploaded and no phone fetches it again.

The Europe route files are built in a process of their own, beside the routes and sun stages.

With --cache the surface is computed only for the areas something changed for, and the europe, routes
and Europe routes stages are taken whole from the cache while everything they are made from is the same.
The europe stage also needs SKIMAP_OSM_DIR (tools/osm_files.py): without ETags it cannot tell.

A build that loses slopes or a whole feature against the live map is not published (tools/publish_check.py), unless
--accept-changes gives the reason.
"""
import argparse
import gzip
import json
import math
import multiprocessing
import os
import shutil
import subprocess
import sys
import time
from concurrent.futures import Executor, ProcessPoolExecutor, ThreadPoolExecutor
from contextlib import contextmanager
from datetime import date, datetime, timezone
from pathlib import Path

from tools.addresses import ADDRESSES, assign, seed
from tools.area_cards import build_cards, card_hashes, mark_cards, prune_cards, upload_cards
from tools.area_names import name_areas
from tools.build_basemap import (ASSETS_COMMIT, BasemapUnavailable, area_record, basemap_key, build_basemap,
                                 build_low_basemap, copy_fonts, plan_base, track_areas)
from tools.build_hillshade import VERSION as HILLSHADE_VERSION
from tools.build_hillshade import build_hillshade, dem_heights
from tools.build_surface import DRAWN_SEGMENTS, build_surface
from tools.build_vectors import DEFAULT_RENDERER, POINTS_NAME, build_vectors, for_phones
from tools.build_sun import build_sun, recorded_areas, sun_points
from tools.canopy import eth_canopy_heights
from tools.europe import build_europe, input_etags, kept_etags
from tools.europe_hillshade import build_eu_hillshade
from tools.europe_rollout import load_priority, write_status
from tools.europe_sun import build_eu_sun
from tools.fetch_day import EXPORTED_FILE
from tools.edge_grades import keep_still, speed_model, speed_table, table_speed
from tools.europe_routes import (_read_jsonl, build_eu_routes, index_hashes, prune_area_routes, tracked_areas,
                                 upload_area_routes)
from tools.routes import _read_descents, build_routes
from tools.hut_info import load_info
from tools.huts import load_huts, write_huts
from tools.low_edge import add_low_edges
from tools.offline_index import (ARCHIVES, JSON_FILES, bucket_source, load_resorts, local_source, shade_sizes, sun_blocks,
                                 write_offline_index)
from tools.osm_files import env_folder
from tools.publish_check import check, check_features, read_removed
from tools.resorts import build_resorts
from tools.stage_cache import StageCache, cached_stage, code_key, digest, watch
from tools.status_match import PREFIX as STATUS_PREFIX
from tools.status_match import build_status, mark_status, name_runs, status_hashes
from tools.status_names import NAMES_FILE as STATUS_NAMES
from tools.status_names import load_names
from tools.surface.decisions import load_decisions
from tools.tilemath import load_config
from tools.towns import add_towns, load_towns
from tools.tracked_areas import AREAS_FILE
from tools.unnamed import fill_names
from tools.upload_r2 import (LocalClient, _exists, _get_json, bucket_errors, kept_manifests, live_state, prune,
                             publish, put_area, r2_client, read_manifest, swap_base, write_manifest)

REPO = Path(__file__).resolve().parent.parent
MAX_BASEMAP_BYTES = 3 * 10 ** 9
BASE_NAMES = ('basemap', 'hillshade')
LOW_NAME = 'basemaplow'  # beside them, but the map also works without it: the app then reads the whole basemap
LIFTS = REPO / 'json' / 'lifts' / 'lifts.geojson'
SKI_AREAS = REPO / 'frontend' / 'public' / 'map_data.json'  # merge.py made it from this build's tracks
RUNS = REPO / 'json' / 'runs' / 'runs.geojson'
TRACKED = REPO / AREAS_FILE
AREA_NAMES = REPO / 'build' / 'day' / 'area_names.json'  # names the owner approved, written by tools/fetch_day.py
PRIORITY_FILE = REPO / 'build' / 'priority.json'  # the owner's priority areas, written by tools/fetch_day.py
# what later stages and the publish read of the europe stage
EUROPE_FILES = ['europe.pmtiles', 'areas.json', 'eu_all_runs.geojsonl', 'eu_route_runs.jsonl', 'eu_lifts.jsonl', 'eu_lift_marks.jsonl']


def gdal_env():
    """The terrain-model reads' GDAL settings (HTTP retries, no directory listings), as hillshade uses."""
    import rasterio
    from tools.build_hillshade import GDAL_ENV
    return rasterio.Env(**GDAL_ENV)


def make_version(sha: str) -> str:
    return f'{datetime.now(timezone.utc):%Y%m%d-%H%M}-{sha}'


def git_sha() -> str:
    return subprocess.run(['git', 'rev-parse', '--short=7', 'HEAD'], cwd=REPO, check=True,
                          capture_output=True, text=True).stdout.strip()


def offline_index(work: Path, files: dict[str, Path], base_files: dict[str, Path | None], base_key: str,
                  client, bucket: str, shade: bool = False) -> Path:
    """offline.json for this build: archives from the files just built, or from the bucket's copy
    of a basemap or hillshade that is being reused. `shade`: the build links the European terrain shading."""
    sources = {k: local_source(p) for k, p in files.items() if p.suffix == '.pmtiles'}
    for name, path in base_files.items():
        if name not in ARCHIVES:
            continue
        bucket_key = f'base/{base_key}/{name}.pmtiles'
        if path is not None:
            sources[name] = local_source(path)
        elif _exists(client, bucket, bucket_key):
            sources[name] = bucket_source(client, bucket, bucket_key)
        else:
            print(f'warning: base archive {name} not found in the bucket, offline.json lists no {name} tiles',
                  file=sys.stderr)
    sizes = {k: files[k].stat().st_size for k in JSON_FILES if k in files}
    areas = runs = None
    if 'areas' in files:
        areas = json.loads(files['areas'].read_text(encoding='utf-8'))['areas']
        runs = files['areas'].parent / 'eu_all_runs.geojsonl'
    shaded = None
    if shade:
        try:
            shaded = shade_sizes(client, bucket)
        except Exception as e:  # only the type: the text may hold the endpoint
            print(f'warning: terrain shading tiles not listed, offline.json counts none: {type(e).__name__}',
                  file=sys.stderr)
    return write_offline_index(work / 'offline.json', work / 'tracks' / POINTS_NAME, load_resorts(), sources, sizes,
                               sun_sizes=sun_blocks(files['sun']) if 'sun' in files else None,
                               areas=areas, runs=runs,
                               eu_sun_sizes=sun_blocks(files['suneu']) if 'suneu' in files else None, shade=shaded)


def published_speed(client, bucket: str, live: dict | None) -> dict | None:
    """The live map's speed table; None when it has none or it cannot be read."""
    if client is None or not (live and live.get('speed')):
        return None
    try:
        return json.loads(client.get_object(Bucket=bucket, Key=live['speed'])['Body'].read())
    except Exception as e:  # only the type: the text may hold the endpoint
        print(f'warning: published speed table not read, taking the new speeds: {type(e).__name__}', file=sys.stderr)
        return None


def kept_route_hashes(client, bucket: str) -> set[str]:
    """The area route files every kept build's index names."""
    hashes: set[str] = set()
    for manifest in kept_manifests(client, bucket).values():
        if manifest.get('routeseu'):
            body = client.get_object(Bucket=bucket, Key=manifest['routeseu'])['Body'].read()
            hashes |= index_hashes(json.loads(body))
    return hashes


def kept_card_hashes(client, bucket: str) -> set[str]:
    """The area cards every kept build names."""
    hashes: set[str] = set()
    for key in {m['areas'] for m in kept_manifests(client, bucket).values() if m.get('areas')}:
        hashes |= card_hashes(_get_json(client, bucket, key) or {})
    return hashes


def kept_status_hashes(client, bucket: str) -> set[str]:
    """The files of the resorts' lifts and slopes that every kept build names."""
    hashes: set[str] = set()
    for key in {m['areas'] for m in kept_manifests(client, bucket).values() if m.get('areas')}:
        hashes |= status_hashes(_get_json(client, bucket, key) or {})
    return hashes


def _today() -> date:
    return datetime.now(timezone.utc).date()


def read_exported(path: Path) -> int | None:
    """Epoch seconds the day export was obtained, None when there is no (readable) record."""
    try:
        v = json.loads(Path(path).read_text())['exported']
    except (OSError, ValueError, KeyError, TypeError):
        return None
    return int(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None


@contextmanager
def stage(name: str):
    """Print how long a stage took, also when it raises."""
    start = time.monotonic()
    try:
        yield
    finally:
        print(f'stage {name}: {time.monotonic() - start:.1f}s')


def _sha(path: Path | None) -> str | None:
    return digest(path.read_bytes()) if path is not None and path.exists() else None


def europe_stage(cache: StageCache | None, out_dir: Path, segments: Path | None, dem,
                 osm_dir: Path | None) -> dict[str, Path]:
    """build_europe, or its files from the cache when OpenSkiMap's three files, the drawn segments and the
    code are those they were made from."""
    etags = input_etags(osm_dir) if cache and osm_dir else [None]
    key = None if None in etags else digest(code_key('tools.europe', 'tools.build_hillshade', europe_stage), etags, _sha(segments), dem is not None)
    built: dict[str, Path] = {}
    gaps: list = []

    def run() -> bool:
        built.update(build_europe(out_dir, segments=segments, dem=watch(dem, gaps) if key else dem,
                                  osm_dir=osm_dir))
        if key and gaps:
            print('warning: europe not kept in the cache: the terrain model did not give every height',
                  file=sys.stderr)
        # not kept either: route files and lift names that are missing, and OpenSkiMap changing meanwhile
        return bool(key) and not gaps and (out_dir / 'eu_lifts.jsonl').exists() and kept_etags(osm_dir) == etags

    cached_stage(cache, 'europe', key, out_dir, EUROPE_FILES, run)
    return built or {'europe': out_dir / 'europe.pmtiles', 'areas': out_dir / 'areas.json'}


def routes_stage(cache: StageCache | None, work: Path, points: Path, descents: Path, runs: Path, dem,
                 table: dict | None, speed) -> Path:
    """routes.json, from the cache when its inputs are those it was made from."""
    profiles = work / 'surface' / 'run_profiles.json'
    out = work / 'routes.json'
    key = None if cache is None else digest(code_key('tools.routes', 'tools.build_hillshade', routes_stage),
                                            *map(_sha, (points, descents, LIFTS, runs, profiles)),
                                            table, dem is not None)
    gaps: list = []

    def run() -> bool:
        build_routes(points, descents, LIFTS, runs, profiles if profiles.exists() else None, out,
                     watch(dem, gaps) if key else dem, speed=speed)
        if gaps:
            print('warning: routes not kept in the cache: the terrain model did not give every height',
                  file=sys.stderr)
        return not gaps

    cached_stage(cache, 'routes', key, work, [out.name], run)
    return out


def eu_routes_pool() -> Executor:
    """One process for build_eu_routes, so that it has a core beside the routes and sun stages. Spawned: a
    fork could copy a lock that another thread holds."""
    return ProcessPoolExecutor(1, mp_context=multiprocessing.get_context('spawn'))


def _eu_routes_work(run_file: Path, lift_file: Path, points: Path, descents: Path, table: dict | None,
                    tracked: set[str], out_dir: Path, cache: StageCache | None, made_by: str
                    ) -> tuple[Path, dict[str, Path], StageCache | None]:
    """build_eu_routes in the worker, which makes its own speed function: one cannot be sent to it. Gives the
    cache back with what it used."""
    speed = table_speed(table) if table else speed_model(_read_descents(points, descents))
    return *build_eu_routes(run_file, lift_file, speed, tracked, out_dir, cache, made_by), cache


def eu_routes_stage(cache: StageCache | None, work: Path, eu_dir: Path, points: Path, descents: Path, runs: Path,
                    table: dict | None) -> tuple[Path, dict[str, Path]]:
    """(index, {hash: area file}) of the European route files; each area comes from the cache when its own
    inputs are those it was made from."""
    out_dir = work / 'routes-eu'
    shutil.rmtree(out_dir, ignore_errors=True)
    tracked = tracked_areas(runs) if runs.exists() else set()
    run_file, lift_file = eu_dir / 'eu_route_runs.jsonl', eu_dir / 'eu_lifts.jsonl'
    made_by = ''
    if cache is not None:
        # without a published table the speeds are fitted to the descents, here as in the routes stage
        fitted = [] if table else [_sha(points), _sha(descents)]
        made_by = digest(code_key('tools.europe_routes', _eu_routes_work), table, fitted)
    with eu_routes_pool() as pool:
        index, files, used = pool.submit(_eu_routes_work, run_file, lift_file, points, descents, table, tracked,
                                         out_dir, cache and cache.for_worker(), made_by).result()
    if used is not None:
        cache.take_over(used)
    return index, files


def mark_tracked(areas: Path, tracked: Path) -> None:
    """Marks the ski areas somebody recorded a descent in (fetch_runs.py lists them) in areas.json: the app
    lists those before anything is typed into the search. `areas` holds a run's first ski area only, so a
    resort inside a larger one can be missing (Val Gardena): those go under `more`, for the search alone."""
    ids = json.loads(tracked.read_text(encoding='utf-8'))['areas']
    doc = json.loads(areas.read_text(encoding='utf-8'))
    for a in doc['areas']:
        if a['id'] in ids:
            a['tracked'] = True
    known = {a['id'] for a in doc['areas']}
    doc['more'] = [{'id': i, 'name': a['name'], 'lon': round((a['bbox'][0] + a['bbox'][2]) / 2, 5),
                    'lat': round((a['bbox'][1] + a['bbox'][3]) / 2, 5), 'tracked': True}
                   for i, a in sorted(ids.items()) if i not in known and a.get('name')]
    areas.write_text(json.dumps(doc, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')


def address_stage(areas: Path, client, bucket: str, live: dict | None) -> tuple[dict[str, str], dict]:
    """Names the areas without a name after their lift or a town, and writes `slug`, the address, into areas.json. Returns
    {area id: address} and the list of addresses to keep. Raises when the kept list cannot be read: every link would
    get a new address."""
    doc = json.loads(areas.read_text(encoding='utf-8'))
    rows = [*doc['areas'], *doc.get('more', [])]
    lifts = areas.parent / 'eu_lifts.jsonl'
    n = fill_names(rows, _read_jsonl(lifts) if lifts.exists() else [])
    known = None if client is None else _get_json(client, bucket, ADDRESSES)
    if known is None:  # the first time: the recorded areas have theirs already
        published = _get_json(client, bucket, live['resorts']) if client is not None and live and live.get('resorts') else None
        known = seed({}, (published or {}).get('resorts', []))
    addresses, kept = assign(known, rows)
    for a in rows:
        a['slug'] = addresses[a['id']]
    areas.write_text(json.dumps(doc, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f'addresses: {len(rows)} ski areas, {len(kept.keys() - known.keys())} new; {n} without a name are called after a lift or a town')
    return addresses, kept


def cards_stage(cache: StageCache | None, work: Path, areas: Path, resorts: Path | None) -> Path:
    """The cards of the areas nobody has recorded, marked in areas.json; from the cache when neither the runs nor the
    recorded areas changed. Returns their folder."""
    recorded = {r['id'] for r in json.loads(resorts.read_text(encoding='utf-8'))['resorts']} if resorts else set()
    doc = json.loads(areas.read_text(encoding='utf-8'))
    wanted = {a['id'] for a in [*doc['areas'], *doc.get('more', [])]} - recorded
    runs, folder = areas.parent / 'eu_route_runs.jsonl', work / 'cards'
    shutil.rmtree(folder, ignore_errors=True)
    folder.mkdir(parents=True)
    key = cache and digest(code_key('tools.area_cards'), _sha(runs), sorted(wanted))
    cached_stage(cache, 'cards', key, folder, ['*.json'], lambda: build_cards(runs, wanted, folder))
    mark_cards(doc['areas'], json.loads((folder / 'index.json').read_text()))
    areas.write_text(json.dumps(doc, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    return folder


def status_stage(cache: StageCache | None, work: Path, areas: Path, run_ids: Path) -> Path:
    """The files that say which line of the map each reported lift and slope is, marked in areas.json; from the cache when
    neither the list of names nor the map's lines changed. `run_ids`: of the recorded areas (build_resorts), where there are
    any; their files name the runs too. Returns the folder."""
    folder = work / 'status'
    shutil.rmtree(folder, ignore_errors=True)
    folder.mkdir(parents=True)
    runs, lifts = areas.parent / 'eu_route_runs.jsonl', areas.parent / 'eu_lift_marks.jsonl'
    key = cache and digest(code_key('tools.status_match'), _sha(STATUS_NAMES), _sha(runs), _sha(lifts))
    cached_stage(cache, 'status', key, folder, ['*.json'], lambda: build_status(load_names(), runs, lifts, folder))
    doc = json.loads(areas.read_text(encoding='utf-8'))
    index = json.loads((folder / 'index.json').read_text())
    if run_ids.exists():
        index = name_runs(folder, index, json.loads(run_ids.read_text(encoding='utf-8')))
    mark_status([*doc['areas'], *doc.get('more', [])], index)
    areas.write_text(json.dumps(doc, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    return folder


def without_status(areas: Path) -> None:
    """Takes the marks of status_stage out of areas.json again."""
    doc = json.loads(areas.read_text(encoding='utf-8'))
    for a in [*doc['areas'], *doc.get('more', [])]:
        a.pop('status', None)
    areas.write_text(json.dumps(doc, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')


def without_cards(areas: Path) -> None:
    """Takes the cards out of areas.json again."""
    doc = json.loads(areas.read_text(encoding='utf-8'))
    for a in doc['areas']:
        a.pop('card', None)
        a.pop('runs', None)
    areas.write_text(json.dumps(doc, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')


class BasemapTooBig(RuntimeError):
    """The cut is over MAX_BASEMAP_BYTES."""


def has_base(client, bucket: str | None, key: str) -> bool:
    with bucket_errors('Not published: could not read the bucket'):
        return client is not None and all(_exists(client, bucket, f'base/{key}/{n}.pmtiles') for n in BASE_NAMES)


def _fetch(client, bucket: str, key: str, path: Path) -> None:
    body = client.get_object(Bucket=bucket, Key=key)['Body']
    with open(path, 'wb') as f:
        shutil.copyfileobj(body, f, 1 << 20)


def live_hillshade(client, bucket: str | None, prev_key: str | None, prev_area: dict | None, folder: Path) -> Path | None:
    """The live basemap's hillshade, fetched for a new cut to start from; None when there is none of this version
    or it cannot be fetched (every tile is then rendered again)."""
    # an area.json from before the version was recorded, or none, is of the first
    if not prev_key or (prev_area or {}).get('hillshade', 1) != HILLSHADE_VERSION:
        return None
    path = folder / 'live-hillshade.pmtiles'
    try:
        _fetch(client, bucket, f'base/{prev_key}/hillshade.pmtiles', path)
        return path
    except Exception as e:  # only the type: the text may hold the endpoint
        print(f'warning: the live hillshade could not be fetched: {type(e).__name__}', file=sys.stderr, flush=True)
        path.unlink(missing_ok=True)
        return None


def low_basemap(client, bucket: str | None, key: str, basemap: Path | None, work: Path, cfg: dict) -> dict[str, Path | None]:
    """{LOW_NAME: the file, or None where the bucket has it} for the basemap of this key, made from `basemap` or, for
    a live one from before there was such a file, from the bucket's. Empty when it cannot be made."""
    folder = work / 'base' / key
    live = folder / 'live-basemap.pmtiles'
    try:
        if basemap is None:
            if _exists(client, bucket, f'base/{key}/{LOW_NAME}.pmtiles'):
                return {LOW_NAME: None}
            folder.mkdir(parents=True, exist_ok=True)
            _fetch(client, bucket, f'base/{key}/basemap.pmtiles', live)
        low = build_low_basemap(basemap or live, folder / f'{LOW_NAME}.pmtiles', cfg)
        print(f'basemap: {LOW_NAME} {low.stat().st_size / 1e6:.1f} MB')
        return {LOW_NAME: low}
    except Exception as e:  # only the type: the text may hold the endpoint
        print(f'warning: no small basemap file: {type(e).__name__}', file=sys.stderr, flush=True)
        return {}
    finally:
        live.unlink(missing_ok=True)


def cut_basemap(client, bucket: str | None, work: Path, cfg: dict, region, detail,
                prev_key: str | None) -> tuple[str, dict[str, Path | None], dict | None]:
    """(basemap key, {name: new file, or None where the bucket has it}, what a new cut holds or None).
    prev_key is the live basemap to keep if it still covers the tracks, None when there is no whole one."""
    reused: dict[str, Path | None] = dict.fromkeys(BASE_NAMES)
    with stage('basemap'):
        with bucket_errors('Not published: could not read the bucket'):
            try:
                prev_area = _get_json(client, bucket, f'base/{prev_key}/area.json') if prev_key else None
            except ValueError:  # half written: cut as if there were none
                prev_area = None
        plan = plan_base(region, detail, cfg, prev_key, prev_area, _today())
        if plan is None:
            return prev_key, reused | low_basemap(client, bucket, prev_key, None, work, cfg), None
        _, cut_region, cut_detail, build_cfg = plan
        tries = [(cut_region, cut_detail)]
        if tries[0] != (region, detail):  # over the limit with the kept squares: once more without them
            tries.append((region, detail))
        for region, detail in tries:
            key = basemap_key(region, detail, build_cfg)
            if has_base(client, bucket, key):
                return key, reused | low_basemap(client, bucket, key, None, work, cfg), None
            base_dir = work / 'base' / key
            base_dir.mkdir(parents=True, exist_ok=True)
            basemap = build_basemap(region, detail, build_cfg, base_dir / 'basemap.pmtiles')
            size = basemap.stat().st_size
            if size <= MAX_BASEMAP_BYTES:
                break
            basemap.unlink()
            if (region, detail) != tries[-1]:
                print(f'basemap: {size / 1e9:.2f} GB is over the limit, cutting again without the squares kept '
                      f'from the live one', flush=True)
        else:
            raise BasemapTooBig(f'basemap is {size / 1e9:.2f} GB, over the {MAX_BASEMAP_BYTES / 1e9:.0f} GB limit: '
                                f'lower resort_max_zoom in tools/tiles_config.json.')
        known = live_hillshade(client, bucket, prev_key, prev_area, base_dir)
        files = {'basemap': basemap,
                 'hillshade': build_hillshade(detail, build_cfg, base_dir / 'hillshade.pmtiles', known)}
        if known:
            known.unlink()
        for name, path in files.items():
            print(f'basemap: {name} {path.stat().st_size / 1e6:.1f} MB')
        files |= low_basemap(client, bucket, key, basemap, work, cfg)
        return key, files, {**area_record(region, detail, build_cfg), 'hillshade': HILLSHADE_VERSION}


def swap_in_basemap(cut, client, bucket: str, work: Path, files: dict[str, Path], manifest: dict,
                    shade: bool) -> str | None:
    """Wait for a cut that outlasted the build and give the published build its result. Returns the new
    basemap's key, None when there is nothing new. Never fails the run: the new map is live already."""
    try:
        key, base_files, area = cut.result()
        if all(manifest.get(n) == f'base/{key}/{n}.pmtiles' for n in base_files) and area is None:
            return None
        if area is not None:
            put_area(client, bucket, key, area)
        offline = offline_index(work, files, base_files, key, client, bucket, shade=shade)
        if swap_base(client, bucket, manifest['version'], key, base_files, offline):
            print(f'basemap: {key} swapped into {manifest["version"]}')
        else:
            print('::warning::basemap not swapped in: the live map changed meanwhile', flush=True)
        return key
    except (BasemapUnavailable, BasemapTooBig) as e:
        print(f'::warning::basemap not rebuilt, keeping the previous one.\n{e}', flush=True)
    except (Exception, SystemExit) as e:  # only the type: the text may hold the endpoint
        print(f'::warning::basemap not swapped in: {type(e).__name__}', flush=True)
    return None


def finish_cache(cache: StageCache | None) -> None:
    """Drop what this build did not use; fail when a comparing build found the cache wrong."""
    if cache is None:
        return
    print(f'cache: {cache.sweep()} unused entries removed')
    if cache.differences:
        sys.exit('Cached results differ from fresh ones: ' + '; '.join(cache.differences))


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--skip-basemap', action='store_true', help='never build the basemap or hillshade')
    ap.add_argument('--dry-run', action='store_true', help='build only, upload nothing')
    ap.add_argument('--local', type=Path, metavar='DIR', help='publish into DIR instead of R2')
    ap.add_argument('--work', type=Path, default=REPO / 'build' / 'tiles', help='working folder')
    ap.add_argument('--renderer', type=Path, default=DEFAULT_RENDERER)
    ap.add_argument('--no-dem', action='store_true', help='do not fetch terrain-model heights (offline runs)')
    ap.add_argument('--input', type=Path, help='GPX folder (default: the renderer default)')
    ap.add_argument('--decisions', type=Path, help='slope section decisions from the day server (decisions.json)')
    ap.add_argument('--eu-minutes', type=float, metavar='N',
                    help='budget in minutes for the European sun and terrain shading, instead of the config '
                         '(0: build nothing new, publish what is cached)')
    ap.add_argument('--jobs', type=int, metavar='N',
                    help='surface areas built in parallel (default: the cores, at most 3; 1: one after another)')
    ap.add_argument('--automatic', action='store_true',
                    help='not started by an owner: never publish while the live map is paused (put back)')
    ap.add_argument('--accept-changes', metavar='REASON',
                    help='publish although the map loses slopes, giving why it is meant to')
    ap.add_argument('--removed', type=Path, metavar='PATH',
                    help='tracks the owner took off the map (removed.json), no loss when compared with the live map')
    ap.add_argument('--cache', type=Path, metavar='DIR',
                    help='keep results here for the next build and reuse those that still hold (default: none)')
    ap.add_argument('--compare-cache', action='store_true',
                    help='compute everything again and fail, after publishing, where the cache held something else')
    args = ap.parse_args(argv)
    if args.compare_cache and args.cache is None:
        ap.error('--compare-cache needs --cache')
    if args.jobs is not None and args.jobs < 1:
        ap.error('--jobs must be a whole number, 1 or more')
    if args.eu_minutes is not None and not (math.isfinite(args.eu_minutes) and args.eu_minutes >= 0):
        ap.error('--eu-minutes must be a number of minutes, 0 or more')

    cfg = load_config()
    if args.eu_minutes is not None:
        cfg = {**cfg, 'eu_sun_minutes': args.eu_minutes, 'eu_hillshade_minutes': args.eu_minutes}
    work = args.work
    cache = None if args.cache is None else StageCache(args.cache, compare=args.compare_cache)
    with bucket_errors('Not published: could not read the live map from the bucket'):
        if args.local:
            client, bucket = LocalClient(args.local), 'local'
        elif args.dry_run:
            client, bucket = None, None
        else:
            client, bucket = r2_client(), os.environ['R2_BUCKET']
        # The live map as this build found it: publish() refuses if it has changed by then (an undo).
        live = read_manifest(client, bucket) if client is not None else None
    # The gate asked about this long ago (toolchain, tests, fetches), so ask again: an undo since then
    # must not look like a pause an owner's manual build may clear.
    if args.automatic and live and live.get('paused'):
        sys.exit('Not published: the map was put back and automatic builds are paused.')
    with stage('tracks'):
        files = build_vectors(work / 'tracks', args.renderer, input_dir=args.input)
        region, detail = track_areas(files['heat'], cfg)
    prev_key = live['basemap'].split('/')[1] if live and 'basemap' in live else None
    cut = None
    has_prev = False  # a whole previous basemap, to publish over while the new one is still being cut
    if not args.skip_basemap:
        has_prev = prev_key is not None and has_base(client, bucket, prev_key)
        pool = ThreadPoolExecutor(1)
        cut = pool.submit(cut_basemap, client, bucket, work, cfg, region, detail, prev_key if has_prev else None)
        pool.shutdown(wait=False)
    # forking beside the cut's thread could copy a lock it holds into a surface worker, which then hangs
    workers = None
    if cut is not None and 'forkserver' in multiprocessing.get_all_start_methods():
        workers = multiprocessing.get_context('forkserver')
    runs = RUNS
    points = work / 'tracks' / POINTS_NAME
    osm_dir = env_folder()
    (work / 'surface' / DRAWN_SEGMENTS).unlink(missing_ok=True)  # never an earlier build's
    try:
        with stage('surface'):
            files.update(build_surface(work / 'tracks' / POINTS_NAME, runs if runs.exists() else None,
                                       work / 'surface', cfg['surface'], dem=None if args.no_dem else dem_heights,
                                       lifts=LIFTS if LIFTS.exists() else None,
                                       decisions=load_decisions(args.decisions), exported=read_exported(EXPORTED_FILE), jobs=args.jobs,
                                       cache=cache, mp_context=workers))
        if cache:
            cache.finished('surface')
    except Exception as e:  # the surface keys are optional: the tracks still go out without them
        print(f'warning: surface stage failed, publishing without surface/segments/segstats: '
              f'{type(e).__name__}: {e}', file=sys.stderr)
    # after the surface stage: official runs are dashed only where no segment is drawn
    drawn = work / 'surface' / DRAWN_SEGMENTS
    if 'segstats' in files and drawn.exists():
        try:  # not in the surface stage: a change of the edge must not compute every area again
            with stage('low edges'):
                print(f"low edges: {add_low_edges(files['segstats'], drawn)} tilted sections")
        except Exception as e:
            print(f'warning: no measured low edges, the app draws them from the centre lines: {type(e).__name__}: {e}',
                  file=sys.stderr)
    try:  # every European run with a terrain-model estimate, and the ski areas (weather, sun): optional
        with stage('europe'):
            with gdal_env():
                files.update(europe_stage(cache, work / 'europe',
                                          drawn if 'segments' in files and drawn.exists() else None,
                                          None if args.no_dem else dem_heights, osm_dir))
    except Exception as e:
        print(f'warning: europe stage failed, publishing without europe/areas: {type(e).__name__}: {e}',
              file=sys.stderr)
    if 'areas' in files and AREA_NAMES.exists():
        try:  # not in the europe stage: a new name must not compute Europe again
            print(f"names: {name_areas(files['areas'], AREA_NAMES)} ski areas have a name that people suggested")
        except Exception as e:
            print(f'warning: the suggested names of ski areas are left out: {type(e).__name__}: {e}', file=sys.stderr)
    if 'areas' in files and TRACKED.exists():
        try:
            mark_tracked(files['areas'], TRACKED)
        except Exception as e:
            print(f'warning: the tracked ski areas are not marked, the search lists only the named resorts: '
                  f'{type(e).__name__}: {e}', file=sys.stderr)
    if 'areas' in files:
        try:  # not in the europe stage: a new town list must not compute Europe again
            with stage('towns'):
                n = add_towns(files['areas'], files['areas'].parent / 'eu_all_runs.geojsonl', load_towns())
                print(f'towns: {n} ski areas can be found by a town near them')
        except Exception as e:
            print(f'warning: no towns near the ski areas, the search finds them by name only: '
                  f'{type(e).__name__}: {e}', file=sys.stderr)
    addresses: dict[str, str] = {}
    kept_addresses = None
    if 'areas' in files:
        try:  # something to call each area without a name, and the address of every area's page
            with stage('addresses'):
                addresses, kept_addresses = address_stage(files['areas'], client, bucket, live)
        except Exception as e:
            print(f'warning: the ski areas have no addresses, publishing without their pages: {type(e).__name__}: {e}',
                  file=sys.stderr)
    try:  # the places to eat and the toilets beside the slopes, from the list in the repository: optional
        with stage('huts'):
            files['huts'] = write_huts(work / 'huts.json', load_huts(), load_info())
    except Exception as e:
        print(f'warning: huts stage failed, publishing without huts: {type(e).__name__}: {e}', file=sys.stderr)
    run_ids = work / 'run-ids.json'
    run_ids.unlink(missing_ok=True)
    if all(k in files for k in ('areas', 'segstats')) and TRACKED.exists() and runs.exists():
        try:  # what the page of each recorded ski area shows: optional
            with stage('resorts'):
                files['resorts'] = build_resorts(files['segstats'], runs, files['descents'], TRACKED, files['areas'],
                                                 work / 'resorts.json', drawn=drawn if drawn.exists() else None, given=addresses, ids=run_ids)
        except Exception as e:
            print(f'warning: resorts stage failed, publishing without resorts: {type(e).__name__}: {e}',
                  file=sys.stderr)
    cards = None  # what the pages of the other areas show: optional
    if addresses:
        try:
            with stage('cards'):
                cards = cards_stage(cache, work, files['areas'], files.get('resorts'))
        except Exception as e:
            print(f'warning: cards stage failed, publishing without pages where nobody recorded: {type(e).__name__}: {e}',
                  file=sys.stderr)
    statuses = None  # which line each lift and slope is that LiftRadar reports on: optional
    if 'areas' in files:
        try:
            with stage('status'):
                statuses = status_stage(cache, work, files['areas'], run_ids)
        except Exception as e:
            print(f'warning: status stage failed, publishing without what is open: {type(e).__name__}: {e}', file=sys.stderr)
    priority = load_priority(PRIORITY_FILE)  # the owner's listed areas go first; the budgets are unchanged
    progress: dict = {}
    if 'areas' in files and client is not None and not args.no_dem:
        try:  # sun for every European area, cached in the bucket and filled in a batch per build: optional
            with stage('eu sun'):
                areas = json.loads(files['areas'].read_text())['areas']
                with gdal_env():
                    files['suneu'] = build_eu_sun(areas, files['areas'].parent / 'eu_all_runs.geojsonl', work / 'sun-eu.bin',
                                                  client, bucket, dem_heights, eth_canopy_heights,
                                                  cfg['eu_sun_minutes'] * 60, priority=priority, progress=progress)
        except Exception as e:
            print(f'warning: europe sun stage failed, publishing without suneu: {type(e).__name__}: {e}',
                  file=sys.stderr)
    links = {}
    if 'areas' in files and client is not None and not args.no_dem and not args.skip_basemap:
        try:  # terrain shading under every European run, tiles cached in the bucket: optional
            with stage('eu hillshade'):
                template = build_eu_hillshade(files['areas'].parent / 'eu_all_runs.geojsonl', client, bucket,
                                              cfg['eu_hillshade_minutes'] * 60, skip=detail, skip_zoom=cfg['detail_zoom'],
                                              priority=priority, progress=progress)
                if template:
                    links['euhillshade'] = template
        except Exception as e:
            print(f'warning: europe hillshade stage failed, publishing without euhillshade: '
                  f'{type(e).__name__}: {e}', file=sys.stderr)
    if 'areas' in files and progress:
        try:  # which areas have sun and terrain shading yet: the owner's page reads it
            files['eustatus'] = write_status(work / 'europe-status.json', progress)
        except Exception as e:
            print(f'warning: europe status failed, publishing without eustatus: {type(e).__name__}: {e}',
                  file=sys.stderr)
    # One model for both route stages, held to the published speeds: otherwise every new track changes
    # nearly every route file, and every saved area downloads them again.
    speed = table = None
    try:
        table = keep_still(speed_table(speed_model(_read_descents(work / 'tracks' / POINTS_NAME, files['descents']))),
                           published_speed(client, bucket, live))
        (work / 'speed.json').write_text(json.dumps(table, separators=(',', ':')))
        files['speed'] = work / 'speed.json'
        speed = table_speed(table)
    except Exception as e:  # each route stage then fits its own model
        table = None
        print(f'warning: speed model not fitted, publishing without speed: {type(e).__name__}: {e}',
              file=sys.stderr)

    eu_dir = files['areas'].parent if 'areas' in files else None
    eu_routes = None  # a route file per European ski area, for planning where there are no tracks: optional
    if eu_dir is not None and (eu_dir / 'eu_route_runs.jsonl').exists() and (eu_dir / 'eu_lifts.jsonl').exists():
        def timed(*args):
            with stage('eu routes'):
                return eu_routes_stage(*args)

        beside = ThreadPoolExecutor(1)  # waits for the worker while the routes and sun stages run here
        eu_routes = beside.submit(timed, cache, work, eu_dir, points, files['descents'], runs, table)
        beside.shutdown(wait=False)

    if not LIFTS.exists():
        print('warning: routes stage skipped: no lifts.geojson', file=sys.stderr)
    elif not runs.exists():
        print('warning: routes stage skipped: no runs.geojson', file=sys.stderr)
    else:
        try:
            with stage('routes'):
                files['routes'] = routes_stage(cache, work, points, files['descents'], runs,
                                               None if args.no_dem else dem_heights, table, speed)
                raw = files['routes'].read_bytes()
                print(f'routes.json: {len(raw)} bytes ({len(gzip.compress(raw))} gzipped)')
        except Exception as e:  # the router is optional: the map still goes out without it
            print(f'warning: routes stage failed, publishing without routes: {type(e).__name__}: {e}',
                  file=sys.stderr)
        else:
            if args.no_dem:
                print('sun stage skipped: --no-dem')
            else:
                try:
                    with stage('sun'):
                        points_of = sun_points(load_resorts(), recorded_areas(files.get('areas')))
                        files['sun'] = build_sun(files['routes'], points_of, work / 'sun.bin', dem_heights,
                                                 eth_canopy_heights, client=client, bucket=bucket)
                        raw = files['sun'].read_bytes()
                        print(f'sun.bin: {len(raw)} bytes ({len(gzip.compress(raw))} gzipped)')
                except Exception as e:  # sun data is optional: the map still goes out without it
                    print(f'warning: sun stage failed, publishing without sun: {type(e).__name__}: {e}',
                          file=sys.stderr)

    eu_files: dict[str, Path] = {}
    if eu_routes is not None:
        try:
            files['routeseu'], eu_files = eu_routes.result()
            print(f'routes-eu.json: {len(eu_files)} area files, {files["routeseu"].stat().st_size} bytes index')
        except Exception as e:
            files.pop('routeseu', None)
            eu_files = {}
            print(f'warning: europe routes stage failed, publishing without routeseu: {type(e).__name__}: {e}',
                  file=sys.stderr)

    files['descents'] = for_phones(files['descents'], work / 'descents.json')  # every stage that needs the profiles is done
    base_files: dict[str, Path | None] = dict.fromkeys((*BASE_NAMES, LOW_NAME))
    key = prev_key or ''

    def take_cut() -> None:
        nonlocal cut, key, base_files
        done, cut = cut, None
        try:
            key, base_files, area = done.result()
        except (BasemapUnavailable, BasemapTooBig) as e:
            if isinstance(e, BasemapTooBig) and not has_prev:  # nothing to show the map on
                sys.exit(f'{e} Nothing was published.')
            print(f'warning: basemap not rebuilt, keeping the previous one ({prev_key or "none"}).\n{e}',
                  file=sys.stderr)
            return
        if area is not None and client is not None:
            with bucket_errors('Not published: could not publish to the bucket'):
                put_area(client, bucket, key, area)

    if cut is not None and (client is None or not has_prev):
        take_cut()

    assets = copy_fonts(work)
    for name, path in {**files, **base_files}.items():
        if path is not None:
            print(f'{name}: {path.stat().st_size / 1e6:.1f} MB')
    if client is None:
        print('dry run: nothing uploaded')
        finish_cache(cache)
        return None

    if SKI_AREAS.exists():
        files['skiareas'] = SKI_AREAS
    check(client, bucket, live, files, read_removed(args.removed), args.accept_changes)

    if cut is not None and cut.done():
        take_cut()
    with stage('publish'):
        keep_eu: set[str] | None = None
        if 'routeseu' in files:
            try:  # the area files first: the index must never name a file the bucket lacks
                keep_eu = index_hashes(json.loads(files['routeseu'].read_text()))
                print(f'uploaded {upload_area_routes(client, bucket, eu_files)} of {len(eu_files)} area route files')
            except Exception as e:
                files.pop('routeseu')
                keep_eu = None
                print(f'warning: europe routes upload failed, publishing without routeseu: {type(e).__name__}: {e}',
                      file=sys.stderr)

        keep_cards: set[str] | None = None
        if cards:
            try:  # the cards first, as with the route files
                keep_cards = card_hashes(json.loads(files['areas'].read_text(encoding='utf-8')))
                print(f'uploaded {upload_cards(client, bucket, cards, keep_cards)} of {len(keep_cards)} area cards')
            except Exception as e:
                keep_cards = None
                without_cards(files['areas'])
                print(f'warning: area cards not uploaded, publishing without them: {type(e).__name__}: {e}', file=sys.stderr)
        keep_statuses: set[str] | None = None
        if statuses:
            try:
                keep_statuses = status_hashes(json.loads(files['areas'].read_text(encoding='utf-8')))
                print(f'uploaded {upload_cards(client, bucket, statuses, keep_statuses, prefix=STATUS_PREFIX)} of {len(keep_statuses)} status files')
            except Exception as e:
                keep_statuses = None
                without_status(files['areas'])
                print(f'warning: status files not uploaded, publishing without them: {type(e).__name__}: {e}', file=sys.stderr)
        if kept_addresses is not None:
            with bucket_errors('Not published: could not keep the addresses of the ski areas'):
                write_manifest(client, bucket, ADDRESSES, kept_addresses)

        try:  # after the route files: the index must not count one that was not uploaded
            files['offline'] = offline_index(work, files, base_files, key, client, bucket,
                                             shade='euhillshade' in links)
        except Exception as e:  # the app can still be used online without the offline list
            print(f'warning: offline stage failed, publishing without offline: {type(e).__name__}: {e}',
                  file=sys.stderr)

        exported = read_exported(EXPORTED_FILE)
        if exported:
            links['exported'] = datetime.fromtimestamp(exported, timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
        check_features(live, {*files, *links}, args.accept_changes)
        version = make_version(git_sha())
        with bucket_errors('Not published: could not publish to the bucket'):
            manifest = publish(client, bucket, version, files, key, base_files, assets_dir=assets,
                               assets_id=ASSETS_COMMIT[:12], links=links, started=live_state(live))
        print(f'published {version}')
    if cut is not None:
        swapped = swap_in_basemap(cut, client, bucket, work, files, manifest, 'euhillshade' in links)
        if swapped:
            key = swapped  # its files stay for the next build, also when an undo kept them off the map
            try:
                current = read_manifest(client, bucket)
                if current and current.get('version') == version:
                    manifest = current
            except Exception as e:
                print(f'::warning::manifest not read back: {type(e).__name__}', flush=True)
    # The new map is live, so a failure from here on must not fail the run (the owner would be told the
    # update failed). What was not removed, the next build removes.
    try:
        # The previous base stays one more build, for pages still open on the previous manifest.
        keep_base = {k for k in (key, prev_key) if k} if 'basemap' in manifest else None
        print(f'removed {prune(client, bucket, cfg["keep_track_builds"], keep_base=keep_base) or "nothing"}')
    except Exception as e:
        print(f'::warning::old builds not removed: {type(e).__name__}', flush=True)  # the text holds the endpoint
    if keep_eu is not None and 'routeseu' in manifest:
        try:
            keep_eu |= kept_route_hashes(client, bucket)  # an undo, or an open page, may still use them
            print(f'removed {len(prune_area_routes(client, bucket, keep_eu))} stale area route files')
        except Exception as e:
            print(f'::warning::area route files not pruned: {type(e).__name__}', flush=True)

    if keep_cards is not None:
        try:
            keep_cards |= kept_card_hashes(client, bucket)
            print(f'removed {prune_cards(client, bucket, keep_cards)} stale area cards')
        except Exception as e:
            print(f'::warning::area cards not pruned: {type(e).__name__}', flush=True)
    if keep_statuses is not None:
        try:
            keep_statuses |= kept_status_hashes(client, bucket)
            print(f'removed {prune_cards(client, bucket, keep_statuses, prefix=STATUS_PREFIX)} stale status files')
        except Exception as e:
            print(f'::warning::status files not pruned: {type(e).__name__}', flush=True)

    finish_cache(cache)
    return manifest


if __name__ == '__main__':
    main()
