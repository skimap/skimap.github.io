import gzip
import json
import math
import multiprocessing
import re
import shutil
import time
import subprocess
from pathlib import Path

import numpy as np
import pytest
from pmtiles.reader import MmapSource, Reader, all_tiles
from pmtiles.tile import TileType

from day.resorts import guess_resort, load_resorts
from tools import build_surface as bs
from tools.clip_runs import Cover
from tools.build_surface import build_surface
from tools.build_vectors import DEFAULT_RENDERER
from tools.stage_cache import StageCache
from tools.surface.decisions import Decision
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
    assert set(out) == {'surface', 'segments', 'segstats', 'studio'}
    stats = json.loads(out['segstats'].read_text())
    assert stats and all({'avg', 'max', 'passes', 'ends'} <= set(v) for v in stats.values())
    assert Reader(MmapSource(open(out['surface'], 'rb'))).header()['tile_type'] == TileType.PNG
    assert Reader(MmapSource(open(out['segments'], 'rb'))).header()['tile_type'] == TileType.MVT


def _fake_tippecanoe(cmd, cwd, **_):
    (Path(cwd) / cmd[cmd.index('-o') + 1]).write_bytes(b'archive')


def _fake_wash(folder, *_):
    f = folder / '14' / '1' / '1.png'
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_bytes(b'png')
    return 1


def test_nothing_to_publish_returns_empty(tmp_path, capsys):
    pts = tmp_path / 'points.csv'
    pts.write_text('d,lon,lat,ele,t\n')
    assert build_surface(pts, None, tmp_path / 'out', load_config()['surface']) == {}
    assert 'nothing to publish' in capsys.readouterr().out


def test_sink_writes_each_area_straight_to_disk(tmp_path):
    sink = bs.FeatureSink(tmp_path)
    sink.write('contours', [{'type': 'Feature', 'geometry': None, 'properties': {}}] * 2)
    sink.write('breaks', [])
    sink.write('arrows', [])
    assert (tmp_path / 'contours.geojsonl').read_text().count('\n') == 2  # already on disk, not buffered
    sink.close()
    assert (tmp_path / 'breaks.geojsonl').read_text() == ''


def test_build_surface_writes_run_profiles_but_does_not_publish_them(tmp_path, monkeypatch):
    import numpy as np
    from types import SimpleNamespace
    from tools.surface.area import Area
    from tools.surface.shape import Shaped

    a = Area('k', 10.0, 47.0, np.array([[0.0, 0.0], [100.0, 100.0]]), None, None, np.array([1, 1]), None, None)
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
    monkeypatch.setattr(bs, 'break_features', lambda *_, **kw: [])
    monkeypatch.setattr(bs, 'contour_features', lambda *_: [])
    monkeypatch.setattr(bs, '_add_wash', _fake_wash)
    monkeypatch.setattr(bs, 'pack', lambda *_: None)
    monkeypatch.setattr(bs.subprocess, 'run', _fake_tippecanoe)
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


def _patched_two_square_segments(monkeypatch, tmp_path, seen=None):
    """build_surface over one area whose segments are two known squares s1 and s2."""
    import numpy as np
    from types import SimpleNamespace
    from tools.surface.area import Area
    from tools.surface.shape import Shaped

    a = Area('k', 10.0, 47.0, np.array([[0.0, 0.0], [100.0, 100.0]]), None, None, np.array([1, 1]), None, None)
    z = np.zeros((40, 40))
    sh = Shaped(np.ones((40, 40), bool), z, np.full((40, 40), 0.15), z, z, z.astype(bool), z.astype(bool),
                x0=0.0, y0=0.0, cell=3.0)

    def square(lon, lat, d=0.001):
        return {'type': 'Polygon', 'coordinates': [[[lon, lat], [lon + d, lat], [lon + d, lat + d], [lon, lat + d], [lon, lat]]]}

    def feat(i, lon):
        return {'type': 'Feature', 'geometry': square(lon, 47.0), 'properties': {'id': i, 'r': 0}}

    def stat(lon):
        return {'avg': 20.0, 'run': None, 'signed': None, 'measured': 1, 'verdict': None, 'steps': 0,
                'passes': 5, 'rough': False, 'c': [lon + 0.0005, 47.0005]}

    sinks = {}

    def fake_run(cmd, **kw):
        for arg in cmd:
            if arg.startswith('segments:'):
                sinks['segments'] = (Path(kw['cwd']) / arg.split(':', 1)[1]).read_text()
            if arg.startswith('breaks:') and seen is not None:
                seen['breaks'] = (Path(kw['cwd']) / arg.split(':', 1)[1]).read_text()
        _fake_tippecanoe(cmd, **kw)

    def fake_breaks(*args, **kw):
        if seen is not None:
            seen['hidden'] = kw.get('hidden')
        return []

    monkeypatch.setattr(bs, 'load_points', lambda p: None)
    monkeypatch.setattr(bs, 'split_areas', lambda p, cfg: [a])
    monkeypatch.setattr(bs, 'correct_heights', lambda *_: None)
    monkeypatch.setattr(bs, 'fit_surface', lambda *_: SimpleNamespace(shape=(40, 40), passes=None, x0=0.0, y0=0.0, cell=3.0))
    monkeypatch.setattr(bs, 'streamline', lambda *_: sh)
    monkeypatch.setattr(bs, 'cut_segments', lambda *_: ([], None))
    monkeypatch.setattr(bs, 'segment_stats', lambda *_: {'s1': stat(10.0), 's2': stat(10.01)})
    monkeypatch.setattr(bs, 'segment_features', lambda *_: [feat('s1', 10.0), feat('s2', 10.01)])
    monkeypatch.setattr(bs, 'break_features', fake_breaks)
    monkeypatch.setattr(bs, 'contour_features', lambda *_: [])
    monkeypatch.setattr(bs, '_add_wash', _fake_wash)
    monkeypatch.setattr(bs, 'pack', lambda *_: None)
    monkeypatch.setattr(bs.subprocess, 'run', fake_run)
    return sinks


