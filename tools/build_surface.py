"""Segment surfaces from the phone tracks: a steepness wash (raster), contours, segment shapes
and break lines (vector), and the numbers per segment.

    python -m tools.build_surface POINTS_CSV OUT_DIR [RUNS_GEOJSON]

Also leaves OUT_DIR/drawn_segments.geojsonl, the drawn segments (hidden ones left out): the europe stage
dashes official runs only where these are not. It is for the build and is never published.
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ProcessPoolExecutor
from concurrent.futures.process import BrokenProcessPool
from dataclasses import dataclass, replace
from pathlib import Path

import numpy as np
import shapely
from shapely.geometry import shape

from day.resorts import guess_resort, load_resorts
from tools.build_hillshade import dem_heights
from tools.build_vectors import CREDIT
from tools.pack_pmtiles import pack
from tools.rungroups import group_runs
from tools.stage_cache import StageCache, cached_stage, code_key, digest, watch
from tools.surface.area import Area, load_points, split_areas, to_lonlat
from tools.surface.correct import correct_heights
from tools.surface.decisions import (Decision, apply_to_features, apply_to_stats, match_decisions, merge_status,
                                    studio_segments)
from tools.surface.divide import divide, fill_strips, read_lifts
from tools.surface.export import (arrow_features, break_features, contour_features, flat_share,
                                  merge_tiles, segment_features, segment_stats, wash_tile, wash_tile_ids)
from tools.surface.grid import fit_surface
from tools.surface.profiles import blank_profiles, merge_profiles, run_profiles
from tools.surface.officials import OfficialRun, load_runs, match_segments, read_runs
from tools.surface.segments import cut_segments
from tools.surface.shape import streamline
from tools.tilemath import load_config


DRAWN_SEGMENTS = 'drawn_segments.geojsonl'
NEAR_M = 500       # official pieces and lifts whose box touches the area's box grown by this are the area's
DECISION_M = 200   # and decisions within this: no segment reaches further from the points


def tippecanoe_cmd(contours: Path, breaks: Path, segments: Path, arrows: Path, out: Path) -> list[str]:
    return ['tippecanoe', '-Z14', '-z16',
            '-L', f'contours:{contours}', '-L', f'breaks:{breaks}', '-L', f'segments:{segments}',
            '-L', f'arrows:{arrows}',
            '-r1',  # every arrow at every zoom: tippecanoe would thin points below the last one
            f'--attribution={CREDIT}', '--no-tile-size-limit', '--simplification=2', '-o', str(out), '--force', '--quiet']


class FeatureSink:
    """One line-delimited GeoJSON file per layer, appended to area by area so no feature list
    outlives its area."""

    def __init__(self, folder: Path, layers=('contours', 'breaks', 'segments', 'arrows')):
        self.paths = {k: folder / f'{k}.geojsonl' for k in layers}
        self.files = {k: open(p, 'w') for k, p in self.paths.items()}

    def write(self, layer: str, features: list[dict]):
        f = self.files[layer]
        for ft in features:
            f.write(json.dumps(ft, separators=(',', ':')) + '\n')
        f.flush()

    def close(self):
        for f in self.files.values():
            f.close()


def _add_wash(folder: Path, a, sh, z0: int, z1: int) -> int:
    """Render this area's wash tiles into its own folder (z/x/y.png); returns how many."""
    n = 0
    for z in range(z0, z1 + 1):
        for x, y in sorted(wash_tile_ids(a, sh, z)):
            png = wash_tile(z, x, y, [(a, sh)])
            if png is None:
                continue
            f = folder / str(z) / str(x) / f'{y}.png'
            f.parent.mkdir(parents=True, exist_ok=True)
            f.write_bytes(png)
            n += 1
    return n


