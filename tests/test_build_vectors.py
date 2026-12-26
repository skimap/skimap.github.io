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


STUB_RENDERER = """#!/usr/bin/env python3
import sys
from pathlib import Path
arg = lambda name: sys.argv[sys.argv.index(name) + 1]
tile = Path(arg('--output')) / 'heat' / '6' / '34'
tile.mkdir(parents=True)
(tile / '22.png').write_bytes(b'png')
pieces = arg('--export-geojson')
line = ('{"type":"Feature","properties":{"id":1},'
        '"geometry":{"type":"LineString","coordinates":[[13.0,47.0],[13.01,47.01]]}}')
Path(pieces).write_text(line)
Path(pieces + '.descents.geojson').write_text(line)
Path(pieces + '.descents.json').write_text('[{"id":1}]')
Path(pieces + '.points.csv').write_text('d,lon,lat,ele,t')
"""


@pytest.mark.skipif(not shutil.which('tippecanoe'), reason='needs tippecanoe')
def test_two_builds_of_the_same_input_give_the_same_archives(tmp_path):
    """Phones load an archive again when its bytes change, so no temp or output folder may reach them."""
    renderer = tmp_path / 'renderer'
    renderer.write_text(STUB_RENDERER)
    renderer.chmod(0o755)
    first = build_vectors(tmp_path / 'one', renderer)
    second = build_vectors(tmp_path / 'two' / 'deeper', renderer)
    for name in ('tracks', 'heat'):
        assert first[name].read_bytes() == second[name].read_bytes(), name


@pytest.mark.skipif(not shutil.which('tippecanoe') or not RENDERER.exists(),
                    reason='needs tippecanoe and a release build of ski_renderer')
def test_build_vectors_smoke(tmp_path):
    gpx = tmp_path / 'gpx'
    gpx.mkdir()
    for n in ('lift_and_runs', 'one_run', 'run_out'):
        shutil.copy(REPO / 'tests' / 'fixtures' / 'day' / f'{n}.gpx', gpx)
    out = build_vectors(tmp_path / 'out', RENDERER, input_dir=gpx)
    assert set(out) == {'tracks', 'descents', 'heat'}
    assert all(p.exists() for p in out.values())
    stats = json.loads(out['descents'].read_text())
    pts = (tmp_path / 'out' / 'points.csv').read_text().splitlines()
    assert pts[0] == 'd,lon,lat,ele,t'
    rows = [r.split(',') for r in pts[1:]]
    ids = {s['id'] for s in stats}
    assert rows and {int(r[0]) for r in rows} == ids
    assert all(-90 < float(r[2]) < 90 and float(r[3]) > -500 for r in rows)
    assert any(r[4] for r in rows)
    assert 'points' not in out
    assert stats and {'id', 'len', 'drop', 'avg', 'max', 'date'} <= set(stats[0])
    from pmtiles.reader import MmapSource, Reader
    with open(out['tracks'], 'rb') as f:
        assert Reader(MmapSource(f)).header()['max_zoom'] == 15


def test_the_published_descents_carry_no_height_profiles(tmp_path):
    from tools.build_vectors import for_phones
    rows = [{'id': 1, 'file': 'a.gpx', 'date': None, 'len': 900, 'prof': [1, 2, 3]}, {'id': 2, 'file': 'b.gpx'}]
    (tmp_path / 'in.json').write_text(json.dumps(rows))
    out = for_phones(tmp_path / 'in.json', tmp_path / 'out.json')
    assert json.loads(out.read_text()) == [{'id': 1, 'file': 'a.gpx', 'date': None, 'len': 900}, {'id': 2, 'file': 'b.gpx'}]
