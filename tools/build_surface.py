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
from dataclasses import replace
from pathlib import Path

from shapely.geometry import shape

from day.resorts import load_resorts
from tools.build_hillshade import dem_heights
from tools.pack_pmtiles import pack
from tools.surface.area import load_points, split_areas
from tools.surface.correct import correct_heights
from tools.surface.decisions import (Decision, apply_to_features, apply_to_stats, match_decisions, merge_status,
                                    studio_segments)
from tools.surface.divide import divide, fill_strips, read_lifts
from tools.surface.export import (arrow_features, break_features, contour_features, merge_tiles,
                                  segment_features, segment_stats, wash_tile, wash_tile_ids)
from tools.surface.grid import fit_surface
from tools.surface.profiles import merge_profiles, run_profiles
from tools.surface.officials import load_runs, match_segments, read_runs
from tools.surface.segments import cut_segments
from tools.surface.shape import streamline
from tools.tilemath import load_config


DRAWN_SEGMENTS = 'drawn_segments.geojsonl'


def tippecanoe_cmd(contours: Path, breaks: Path, segments: Path, arrows: Path, out: Path) -> list[str]:
    return ['tippecanoe', '-Z14', '-z16',
            '-L', f'contours:{contours}', '-L', f'breaks:{breaks}', '-L', f'segments:{segments}',
            '-L', f'arrows:{arrows}',
            '-r1',  # every arrow at every zoom: tippecanoe would thin points below the last one
            '--no-tile-size-limit', '--simplification=2', '-o', str(out), '--force', '--quiet']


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


def _area_work(a, folder: Path) -> dict:
    """Everything for one area up to and including its wash tiles (rendered into `folder`); returns plain
    data for the parent to merge in area order."""
    c = _CTX
    cfg, all_runs, decisions = c['cfg'], c['all_runs'], c['decisions']
    t0 = time.time()
    cc = correct_heights(a, cfg, c['rescue_dem'])
    s = fit_surface(a, cc, cfg)
    sh = streamline(s, cfg, c['dem'], a)
    rl = load_runs(all_runs, a) if all_runs is not None else []
    d = divide(a, cc, s, sh, rl, c['lifts'], cfg)  # needs s.passes and the points, so before the drop
    sh = replace(sh, mask=d.mask)  # trimmed and cut cells are not painted or segmented
    # the segment stage reads only these grids; the rest is dead weight on the big areas
    s.gx = s.gy = s.covered = s.fitted = None
    unsure = []  # forks that may be junctions, for the studio
    segs, labels = cut_segments(a, cc, s, sh, cfg, rl or None, unsure)
    s.passes = None  # the cuts weigh their bins by it
    matches = {}
    if all_runs is not None and segs:
        matches = match_segments(segs, labels, s, rl, cfg)
    area_stats = segment_stats(a, segs, matches)
    prof = run_profiles(a, sh, all_runs) if all_runs is not None else None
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
    _add_wash(folder, a, sh, *c['wash_zooms'])
    res['t_area'], res['t_wash'] = time.time() - t0, time.time() - t1
    return res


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
                  exported: int | None = None, jobs: int | None = None, mp_context=None) -> dict[str, Path]:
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
    print(f'surface: {len(areas)} areas' + (f' ({jobs} workers)' if jobs > 1 and len(areas) > 1 else ''))
    stats: dict[str, dict] = {}
    profiles: dict[str, list[float | None]] = {}
    studio: dict[str, dict] = {}
    status: dict[str, dict] = {}
    unsure: list[dict] = []
    n_tiles = 0
    all_runs = read_runs(runs) if runs is not None and areas else None
    surface_lifts = read_lifts(lifts) if lifts is not None and areas and (cfg.get('divide') or cfg.get('lift_splits')) else []
    _init_worker({'cfg': cfg, 'dem': dem, 'rescue_dem': rescue_dem, 'all_runs': all_runs, 'lifts': surface_lifts,
                  'decisions': decisions, 'resorts': load_resorts(), 'wash_zooms': (z0, z1)})
    with tempfile.TemporaryDirectory() as tmp_name:
        tmp = Path(tmp_name)
        tiles = tmp / 'wash'
        sink = FeatureSink(tmp)
        folders = [tmp / f'wash-{n}' for n in range(1, len(areas) + 1)]
        results = _results(areas, folders, jobs, mp_context)
        try:
            for n, (a, r) in enumerate(zip(areas, results), 1):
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
                n_tiles += _merge_wash(tiles, folders[n - 1])
                print(f'surface: area {n}/{len(areas)} {r["key"]} grid={r["shape"]} segments={r["n_segs"]} '
                      f'{r["t_area"]:.1f}s (wash {r["t_wash"] + time.time() - t1:.1f}s)', flush=True)
                del r
        finally:
            results.close()  # shuts the pool down before the temp folder goes, also when this loop failed
        sink.close()
        print(f'surface: {n_tiles} wash tiles', flush=True)
        if n_tiles == 0:
            print('surface: nothing to publish, skipping the surface files')
            return {}
        pack(tiles, out['surface'])
        subprocess.run(tippecanoe_cmd(sink.paths['contours'], sink.paths['breaks'], sink.paths['segments'],
                                      sink.paths['arrows'], out['segments']), check=True)
        shutil.copyfile(sink.paths['segments'], drawn_segments)
    out['segstats'].write_text(json.dumps(stats, separators=(',', ':')))
    out['studio'] = out_dir / 'studio.json'
    for d in decisions or []:  # a decision no area matched is lost, not missing
        status.setdefault(d.id, {'seg': None, 'score': 0.0, 'status': 'lost'})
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