def test_build_surface_applies_decisions_and_writes_studio_json(tmp_path, monkeypatch):
    from shapely.geometry import shape
    from tools.surface.decisions import Decision
    seen = {}
    sinks = _patched_two_square_segments(monkeypatch, tmp_path, seen)
    hide = Decision('hide1', shape({'type': 'Polygon', 'coordinates': [[[9.9995, 46.9995], [10.0015, 46.9995], [10.0015, 47.0015], [9.9995, 47.0015], [9.9995, 46.9995]]]}),
                    False, True, None, None, None)
    out = build_surface(tmp_path / 'p.csv', None, tmp_path / 'out', load_config()['surface'],
                        decisions=[hide], exported=1234)
    assert out['studio'] == tmp_path / 'out' / 'studio.json'
    stats = json.loads(out['segstats'].read_text())
    assert set(stats) == {'s2'}
    assert [json.loads(l)['properties']['id'] for l in sinks['segments'].splitlines()] == ['s2']
    assert seen['hidden'] == frozenset({'s1'})
    # build-only, for the europe stage: the hidden segment is not in it, so its stretch is dashed there
    drawn = tmp_path / 'out' / 'drawn_segments.geojsonl'
    features = [json.loads(l) for l in drawn.read_text().splitlines()]
    assert [f['properties']['id'] for f in features] == ['s2'] and drawn not in out.values()
    cover = Cover(features)
    assert [s.seg for s in cover.split([[9.999, 47.0005], [10.002, 47.0005]])] == [None]
    assert 's2' in [s.seg for s in cover.split([[10.009, 47.0005], [10.012, 47.0005]])]
    studio = json.loads(out['studio'].read_text())
    assert studio['segments']['s1']['hidden'] is True and studio['segments']['s1']['stats']['passes'] == 5
    assert studio['segments']['s1']['shape']['type'] == 'Polygon'
    assert studio['segments']['s2']['hidden'] is False and 'stats' not in studio['segments']['s2']
    assert studio['decisions']['hide1']['status'] == 'applied' and studio['decisions']['hide1']['seg'] == 's1'
    assert studio['exported'] == 1234
    assert studio['unsure'] == []


def test_without_decisions_the_published_files_are_unchanged_and_exported_is_null(tmp_path, monkeypatch):
    sinks = _patched_two_square_segments(monkeypatch, tmp_path)
    out = build_surface(tmp_path / 'p.csv', None, tmp_path / 'out', load_config()['surface'])
    assert set(json.loads(out['segstats'].read_text())) == {'s1', 's2'}
    assert len(sinks['segments'].splitlines()) == 2 and '"g"' not in sinks['segments']
    studio = json.loads(out['studio'].read_text())
    assert studio['exported'] is None and studio['decisions'] == {} and set(studio['segments']) == {'s1', 's2'}


