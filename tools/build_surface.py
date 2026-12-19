"""Segment surfaces from the phone tracks: a steepness wash (raster), contours, segment shapes
and break lines (vector), and the numbers per segment.

    python -m tools.build_surface POINTS_CSV OUT_DIR [RUNS_GEOJSON]
"""
import json
import subprocess
import sys
import tempfile
import time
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
from tools.surface.export import (break_features, contour_features, merge_tiles, segment_features,
                                  segment_stats, wash_tile, wash_tile_ids)
from tools.surface.grid import fit_surface
from tools.surface.profiles import merge_profiles, run_profiles
from tools.surface.officials import load_runs, match_segments, read_runs
from tools.surface.segments import cut_segments
from tools.surface.shape import streamline
from tools.tilemath import load_config


def tippecanoe_cmd(contours: Path, breaks: Path, segments: Path, out: Path) -> list[str]:
    return ['tippecanoe', '-Z14', '-z16',
            '-L', f'contours:{contours}', '-L', f'breaks:{breaks}', '-L', f'segments:{segments}',
            '--no-tile-size-limit', '--simplification=2', '-o', str(out), '--force', '--quiet']


class FeatureSink:
    """One line-delimited GeoJSON file per layer, appended to area by area so no feature list
    outlives its area."""

    def __init__(self, folder: Path, layers=('contours', 'breaks', 'segments')):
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


def _add_wash(tiles: Path, a, sh, z0: int, z1: int) -> int:
    """Render this area's wash tiles into the folder; a tile another area already wrote is merged.
    Done per area so only one grid is in memory at a time."""
    n = 0
    for z in range(z0, z1 + 1):
        for x, y in sorted(wash_tile_ids(a, sh, z)):
            png = wash_tile(z, x, y, [(a, sh)])
            if png is None:
                continue
            f = tiles / str(z) / str(x) / f'{y}.png'
            if f.exists():
                png = merge_tiles(f.read_bytes(), png)
            else:
                f.parent.mkdir(parents=True, exist_ok=True)
                n += 1
            f.write_bytes(png)
    return n


def build_surface(points_csv: Path, runs: Path | None, out_dir: Path, cfg: dict, dem=None,
                  lifts: Path | None = None, decisions: list[Decision] | None = None,
                  exported: int | None = None) -> dict[str, Path]:
    out_dir.mkdir(parents=True, exist_ok=True)
    out = {'surface': out_dir / 'surface.pmtiles', 'segments': out_dir / 'segments.pmtiles',
           'segstats': out_dir / 'segments.json'}
    z0, z1 = cfg['wash_zooms']
    t_all = time.time()
    areas = split_areas(load_points(Path(points_csv)), cfg)
    rescue_dem = dem if dem is not None else (dem_heights if cfg.get('dem_rescue') else None)
    print(f'surface: {len(areas)} areas')
    stats: dict[str, dict] = {}
    profiles: dict[str, list[float | None]] = {}
    studio: dict[str, dict] = {}
    status: dict[str, dict] = {}
    resorts = load_resorts()
    n_tiles = 0
    all_runs = read_runs(runs) if runs is not None and areas else None
    surface_lifts = read_lifts(lifts) if lifts is not None and areas and cfg.get('divide') else []
    with tempfile.TemporaryDirectory() as tmp_name:
        tmp = Path(tmp_name)
        tiles = tmp / 'wash'
        sink = FeatureSink(tmp)
        for n, a in enumerate(areas, 1):
            t0 = time.time()
            c = correct_heights(a, cfg, rescue_dem)
            s = fit_surface(a, c, cfg)
            sh = streamline(s, cfg, dem, a)
            rl = load_runs(all_runs, a) if all_runs is not None else []
            d = divide(a, c, s, sh, rl, surface_lifts, cfg)  # needs s.passes and the points, so before the drop
            sh = replace(sh, mask=d.mask)  # trimmed and cut cells are not painted or segmented
            # the segment stage reads only these grids; the rest is dead weight on the big areas
            s.gx = s.gy = s.passes = s.covered = s.fitted = None
            segs, labels = cut_segments(a, c, s, sh, cfg)
            matches = {}
            if all_runs is not None and segs:
                matches = match_segments(segs, labels, s, rl, cfg)
            area_stats = segment_stats(a, segs, matches)
            if all_runs is not None:
                merge_profiles(profiles, run_profiles(a, sh, all_runs))
            drawn = fill_strips(labels, d.strip)  # strip cells take the nearest label: drawing only
            feats = segment_features(a, segs, drawn, sh)
            outcome = match_decisions(decisions, {f['properties']['id']: shape(f['geometry']) for f in feats}, cfg) \
                if decisions else None
            hidden_stats = apply_to_stats(area_stats, outcome) if outcome else {}
            studio.update(studio_segments(feats, area_stats, hidden_stats, resorts, cfg))  # before hidden ones are dropped
            if outcome:
                merge_status(status, outcome.status)
                feats = apply_to_features(feats, outcome)
            stats.update(area_stats)
            sink.write('segments', feats)
            sink.write('breaks', break_features(a, segs, drawn, sh, hidden=outcome.hidden if outcome else frozenset()))
            sink.write('contours', contour_features(a, sh, cfg))
            t1 = time.time()
            n_tiles += _add_wash(tiles, a, sh, z0, z1)
            print(f'surface: area {n}/{len(areas)} {a.key} grid={s.shape} segments={len(segs)} '
                  f'{time.time() - t0:.1f}s (wash {time.time() - t1:.1f}s)', flush=True)
            del c, s, sh, segs, labels, drawn, d, feats
        sink.close()
        print(f'surface: {n_tiles} wash tiles', flush=True)
        if n_tiles == 0:
            print('surface: nothing to publish, skipping the surface files')
            return {}
        pack(tiles, out['surface'])
        subprocess.run(tippecanoe_cmd(sink.paths['contours'], sink.paths['breaks'], sink.paths['segments'],
                                      out['segments']), check=True)
    out['segstats'].write_text(json.dumps(stats, separators=(',', ':')))
    out['studio'] = out_dir / 'studio.json'
    for d in decisions or []:  # a decision no area matched is lost, not missing
        status.setdefault(d.id, {'seg': None, 'score': 0.0, 'status': 'lost'})
    out['studio'].write_text(json.dumps({'segments': studio, 'decisions': status, 'exported': exported},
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
