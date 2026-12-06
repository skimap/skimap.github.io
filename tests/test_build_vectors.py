import json
import shutil
from pathlib import Path

import pytest

from tools.build_vectors import build_vectors, tippecanoe_cmd

REPO = Path(__file__).resolve().parent.parent
RENDERER = REPO / 'ski_renderer' / 'target' / 'release' / 'ski_renderer'


def test_tippecanoe_cmd():
    cmd = tippecanoe_cmd(Path('p.geojson'), Path('d.geojson'), Path('o.pmtiles'))
    assert cmd[0] == 'tippecanoe'
    flags = ['-Z6', '-z15', '-L', 'pieces:p.geojson', '-L', 'descents:d.geojson',
             '--simplification=4', '--no-tile-size-limit', '-B', '6', '-o', 'o.pmtiles', '--force']
    pos = [cmd.index(f) if f != '-L' else None for f in flags]
    assert cmd.index('pieces:p.geojson') < cmd.index('descents:d.geojson')
    found = [p for p in pos if p is not None]
    assert found == sorted(found)
    assert cmd[cmd.index('-B') + 1] == '6'
    assert cmd[cmd.index('-o') + 1] == 'o.pmtiles'


@pytest.mark.skipif(not shutil.which('tippecanoe') or not RENDERER.exists(),
                    reason='needs tippecanoe and a release build of ski_renderer')
def test_build_vectors_smoke(tmp_path):
    gpx = tmp_path / 'gpx'
    gpx.mkdir()
    for f in sorted((REPO / 'tracks' / 'raw' / 'all').glob('*.gpx'))[:3]:
        shutil.copy(f, gpx)
    out = build_vectors(tmp_path / 'out', RENDERER, input_dir=gpx)
    assert set(out) == {'tracks', 'descents', 'heat'}
    assert all(p.exists() for p in out.values())
    stats = json.loads(out['descents'].read_text())
    assert stats and {'id', 'len', 'drop', 'avg', 'max', 'date'} <= set(stats[0])
    from pmtiles.reader import MmapSource, Reader
    with open(out['tracks'], 'rb') as f:
        assert Reader(MmapSource(f)).header()['max_zoom'] == 15
