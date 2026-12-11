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


def test_build_surface_writes_run_profiles_but_does_not_publish_them(tmp_path, monkeypatch):
    import numpy as np
    from types import SimpleNamespace
    from tools.surface.area import Area
    from tools.surface.shape import Shaped

    a = Area('k', 10.0, 47.0, np.array([[0.0, 0.0], [100.0, 100.0]]), None, None, None, None, None)
    z = np.zeros((40, 40))
    sh = Shaped(np.ones((40, 40), bool), z, np.full((40, 40), 0.15), z, z, z.astype(bool), z.astype(bool),
                x0=0.0, y0=0.0, cell=3.0)
    monkeypatch.setattr(bs, 'load_points', lambda p: None)
    monkeypatch.setattr(bs, 'split_areas', lambda p, cfg: [a])
    monkeypatch.setattr(bs, 'correct_heights', lambda *_: None)
    monkeypatch.setattr(bs, 'fit_surface', lambda *_: SimpleNamespace(shape=(40, 40), passes=np.ones((40, 40), np.float32), x0=0.0, y0=0.0, cell=3.0))
    monkeypatch.setattr(bs, 'streamline', lambda *_: sh)
    monkeypatch.setattr(bs, 'cut_segments', lambda *_: ([], None))
    monkeypatch.setattr(bs, 'segment_stats', lambda *_: {})
    monkeypatch.setattr(bs, 'segment_features', lambda *_: [])
    monkeypatch.setattr(bs, 'break_features', lambda *_: [])
    monkeypatch.setattr(bs, 'contour_features', lambda *_: [])
    monkeypatch.setattr(bs, '_add_wash', lambda *_: 1)
    monkeypatch.setattr(bs, 'pack', lambda *_: None)
    monkeypatch.setattr(bs.subprocess, 'run', lambda *_, **__: None)
    runs = tmp_path / 'runs.geojson'
    lon1 = 10.0 + 60.0 / (111320.0 * np.cos(np.radians(47.0)))
    lat = 47.0 + 50.0 / 111320.0
    runs.write_text(json.dumps({'type': 'FeatureCollection', 'features': [
        {'type': 'Feature', 'properties': {'id': 'r1'},
         'geometry': {'type': 'LineString', 'coordinates': [[10.0, lat], [lon1, lat]]}}]}))
    out = build_surface(tmp_path / 'p.csv', runs, tmp_path / 'out', load_config()['surface'])
    assert 'profiles' not in out and 'run_profiles' not in out
    prof = json.loads((tmp_path / 'out' / 'run_profiles.json').read_text())
    assert prof == {'r1': [15.0] * 7}