def _three_area_build(monkeypatch, fail_on=None, slow_first=0.0):
    """Three synthetic areas that share one wash tile; real tile merge, real pmtiles packing, no tippecanoe."""
    import io
    import numpy as np
    from types import SimpleNamespace
    from PIL import Image
    from tools.surface.area import Area
    from tools.surface.shape import Shaped

    areas = [Area(f'k{i}', 10.0 + i, 47.0, np.array([[0.0, 0.0], [100.0, 100.0]]), None, None, np.array([1, 1]), None, None)
             for i in range(3)]
    z = np.zeros((40, 40))
    sh = Shaped(np.ones((40, 40), bool), z, np.full((40, 40), 0.15), z, z, z.astype(bool), z.astype(bool),
                x0=0.0, y0=0.0, cell=3.0)

    def png(v):
        b = io.BytesIO()
        Image.new('RGBA', (4, 4), (v, 0, 0, v)).save(b, 'PNG')
        return b.getvalue()

    def wash(folder, a, sh, z0, z1):  # every area writes tile 14/1/1; area i also its own tile
        i = int(a.key[1:])
        if i == 0:
            time.sleep(slow_first)
        for xy in (1, 10 + i):
            f = folder / '14' / str(xy) / f'{xy}.png'
            f.parent.mkdir(parents=True, exist_ok=True)
            f.write_bytes(png(40 * (i + 1)))
        return 2

    def segs(a, *_):
        if a.key == fail_on:
            raise ValueError('boom')
        i = int(a.key[1:])
        lon = 10.0 + i
        sq = [[lon, 47.0], [lon + 0.001, 47.0], [lon + 0.001, 47.001], [lon, 47.001], [lon, 47.0]]
        return [{'type': 'Feature', 'geometry': {'type': 'Polygon', 'coordinates': [sq]},
                 'properties': {'id': f'{a.key}-s', 'r': 0}}]

    monkeypatch.setattr(bs, 'load_points', lambda p: None)
    monkeypatch.setattr(bs, 'split_areas', lambda p, cfg: areas)
    monkeypatch.setattr(bs, 'correct_heights', lambda *_: None)
    monkeypatch.setattr(bs, 'fit_surface', lambda *_: SimpleNamespace(shape=(40, 40), passes=None, x0=0.0, y0=0.0, cell=3.0))
    monkeypatch.setattr(bs, 'streamline', lambda *_: sh)
    monkeypatch.setattr(bs, 'cut_segments', lambda *_: ([], None))
    monkeypatch.setattr(bs, 'segment_stats', lambda a, *_: {f'{a.key}-s': {'avg': 1.0, 'passes': 2, 'c': [10.0, 47.0]}})
    monkeypatch.setattr(bs, 'segment_features', segs)
    monkeypatch.setattr(bs, 'break_features', lambda a, *_, **kw: [{'type': 'Feature', 'geometry': None, 'properties': {'b': a.key}}])
    monkeypatch.setattr(bs, 'contour_features', lambda a, *_: [{'type': 'Feature', 'geometry': None, 'properties': {'c': a.key}}])
    monkeypatch.setattr(bs, 'run_profiles', lambda a, *_: {'r': [None, float(a.key[1:])] if a.key != 'k0' else [1.0, None]})
    monkeypatch.setattr(bs, '_add_wash', wash)
    captured = {}

    def fake_run(cmd, **kw):
        for arg in cmd:
            for layer in ('contours', 'breaks', 'segments', 'arrows'):
                if arg.startswith(layer + ':'):
                    captured[layer] = (Path(kw['cwd']) / arg.split(':', 1)[1]).read_text()
        _fake_tippecanoe(cmd, **kw)

    monkeypatch.setattr(bs.subprocess, 'run', fake_run)
    return captured


def _run_jobs(tmp_path, monkeypatch, jobs, name, ctx=None):
    captured = _three_area_build(monkeypatch)
    runs = tmp_path / 'runs.geojson'
    runs.write_text('{"type":"FeatureCollection","features":[]}')
    out = build_surface(tmp_path / 'p.csv', runs, tmp_path / name, load_config()['surface'], jobs=jobs, mp_context=ctx)
    files = {k: v.read_bytes() for k, v in out.items() if v.exists()}
    files['profiles'] = (tmp_path / name / 'run_profiles.json').read_bytes()
    return files, captured


FORK = multiprocessing.get_context('fork') if 'fork' in multiprocessing.get_all_start_methods() else None
needs_fork = pytest.mark.skipif(FORK is None, reason='the monkeypatched workers need fork')