def _merge_wash(tiles: Path, folder: Path) -> int:
    """Move one area's wash tiles into the shared folder; a tile an earlier area already wrote is merged
    (areas are merged in order). Returns how many tiles are new. The area's folder is removed."""
    n = 0
    found = sorted((int(f.parent.parent.name), int(f.parent.name), int(f.stem), f) for f in folder.glob('*/*/*.png'))
    for z, x, y, src in found:
        dst = tiles / str(z) / str(x) / f'{y}.png'
        if dst.exists():
            dst.write_bytes(merge_tiles(dst.read_bytes(), src.read_bytes()))
        else:
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.move(str(src), str(dst))
            n += 1
    shutil.rmtree(folder, ignore_errors=True)
    return n


_CTX: dict = {}  # shared inputs of the area work, set once per worker process (or once in the serial path)


def _init_worker(ctx: dict):
    _CTX.clear()
    _CTX.update(ctx)


@dataclass
class AreaJob:
    """One area and what it takes from the shared inputs: nothing of what lies elsewhere reaches its
    result, so that the cache can keep it."""
    a: Area                          # passes numbered 0.. in the order of their descent ids
    ids: list[int]                   # the descent id of each
    runs: list[dict] | None          # official pieces near it (None: no runs file)
    officials: list[OfficialRun]     # load_runs; of its group numbers only the order matters, see _by_order
    lifts: list[dict]
    decisions: list[Decision]


def _box(a: Area, grow: float) -> tuple:
    """(west, south, east, north) of the area's points, grown by `grow` metres."""
    (w, s), (e, n) = (to_lonlat(a, *xy) for xy in (a.xy.min(axis=0) - grow, a.xy.max(axis=0) + grow))
    return w, s, e, n


def _touches(bounds, box) -> bool:
    return bounds[0] <= box[2] and bounds[2] >= box[0] and bounds[1] <= box[3] and bounds[3] >= box[1]


def _bounds(lonlat) -> tuple:
    c = np.asarray(lonlat, float)
    return (*c.min(axis=0), *c.max(axis=0))


def area_job(a: Area, ctx: dict) -> AreaJob:
    ids, local = np.unique(a.pass_id, return_inverse=True)
    a = replace(a, pass_id=local.astype(np.int64))
    near, decided = _box(a, NEAR_M), _box(a, DECISION_M)
    runs, officials = None, []
    if ctx['all_runs'] is not None:
        runs = [f for f in ctx['all_runs'] if f['geometry']['type'] == 'LineString' and f['geometry']['coordinates']
                and _touches(_bounds([p[:2] for p in f['geometry']['coordinates']]), near)]
        officials = load_runs(ctx['all_runs'], a, ctx.get('grouped'))
    return AreaJob(a, ids.tolist(), runs, officials,
                   [lift for lift in ctx['lifts'] if _touches(_bounds(lift['lonlat']), near)],
                   [d for d in ctx['decisions'] or [] if _touches(d.shape.bounds, decided)])


def _by_order(runs: list[OfficialRun]) -> list:
    """The officials for the key. A group's number counts the groups before it in the whole file, so it moves
    with runs far away; only the order of the numbers reaches the result: by value (the bigger run of a tie),
    and as text (official_lookup's tied votes)."""
    groups = sorted({r.group for r in runs if r.group is not None})
    rank = {g: i for i, g in enumerate(groups)}
    pieces = ((r.xy, [r.id, r.name, r.grade, rank.get(r.group), r.size[:2], r.label]) for r in runs)
    return [[rank[g] for g in sorted(groups, key=str)], len(runs), *(p for xy, rest in pieces for p in (rest, xy))]


def area_key(job: AreaJob, ctx: dict) -> str:
    """The fingerprint of everything the area's result is made from."""
    a = job.a
    return digest(
        code_key('tools.build_surface'), ctx['cfg'], ctx['resorts'],
        [ctx['dem'] is not None, ctx['rescue_dem'] is not None],
        [a.key, a.lon0, a.lat0], a.xy, a.z, a.t, a.pass_id, job.runs,
        *_by_order(job.officials),
        len(job.lifts), *(p for lift in job.lifts for p in (lift['type'], lift['lonlat'])),
        len(job.decisions), *(p for d in job.decisions
                              for p in ([d.id, d.accept, d.hide, d.run, d.signed, d.grade], shapely.to_wkb(d.shape))))


