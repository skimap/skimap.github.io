import json
import shutil
import subprocess
from pathlib import Path

import pytest
from pmtiles.reader import MmapSource, Reader
from pmtiles.tile import TileType

from tools import build_surface as bs
from tools.build_surface import build_surface
from tools.build_vectors import DEFAULT_RENDERER
from tools.tilemath import load_config

REPO = Path(__file__).resolve().parent.parent
KAPRUN = ['2019_04_06_07_44_44', '2019_04_07_08_24_42', '2019_04_08_09_12_35', '2020_02_06_09_38_27',
          '2021_11_13_09_21_17', '2021_11_14_09_32_52', '2023-04-29', '2023-04-30a', '2023-04-30c',
          '2023_11_05_12_12_51']


@pytest.mark.skipif(not shutil.which('tippecanoe') or not DEFAULT_RENDERER.exists(),
                    reason='needs tippecanoe and the renderer')
def test_build_surface_on_real_tracks(tmp_path, monkeypatch):
    gpx = tmp_path / 'gpx'
    gpx.mkdir()
    for n in KAPRUN:
        shutil.copy(REPO / 'tracks' / 'raw' / 'all' / f'{n}.gpx', gpx)
    subprocess.run([str(DEFAULT_RENDERER), '--input', str(gpx), '--output', str(tmp_path / 'tiles'),
                    '--layers', 'none', '--export-geojson', str(tmp_path / 'p.geojson')], check=True)
    points = Path(f'{tmp_path / "p.geojson"}.points.csv')
    assert points.exists()
    parses = []
    real = bs.read_runs
    monkeypatch.setattr(bs, 'read_runs', lambda p: parses.append(p) or real(p))
    runs = tmp_path / 'runs.geojson'
    runs.write_text('{"type":"FeatureCollection","features":[]}')
    out = build_surface(points, runs, tmp_path / 'out', load_config()['surface'])
    assert len(parses) == 1
    assert set(out) == {'surface', 'segments', 'segstats'}
    stats = json.loads(out['segstats'].read_text())
    assert stats and all({'avg', 'max', 'passes', 'ends'} <= set(v) for v in stats.values())
    assert Reader(MmapSource(open(out['surface'], 'rb'))).header()['tile_type'] == TileType.PNG
    assert Reader(MmapSource(open(out['segments'], 'rb'))).header()['tile_type'] == TileType.MVT


def test_nothing_to_publish_returns_empty(tmp_path, capsys):
    pts = tmp_path / 'points.csv'
    pts.write_text('d,lon,lat,ele,t\n')
    assert build_surface(pts, None, tmp_path / 'out', load_config()['surface']) == {}
    assert 'nothing to publish' in capsys.readouterr().out


def test_sink_writes_each_area_straight_to_disk(tmp_path):
    sink = bs.FeatureSink(tmp_path)
    sink.write('contours', [{'type': 'Feature', 'geometry': None, 'properties': {}}] * 2)
    sink.write('breaks', [])
    assert (tmp_path / 'contours.geojsonl').read_text().count('\n') == 2  # already on disk, not buffered
    sink.close()
    assert (tmp_path / 'breaks.geojsonl').read_text() == ''