@needs_fork
def test_parallel_surface_is_byte_identical_to_serial(tmp_path, monkeypatch):
    serial, cap1 = _run_jobs(tmp_path, monkeypatch, 1, 'a')
    parallel, cap2 = _run_jobs(tmp_path, monkeypatch, 2, 'b', FORK)
    assert parallel == serial
    assert cap1 == cap2 and cap1['segments'].count('\n') == 3
    assert [json.loads(l)['properties']['id'] for l in cap2['segments'].splitlines()] == ['k0-s', 'k1-s', 'k2-s']
    assert json.loads(serial['profiles']) == {'r': [1.0, 1.0]}
    reader = Reader(MmapSource(open(tmp_path / 'b' / 'surface.pmtiles', 'rb')))
    assert reader.get(14, 1, 1) is not None  # the shared tile exists once, merged from all three areas


@needs_fork
def test_a_worker_exception_propagates_out_of_build_surface(tmp_path, monkeypatch):
    _three_area_build(monkeypatch, fail_on='k1')
    with pytest.raises(ValueError, match='boom'):
        build_surface(tmp_path / 'p.csv', None, tmp_path / 'o', load_config()['surface'], jobs=2, mp_context=FORK)


def _spawn_stub(a, folder):
    """A worker that only proves the shared inputs arrived through the initializer."""
    return {'key': a, 'marker': bs._CTX['marker']}


def test_shared_inputs_reach_spawned_workers_through_the_initializer(monkeypatch):
    monkeypatch.setattr(bs, '_CTX', dict(bs._CTX))  # the parent's shared inputs are restored after the test
    bs._init_worker({'marker': 'hello'})
    got = list(bs._results(['x', 'y'], [None, None], 2, multiprocessing.get_context('spawn'), _spawn_stub))
    assert got == [{'key': 'x', 'marker': 'hello'}, {'key': 'y', 'marker': 'hello'}]


@needs_fork
def test_a_failure_while_consuming_propagates_and_the_pool_is_shut_down_first(tmp_path, monkeypatch):
    _three_area_build(monkeypatch)
    pools = []

    class Pool(bs.ProcessPoolExecutor):
        def __init__(self, *a, **k):
            super().__init__(*a, **k)
            pools.append(self)

    calls = []

    def merge(tiles, folder):
        calls.append(folder)
        if len(calls) == 2:
            raise RuntimeError('merge boom')
        return 1

    monkeypatch.setattr(bs, 'ProcessPoolExecutor', Pool)
    monkeypatch.setattr(bs, '_merge_wash', merge)
    with pytest.raises(RuntimeError, match='merge boom'):
        build_surface(tmp_path / 'p.csv', None, tmp_path / 'o', load_config()['surface'], jobs=2, mp_context=FORK)
    assert len(pools) == 1 and pools[0]._processes is None  # shut down, workers joined, before it returned


@needs_fork
def test_the_first_area_finishing_last_is_still_merged_first(tmp_path, monkeypatch):
    import io
    from PIL import Image
    _three_area_build(monkeypatch, slow_first=1.0)
    seen = []
    real = bs.merge_tiles

    def merge(old, new):
        seen.append(Image.open(io.BytesIO(new)).getpixel((0, 0))[0])
        return real(old, new)

    monkeypatch.setattr(bs, 'merge_tiles', merge)
    build_surface(tmp_path / 'p.csv', None, tmp_path / 'o', load_config()['surface'], jobs=2, mp_context=FORK)
    assert seen == [80, 120]  # area 1 then area 2 merged into area 0's tile


def test_studio_json_lists_the_unsure_forks_between_published_segments(tmp_path, monkeypatch):
    _patched_two_square_segments(monkeypatch, tmp_path)
    fork = {'c': [10.0, 47.0], 'angle': 30, 'passes': 1, 'segs': ['s1', 's2']}

    def cut(*args):
        args[-1].extend([fork, dict(fork, segs=['s1', 'gone'])])
        return [], None
    monkeypatch.setattr(bs, 'cut_segments', cut)
    out = build_surface(tmp_path / 'p.csv', None, tmp_path / 'out', load_config()['surface'])
    assert json.loads(out['studio'].read_text())['unsure'] == [fork]


# ---------------------------------------------------------------- the cache: the real pipeline on made-up slopes

needs_tippecanoe = pytest.mark.skipif(not shutil.which('tippecanoe'), reason='needs tippecanoe')
SLOPES = ((10.0, 47.0), (10.2, 47.0))  # about 15 km apart: two areas
M_LAT, M_LON = 110540.0, 111320.0


def _lon(lon, metres):
    return lon + metres / (M_LON * math.cos(math.radians(47.0)))


def _line(lon, lat, east, north0, north1):
    return [[_lon(lon, east), lat + north0 / M_LAT], [_lon(lon, east), lat + north1 / M_LAT]]