def _area_work(job: AreaJob, folder: Path) -> dict:
    """Everything for one area up to and including its wash tiles (rendered into `folder`); returns plain
    data for the parent to merge in area order. Descents are numbered as in the job."""
    c, a = _CTX, job.a
    cfg, rl, decisions = c['cfg'], job.officials, job.decisions
    gaps = []

    t0 = time.time()
    cc = correct_heights(a, cfg, watch(c['rescue_dem'], gaps))
    s = fit_surface(a, cc, cfg)
    sh = streamline(s, cfg, watch(c['dem'], gaps), a)
    d = divide(a, cc, s, sh, rl, job.lifts, cfg)  # needs s.passes and the points, so before the drop
    sh = replace(sh, mask=d.mask)  # trimmed and cut cells are not painted or segmented
    # the segment stage reads only these grids; the rest is dead weight on the big areas
    s.gx = s.gy = s.covered = s.fitted = None
    unsure = []  # forks that may be junctions, for the studio
    segs, labels = cut_segments(a, cc, s, sh, cfg, rl or None, unsure)
    s.passes = None  # the cuts weigh their bins by it
    matches = {}
    if job.runs is not None and segs:
        matches = match_segments(segs, labels, s, rl, cfg)
    area_stats = segment_stats(a, segs, matches)
    prof = None
    if job.runs is not None:
        prof = {pid: v for pid, v in run_profiles(a, sh, job.runs).items() if any(x is not None for x in v)}
    drawn = fill_strips(labels, d.strip)  # strip cells take the nearest label: drawing only
    feats = segment_features(a, segs, drawn, sh)
    outcome = match_decisions(decisions, {f['properties']['id']: shape(f['geometry']) for f in feats}, cfg) \
        if decisions else None
    hidden_stats = apply_to_stats(area_stats, outcome) if outcome else {}
    studio = studio_segments(feats, area_stats, hidden_stats, c['resorts'], cfg)  # before hidden ones are dropped
    if outcome:
        feats = apply_to_features(feats, outcome)
    shown = {f['properties']['id'] for f in feats}
    unsure = [u for u in unsure if all(i in studio for i in u['segs'])]
    arrows = [f for f in arrow_features(a, segs, drawn, sh) if f['properties']['id'] in shown]
    res = {'stats': area_stats, 'profiles': prof, 'studio': studio, 'unsure': unsure, 'status': outcome.status if outcome else None,
           'segments': feats,
           'arrows': arrows,
           'breaks': break_features(a, segs, drawn, sh, hidden=outcome.hidden if outcome else frozenset()),
           'contours': contour_features(a, sh, cfg), 'shape': s.shape, 'n_segs': len(segs), 'key': a.key}
    t1 = time.time()
    hidden = outcome.hidden if outcome else frozenset()
    _add_wash(folder, a, replace(sh, flat=flat_share(segs, drawn, sh.cell, hidden)), *c['wash_zooms'])
    res['t_area'], res['t_wash'] = time.time() - t0, time.time() - t1
    res['dem_gap'] = bool(gaps)
    return res


def _hit(cache: StageCache, key: str) -> Path | None:
    """The area's entry, if its result can be read."""
    entry = cache.get('surface', key)
    if entry is not None:
        try:
            json.loads((entry / 'result.json').read_text())
        except (OSError, ValueError):
            return None
    return entry


def _keep(cache: StageCache, key: str, res: dict, wash: Path, label: str) -> None:
    """Put an area's result in the cache, and with compare hold it against what was there."""
    def fill(folder: Path):
        stored = {k: v for k, v in res.items() if k not in ('t_area', 't_wash', 'dem_gap')}
        (folder / 'result.json').write_text(json.dumps(stored, separators=(',', ':')))
        if wash.is_dir():
            shutil.copytree(wash, folder / 'wash')

    cache.keep('surface', key, fill, label)


