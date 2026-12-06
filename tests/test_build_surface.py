import json
import shutil
import subprocess
from pathlib import Path

import pytest
from pmtiles.reader import MmapSource, Reader
from pmtiles.tile import TileType

from tools.build_surface import build_surface
from tools.build_vectors import DEFAULT_RENDERER, POINTS_NAME
from tools.tilemath import load_config

REPO = Path(__file__).resolve().parent.parent
KAPRUN = ['2019_04_06_07_44_44', '2019_04_07_08_24_42', '2019_04_08_09_12_35', '2020_02_06_09_38_27',
          '2021_11_13_09_21_17', '2021_11_14_09_32_52', '2023-04-29', '2023-04-30a', '2023-04-30c',
          '2023_11_05_12_12_51']


@pytest.mark.skipif(not shutil.which('tippecanoe') or not DEFAULT_RENDERER.exists(),
                    reason='needs tippecanoe and the renderer')
def test_build_surface_on_real_tracks(tmp_path):
    gpx = tmp_path / 'gpx'
    gpx.mkdir()
    for n in KAPRUN:
        shutil.copy(REPO / 'tracks' / 'raw' / 'all' / f'{n}.gpx', gpx)
    subprocess.run([str(DEFAULT_RENDERER), '--input', str(gpx), '--output', str(tmp_path / 'tiles'),
                    '--layers', 'none', '--export-geojson', str(tmp_path / 'p.geojson')], check=True)
    points = Path(f'{tmp_path / "p.geojson"}.points.csv')
    assert points.name != POINTS_NAME and points.exists()
    out = build_surface(points, None, tmp_path / 'out', load_config()['surface'])
    assert set(out) == {'surface', 'segments', 'segstats'}
    stats = json.loads(out['segstats'].read_text())
    assert stats and all({'avg', 'max', 'passes', 'ends'} <= set(v) for v in stats.values())
    assert Reader(MmapSource(open(out['surface'], 'rb'))).header()['tile_type'] == TileType.PNG
    assert Reader(MmapSource(open(out['segments'], 'rb'))).header()['tile_type'] == TileType.MVT