def _slope_points(passes=(6, 6), first_id=1):
    """Passes straight down a 600 m slope at each place, a few metres apart; descent numbers in order."""
    rows, d = [], first_id
    for (lon, lat), n in zip(SLOPES, passes):
        for k in range(n):
            for i in range(101):
                east = 4.0 * (k % 6) + 2.0 * math.sin(i / 7 + k)
                rows.append(f'{d},{_lon(lon, east):.7f},{lat + (600 - 6 * i) / M_LAT:.7f},'
                            f'{2000 - 1.2 * i:.1f},{1000 * (d - first_id + 1) + i}')
            d += 1
    return 'd,lon,lat,ele,t\n' + '\n'.join(rows) + '\n'


def _run_feature(pid, coords, name):
    return {'type': 'Feature', 'geometry': {'type': 'LineString', 'coordinates': coords},
            'properties': {'id': pid, 'name': name, 'ref': None, 'difficulty': 'easy'}}


def _slope_runs():
    return [_run_feature(f'r{i}', _line(lon, lat, 10, 600, 0), f'Run {i}') for i, (lon, lat) in enumerate(SLOPES)]


def _slope_lifts():
    return [{'type': 'Feature', 'properties': {'liftType': 't-bar'},
             'geometry': {'type': 'LineString', 'coordinates': _line(lon, lat, 60, 0, 600)}} for lon, lat in SLOPES]


def _decision(did, lon, lat, **kw):
    """A decision drawn over the whole slope at (lon, lat)."""
    from shapely.geometry import box
    args = dict(accept=False, hide=False, run=None, signed=None, grade=2) | kw
    return Decision(did, box(_lon(lon, -17), lat - 15 / M_LAT, _lon(lon, 37), lat + 615 / M_LAT), **args)


def _slope_build(folder, points=None, runs=None, lifts=None, decisions=None, **kw):
    folder.mkdir(parents=True, exist_ok=True)
    (folder / 'points.csv').write_text(_slope_points() if points is None else points)
    for name, feats in (('runs', _slope_runs() if runs is None else runs),
                        ('lifts', _slope_lifts() if lifts is None else lifts)):
        (folder / f'{name}.geojson').write_text(json.dumps({'type': 'FeatureCollection', 'features': feats}))
    decisions = [_decision('d1', *SLOPES[0])] if decisions is None else decisions
    return build_surface(folder / 'points.csv', folder / 'runs.geojson', folder / 'out', load_config()['surface'],
                         lifts=folder / 'lifts.geojson', decisions=decisions, **kw)


def _tiles(path):
    """Decompressed tiles of a pmtiles file by (z, x, y)."""
    with open(path, 'rb') as f:
        src = MmapSource(f)
        return {zxy: gzip.decompress(data) if data[:2] == b'\x1f\x8b' else data for zxy, data in all_tiles(src)}


def _outputs(folder):
    out = folder / 'out'
    files = {n: (out / n).read_bytes() for n in ('surface.pmtiles', 'segments.json', 'studio.json',
                                                 'run_profiles.json', 'drawn_segments.geojsonl')}
    files['segments.pmtiles'] = _tiles(out / 'segments.pmtiles')
    return files


def _computed(capsys):
    """(areas, areas from the cache) of the last build."""
    m = re.findall(r'surface: (\d+) areas, (\d+) from the cache', capsys.readouterr().out)
    return tuple(int(v) for v in m[-1])


@needs_tippecanoe
@needs_fork
def test_cached_build_is_byte_identical(tmp_path, capsys):
    _slope_build(tmp_path / 'plain', jobs=1)
    plain = _outputs(tmp_path / 'plain')
    assert len(json.loads(plain['segments.json'])) >= 2 and len(plain['segments.pmtiles']) >= 2
    assert json.loads(plain['studio.json'])['decisions']['d1']['status'] == 'applied'
    _slope_build(tmp_path / 'two', jobs=2, mp_context=FORK)
    assert _outputs(tmp_path / 'two') == plain
    capsys.readouterr()
    _slope_build(tmp_path / 'cold', jobs=2, mp_context=FORK, cache=StageCache(tmp_path / 'cache'))
    assert _computed(capsys) == (2, 0) and _outputs(tmp_path / 'cold') == plain
    for name in ('warm', 'again'):  # twice: a hit leaves its entry as it was
        _slope_build(tmp_path / name, jobs=2, cache=StageCache(tmp_path / 'cache'))
        assert _computed(capsys) == (2, 2) and _outputs(tmp_path / name) == plain


