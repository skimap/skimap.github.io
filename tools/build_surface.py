"""Segment surfaces from the phone tracks: a steepness wash (raster), contours, segment shapes
and break lines (vector), and the numbers per segment.

    python -m tools.build_surface POINTS_CSV OUT_DIR [RUNS_GEOJSON]
"""
import json
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from tools.pack_pmtiles import pack
from tools.surface.area import load_points, split_areas
from tools.surface.correct import correct_heights
from tools.surface.export import (break_features, contour_features, merge_tiles, segment_features,
                                  segment_stats, wash_tile, wash_tile_ids)
from tools.surface.grid import fit_surface
from tools.surface.officials import load_runs, match_segments
from tools.surface.segments import cut_segments
from tools.surface.shape import streamline
from tools.tilemath import load_config


def tippecanoe_cmd(contours: Path, breaks: Path, segments: Path, out: Path) -> list[str]:
    return ['tippecanoe', '-Z14', '-z16',
            '-L', f'contours:{contours}', '-L', f'breaks:{breaks}', '-L', f'segments:{segments}',
            '--no-tile-size-limit', '--simplification=2', '-o', str(out), '--force', '--quiet']


def _write_lines(path: Path, features: list[dict]):
    with open(path, 'w') as f:
        for ft in features:
            f.write(json.dumps(ft, separators=(',', ':')) + '\n')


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


def build_surface(points_csv: Path, runs: Path | None, out_dir: Path, cfg: dict, dem=None) -> dict[str, Path]:
    out_dir.mkdir(parents=True, exist_ok=True)
    out = {'surface': out_dir / 'surface.pmtiles', 'segments': out_dir / 'segments.pmtiles',
           'segstats': out_dir / 'segments.json'}
    z0, z1 = cfg['wash_zooms']
    t_all = time.time()
    areas = split_areas(load_points(Path(points_csv)), cfg)
    print(f'surface: {len(areas)} areas')
    stats: dict[str, dict] = {}
    contours, breaks, shapes = [], [], []
    n_tiles = 0
    with tempfile.TemporaryDirectory() as tmp_name:
        tmp = Path(tmp_name)
        tiles = tmp / 'wash'
        t_wash = 0.0
        for n, a in enumerate(areas, 1):
            t0 = time.time()
            c = correct_heights(a, cfg)
            s = fit_surface(a, c, cfg)
            s.gx = s.gy = None  # nothing downstream reads the raw gradient; frees 2 of 7 big grids
            sh = streamline(s, cfg, dem, a)
            segs, labels = cut_segments(a, c, s, sh, cfg)
            matches = {}
            if runs is not None and segs:
                matches = match_segments(segs, labels, s, load_runs(runs, a), cfg)
            stats.update(segment_stats(a, segs, matches))
            shapes += segment_features(a, segs, labels, sh)
            breaks += break_features(a, segs, labels, sh)
            contours += contour_features(a, sh, cfg)
            t1 = time.time()
            n_tiles += _add_wash(tiles, a, sh, z0, z1)
            t_wash += time.time() - t1
            print(f'surface: area {n}/{len(areas)} {a.key} grid={s.shape} segments={len(segs)} '
                  f'{time.time() - t0:.1f}s (wash {time.time() - t1:.1f}s)', flush=True)
            del c, s, sh, segs, labels
        print(f'surface: {n_tiles} wash tiles', flush=True)
        if n_tiles == 0:
            sys.exit('surface: nothing to publish, no area has a surface')
        pack(tiles, out['surface'])
        paths = {k: tmp / f'{k}.geojsonl' for k in ('contours', 'breaks', 'segments')}
        _write_lines(paths['contours'], contours)
        _write_lines(paths['breaks'], breaks)
        _write_lines(paths['segments'], shapes)
        subprocess.run(tippecanoe_cmd(paths['contours'], paths['breaks'], paths['segments'],
                                      out['segments']), check=True)
    out['segstats'].write_text(json.dumps(stats, separators=(',', ':')))
    print(f'surface: {len(stats)} segments, total {time.time() - t_all:.1f}s')
    return out


if __name__ == '__main__':
    if len(sys.argv) not in (3, 4):
        sys.exit(__doc__)
    build_surface(Path(sys.argv[1]), Path(sys.argv[3]) if len(sys.argv) == 4 else None,
                  Path(sys.argv[2]), load_config()['surface'])