def _number_descents(res: dict, ids: list[int]) -> None:
    """Give an area's segments this build's descent ids in place of the job's own numbers."""
    for st in [*res['stats'].values(), *(e['stats'] for e in res['studio'].values() if 'stats' in e)]:
        if 'd' in st:
            st['d'] = [ids[i] for i in st['d']]


def default_jobs() -> int:
    return min(3, os.cpu_count() or 1)  # 4 peaked at 12.5 GB (summed RSS) on the real 35 areas


def _results(areas, folders, jobs: int, mp_context=None, work=_area_work):
    """Yield each area's result in area order. At most 2*jobs areas are submitted ahead of the one being
    consumed, so finished results do not pile up; a worker's exception is raised here."""
    if jobs <= 1 or len(areas) <= 1:
        for a, f in zip(areas, folders):
            yield work(a, f)
        return
    with ProcessPoolExecutor(max_workers=min(jobs, len(areas)), initializer=_init_worker,
                             initargs=(dict(_CTX),), mp_context=mp_context) as pool:
        try:
            futures: dict[int, object] = {}
            nxt = 0
            for i in range(len(areas)):
                while nxt < len(areas) and nxt < i + 2 * jobs:
                    futures[nxt] = pool.submit(work, areas[nxt], folders[nxt])
                    nxt += 1
                try:
                    yield futures.pop(i).result()
                except BrokenProcessPool as e:
                    raise BrokenProcessPool(f'{e} (a worker died, out of memory? try --jobs 1 or 2)') from e
        finally:
            pool.shutdown(wait=True, cancel_futures=True)