@needs_tippecanoe
def test_only_the_changed_area_is_computed(tmp_path, capsys):
    _slope_build(tmp_path / 'first', jobs=1, cache=StageCache(tmp_path / 'cache'))
    more = _slope_points((6, 7))
    _slope_build(tmp_path / 'fresh', points=more, jobs=1)
    capsys.readouterr()
    _slope_build(tmp_path / 'cached', points=more, jobs=1, cache=StageCache(tmp_path / 'cache'))
    assert _computed(capsys) == (2, 1)
    assert _outputs(tmp_path / 'cached') == _outputs(tmp_path / 'fresh')


@needs_tippecanoe
def test_descent_numbers_may_shift(tmp_path, capsys):
    hide = [_decision('gone', *SLOPES[0], hide=True)]  # hidden segments keep their descents in studio.json
    _slope_build(tmp_path / 'first', decisions=hide, jobs=1, cache=StageCache(tmp_path / 'cache'))
    shifted = _slope_points(first_id=8)
    _slope_build(tmp_path / 'fresh', points=shifted, decisions=hide, jobs=1)
    capsys.readouterr()
    _slope_build(tmp_path / 'cached', points=shifted, decisions=hide, jobs=1, cache=StageCache(tmp_path / 'cache'))
    assert _computed(capsys) == (2, 2)
    assert _outputs(tmp_path / 'cached') == _outputs(tmp_path / 'fresh')
    stats = json.loads((tmp_path / 'cached' / 'out' / 'segments.json').read_text())
    hidden = [e['stats'] for e in json.loads((tmp_path / 'cached' / 'out' / 'studio.json').read_text())['segments'].values()
              if e['hidden']]
    used = {d for st in [*stats.values(), *hidden] for d in st['d']}
    assert hidden and used and used <= set(range(8, 20)) and max(used) > 12


@needs_tippecanoe
@pytest.mark.parametrize('name', ['result.json', 'a wash tile'])
def test_broken_entry_is_computed_again(tmp_path, capsys, name):
    _slope_build(tmp_path / 'first', jobs=1, cache=StageCache(tmp_path / 'cache'))
    entry = sorted((tmp_path / 'cache' / 'surface').iterdir())[0]
    f = entry / 'result.json' if name == 'result.json' else next((entry / 'wash').rglob('*.png'))
    f.write_bytes(f.read_bytes()[:20])
    capsys.readouterr()
    _slope_build(tmp_path / 'second', jobs=1, cache=StageCache(tmp_path / 'cache'))
    assert _computed(capsys) == (2, 1)
    assert _outputs(tmp_path / 'second') == _outputs(tmp_path / 'first')


def _sea(lon, lat):
    return np.full(np.shape(lon), np.nan)


def _down(lon, lat):
    raise OSError('read failed')


@needs_tippecanoe
def test_failed_terrain_read_is_not_cached(tmp_path, capsys, monkeypatch):
    """A read that raises fails the stage. One that answers with no height (a cell the bucket denies looks
    like sea) is built, but not kept. Every area here asks the terrain model, whatever its phone heights."""
    real = bs.streamline

    def asking(s, cfg, dem, a):
        dem(np.array([a.lon0]), np.array([a.lat0]))
        return real(s, cfg, dem, a)

    monkeypatch.setattr(bs, 'streamline', asking)
    with pytest.raises(OSError):
        _slope_build(tmp_path / 'down', dem=_down, jobs=1, cache=StageCache(tmp_path / 'cache'))
    assert not list((tmp_path / 'cache').glob('*/*'))
    _slope_build(tmp_path / 'sea', dem=_sea, jobs=1, cache=StageCache(tmp_path / 'cache'))
    assert not list((tmp_path / 'cache').glob('*/*'))


@needs_tippecanoe
def test_sunday_compare_reports_a_difference(tmp_path, capsys):
    _slope_build(tmp_path / 'first', jobs=1, cache=StageCache(tmp_path / 'cache'))
    same = StageCache(tmp_path / 'cache', compare=True)
    capsys.readouterr()
    _slope_build(tmp_path / 'same', jobs=1, cache=same)
    assert _computed(capsys) == (2, 0) and same.differences == []
    entry = sorted((tmp_path / 'cache' / 'surface').iterdir())[0]
    stored = json.loads((entry / 'result.json').read_text())
    stored['n_segs'] += 1
    keys = [a.key for a in bs.split_areas(bs.load_points(tmp_path / 'first' / 'points.csv'), load_config()['surface'])]
    (entry / 'result.json').write_text(json.dumps(stored, separators=(',', ':')))
    compare = StageCache(tmp_path / 'cache', compare=True)
    _slope_build(tmp_path / 'second', jobs=1, cache=compare)
    name = guess_resort([(47.0, SLOPES[0][0] if stored['key'] == keys[0] else SLOPES[1][0])], load_resorts())
    assert compare.differences == [f'surface {name or stored["key"]}: result.json']
    assert _outputs(tmp_path / 'second') == _outputs(tmp_path / 'first')
    after = StageCache(tmp_path / 'cache', compare=True)  # the fresh result replaced the wrong one
    _slope_build(tmp_path / 'third', jobs=1, cache=after)
    assert after.differences == []


def _no_tippecanoe(monkeypatch):
    real = subprocess.run

    def run(cmd, *a, **k):
        assert cmd[:2] != ['tippecanoe', '-Z14'], 'tiled again although nothing changed'
        return real(cmd, *a, **k)

    monkeypatch.setattr(bs.subprocess, 'run', run)


@needs_tippecanoe
def test_the_same_input_gives_the_same_archives_from_any_folder(tmp_path):
    _slope_build(tmp_path / 'one', jobs=1)
    _slope_build(tmp_path / 'two' / 'deeper', jobs=1)
    for name in ('surface.pmtiles', 'segments.pmtiles'):
        assert (tmp_path / 'one' / 'out' / name).read_bytes() == (tmp_path / 'two' / 'deeper' / 'out' / name).read_bytes(), name


@needs_tippecanoe
def test_an_unchanged_surface_keeps_the_bytes_of_its_archives(tmp_path, monkeypatch, capsys):
    _slope_build(tmp_path / 'first', jobs=1, cache=StageCache(tmp_path / 'cache'))
    _no_tippecanoe(monkeypatch)
    _slope_build(tmp_path / 'second', jobs=1, cache=StageCache(tmp_path / 'cache'), exported=5)
    for name in ('surface.pmtiles', 'segments.pmtiles'):
        assert (tmp_path / 'second' / 'out' / name).read_bytes() == (tmp_path / 'first' / 'out' / name).read_bytes()
    assert json.loads((tmp_path / 'second' / 'out' / 'studio.json').read_text())['exported'] == 5  # written afresh


@needs_tippecanoe
def test_a_result_that_does_not_parse_is_computed_again(tmp_path, capsys):
    _slope_build(tmp_path / 'first', jobs=1, cache=StageCache(tmp_path / 'cache'))
    entry = sorted((tmp_path / 'cache' / 'surface').iterdir())[0]
    (entry / 'result.json').write_text('{"stats":')
    listed = json.loads((entry / 'done').read_text()) | {'result.json': 9}
    (entry / 'done').write_text(json.dumps(listed))  # the entry itself looks whole
    assert StageCache(tmp_path / 'cache').get('surface', entry.name) == entry
    capsys.readouterr()
    _slope_build(tmp_path / 'second', jobs=1, cache=StageCache(tmp_path / 'cache'))
    assert _computed(capsys) == (2, 1)
    assert _outputs(tmp_path / 'second') == _outputs(tmp_path / 'first')
    assert json.loads((entry / 'result.json').read_text())['key']


@needs_tippecanoe
def test_a_cache_that_cannot_be_written_costs_nothing(tmp_path, monkeypatch, capsys):
    _slope_build(tmp_path / 'plain', jobs=1)
    cache = StageCache(tmp_path / 'cache')

    def full(*a, **k):
        raise OSError(28, 'No space left on device')

    monkeypatch.setattr(cache, 'put', full)
    capsys.readouterr()
    _slope_build(tmp_path / 'full', jobs=1, cache=cache)
    assert _outputs(tmp_path / 'full') == _outputs(tmp_path / 'plain')
    assert capsys.readouterr().err.count('not kept in the cache') == 3  # two areas and the archives


# ---------------------------------------------------------------- the area key

def _ctx(tmp_path, runs=None, lifts=None, decisions=None, **kw):
    (tmp_path / 'lifts.geojson').write_text(json.dumps({'features': _slope_lifts() if lifts is None else lifts}))
    ctx = {'cfg': load_config()['surface'], 'dem': None, 'rescue_dem': None, 'resorts': [('Here', 47.0, 10.0)],
           'all_runs': _slope_runs() if runs is None else runs, 'lifts': bs.read_lifts(tmp_path / 'lifts.geojson'),
           'decisions': [_decision('d1', *SLOPES[0])] if decisions is None else decisions}
    return ctx | kw


def _area(tmp_path, points=None):
    (tmp_path / 'points.csv').write_text(_slope_points() if points is None else points)
    return bs.split_areas(bs.load_points(tmp_path / 'points.csv'), load_config()['surface'])[0]