def build_surface(points_csv: Path, runs: Path | None, out_dir: Path, cfg: dict, dem=None,
                  lifts: Path | None = None, decisions: list[Decision] | None = None,
                  exported: int | None = None, jobs: int | None = None, mp_context=None,
                  cache: StageCache | None = None) -> dict[str, Path]:
    jobs = default_jobs() if jobs is None else jobs
    out_dir.mkdir(parents=True, exist_ok=True)
    out = {'surface': out_dir / 'surface.pmtiles', 'segments': out_dir / 'segments.pmtiles',
           'segstats': out_dir / 'segments.json'}
    drawn_segments = out_dir / DRAWN_SEGMENTS
    drawn_segments.unlink(missing_ok=True)
    z0, z1 = cfg['wash_zooms']
    t_all = time.time()
    areas = split_areas(load_points(Path(points_csv)), cfg)
    rescue_dem = dem if dem is not None else (dem_heights if cfg.get('dem_rescue') else None)
    stats: dict[str, dict] = {}
    studio: dict[str, dict] = {}
    unsure: list[dict] = []
    # a decision no area matched is lost, not missing
    status = {d.id: {'seg': None, 'score': 0.0, 'status': 'lost'} for d in decisions or []}
    n_tiles = 0
    all_runs = read_runs(runs) if runs is not None and areas else None
    profiles = blank_profiles(all_runs) if all_runs is not None else {}
    surface_lifts = read_lifts(lifts) if lifts is not None and areas and (cfg.get('divide') or cfg.get('lift_splits')) else []
    shared = {'cfg': cfg, 'dem': dem, 'rescue_dem': rescue_dem, 'resorts': load_resorts(), 'wash_zooms': (z0, z1)}
    ctx = shared | {'all_runs': all_runs, 'lifts': surface_lifts, 'decisions': decisions,
                    'grouped': None if all_runs is None else group_runs(all_runs)}
    _init_worker(shared)
    todo = [area_job(a, ctx) for a in areas]
    keys = [area_key(job, ctx) for job in todo] if cache else []
    hits = {i: entry for i, key in enumerate(keys) if (entry := _hit(cache, key))}
    misses = [i for i in range(len(todo)) if i not in hits]
    gapped = False  # an area built over a hole in the terrain model: nothing made of it is kept
    print(f'surface: {len(areas)} areas' + (f', {len(hits)} from the cache' if cache else '')
          + (f' ({jobs} workers)' if jobs > 1 and len(misses) > 1 else '')
          + '; an area is one connected piece of skied ground, not a ski area')
    with tempfile.TemporaryDirectory() as tmp_name:
        tmp = Path(tmp_name)
        tiles = tmp / 'wash'
        sink = FeatureSink(tmp)
        folders = [tmp / f'wash-{n}' for n in range(1, len(areas) + 1)]
        results = _results([todo[i] for i in misses], [folders[i] for i in misses], jobs, mp_context)
        try:
            for i, job in enumerate(todo):
                if i in hits:
                    r = json.loads((hits[i] / 'result.json').read_text())
                    if (hits[i] / 'wash').is_dir():
                        shutil.copytree(hits[i] / 'wash', folders[i])  # merging moves the tiles away
                else:
                    r = next(results)
                    gapped |= bool(r.get('dem_gap'))
                    if cache and not r.get('dem_gap'):
                        a = job.a
                        label = guess_resort([(a.lat0, a.lon0)], shared['resorts']) or a.key
                        _keep(cache, keys[i], r, folders[i], label)
                _number_descents(r, job.ids)
                if r['profiles'] is not None:
                    merge_profiles(profiles, r['profiles'])
                studio.update(r['studio'])
                unsure += r['unsure']
                if r['status']:
                    merge_status(status, r['status'])
                stats.update(r['stats'])
                sink.write('segments', r['segments'])
                sink.write('arrows', r['arrows'])
                sink.write('breaks', r['breaks'])
                sink.write('contours', r['contours'])
                t1 = time.time()
                n_tiles += _merge_wash(tiles, folders[i])
                took = 'from the cache' if i in hits else \
                    f'{r["t_area"]:.1f}s (wash {r["t_wash"] + time.time() - t1:.1f}s)'
                print(f'surface: area {i + 1}/{len(areas)} {r["key"]} grid={tuple(r["shape"])} '
                      f'segments={r["n_segs"]} {took}', flush=True)
                del r
        finally:
            results.close()  # shuts the pool down before the temp folder goes, also when this loop failed
        sink.close()
        print(f'surface: {n_tiles} wash tiles', flush=True)
        if n_tiles == 0:
            print('surface: nothing to publish, skipping the surface files')
            return {}

        def archives():
            pack(tiles, out['surface'])
            # relative names: the command line goes into the archive, and no folder must change its bytes
            layers = (Path(sink.paths[k].name) for k in ('contours', 'breaks', 'segments', 'arrows'))
            subprocess.run(tippecanoe_cmd(*layers, Path(out['segments'].name)), cwd=tmp, check=True)
            shutil.move(tmp / out['segments'].name, out['segments'])

        # the areas in their order say everything that goes into the archives
        cached_stage(cache, 'surface-pack', digest(*keys) if cache and not gapped else None, out_dir,
                     [out['surface'].name, out['segments'].name], archives, 'all areas')
        shutil.copyfile(sink.paths['segments'], drawn_segments)
    out['segstats'].write_text(json.dumps(stats, separators=(',', ':')))
    out['studio'] = out_dir / 'studio.json'
    out['studio'].write_text(json.dumps({'segments': studio, 'decisions': status, 'exported': exported,
                                         'unsure': unsure},
                                        separators=(',', ':')))
    if all_runs is not None:  # build-only: read by the route builder, never published
        (out_dir / 'run_profiles.json').write_text(json.dumps(profiles, separators=(',', ':')))
    print(f'surface: {len(stats)} segments, total {time.time() - t_all:.1f}s')
    return out


if __name__ == '__main__':
    if len(sys.argv) not in (3, 4):
        sys.exit(__doc__)
    build_surface(Path(sys.argv[1]), Path(sys.argv[3]) if len(sys.argv) == 4 else None,
                  Path(sys.argv[2]), load_config()['surface'])