def _key(tmp_path, a=None, **kw):
    ctx = _ctx(tmp_path, **kw)
    return bs.area_key(bs.area_job(a or _area(tmp_path), ctx), ctx)


def test_the_area_key_changes_with_everything_the_area_is_made_from(tmp_path, monkeypatch):
    lon, lat = SLOPES[0]
    base = _key(tmp_path)
    assert _key(tmp_path) == base
    changed = {}
    changed['setting'] = _key(tmp_path, cfg=load_config()['surface'] | {'cell_m': 4})
    changed['terrain model'] = _key(tmp_path, dem=_sea)
    changed['terrain rescue'] = _key(tmp_path, rescue_dem=_sea)
    for field in ('xy', 'z', 't'):
        a = _area(tmp_path)
        setattr(a, field, getattr(a, field) + np.where(np.arange(len(a.t)) == 3, 0.5, 0.0).reshape(
            (-1, 1) if field == 'xy' else -1))
        changed[field] = _key(tmp_path, a=a)
    a = _area(tmp_path)
    a.pass_id = a.pass_id.copy()
    a.pass_id[a.pass_id == a.pass_id[-1]] = a.pass_id[0]
    changed['pass ids'] = _key(tmp_path, a=a)
    for field, value in (('key', 'other'), ('lon0', 10.001), ('lat0', 47.001)):
        a = _area(tmp_path)
        setattr(a, field, value)
        changed[field] = _key(tmp_path, a=a)
    runs = _slope_runs()
    runs[0]['properties']['difficulty'] = 'expert'
    changed['run'] = _key(tmp_path, runs=runs)
    changed['run gone'] = _key(tmp_path, runs=_slope_runs()[1:])
    changed['no runs file'] = _key(tmp_path, all_runs=None)
    # a piece of the same run far away makes its group longer, and the longer of two runs wins a tie
    far = _run_feature('far', _line(10.5, 47.0, 0, 3000, 0), 'Run 0')
    far['geometry']['coordinates'].insert(0, _slope_runs()[0]['geometry']['coordinates'][-1])
    far['geometry']['type'] = 'LineString'
    changed['far piece of a near run'] = _key(tmp_path, runs=[*_slope_runs(), far])
    lifts = _slope_lifts()
    lifts[0]['geometry']['coordinates'] = _line(lon, lat, 40, 0, 600)
    changed['lift'] = _key(tmp_path, lifts=lifts)
    changed['decision'] = _key(tmp_path, decisions=[_decision('d1', lon, lat, grade=1)])
    changed['decision gone'] = _key(tmp_path, decisions=[])
    changed['resorts'] = _key(tmp_path, resorts=[('There', 47.0, 10.0)])
    monkeypatch.setattr(bs, 'code_key', lambda *_: 'other code')
    changed['code'] = _key(tmp_path)
    assert [name for name, key in changed.items() if key == base] == []
    assert len(set(changed.values())) == len(changed)


def test_the_area_key_follows_the_text_order_of_the_group_numbers(tmp_path):
    """Tied junction votes go by the group number read as text, where 10 comes before 9."""
    lon, lat = SLOPES[0]
    near = [_run_feature(f'n{i}', _line(lon, lat, 10 + i, 600, 0), f'Near {i}') for i in range(2)]

    def after(n):
        away = [_run_feature(f'a{i}', _line(lon, lat + 0.05, i, 600, 0), f'Away {i}') for i in range(n)]
        return _key(tmp_path, runs=[*away, *near])

    assert after(0) == after(3)   # numbers 0 1 and 3 4: the same order both ways
    assert after(0) != after(9)   # 9 and 10: the other way round as text


def test_the_area_key_ignores_what_lies_elsewhere(tmp_path):
    lon, lat = SLOPES[0]
    base = _key(tmp_path)
    assert _key(tmp_path, a=_area(tmp_path, _slope_points((6, 9)))) == base     # tracks far away
    assert _key(tmp_path, a=_area(tmp_path, _slope_points(first_id=40))) == base  # other descent numbers
    assert _key(tmp_path, decisions=[_decision('d1', lon, lat), _decision('far', lon, lat + 0.05)]) == base
    away = _run_feature('away', _line(lon, lat + 0.05, 0, 600, 0), 'Elsewhere')
    assert _key(tmp_path, runs=[away, *_slope_runs()]) == base  # first in the file: every group number moves
    lift = {'type': 'Feature', 'properties': {'liftType': 't-bar'},
            'geometry': {'type': 'LineString', 'coordinates': _line(lon, lat + 0.05, 0, 0, 600)}}
    assert _key(tmp_path, lifts=[lift, *_slope_lifts()]) == base
