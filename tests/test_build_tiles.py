import json
from pathlib import Path

import pytest

from pmtiles.tile import Compression, TileType
from pmtiles.writer import Writer

from tools import build_tiles
from tools.upload_r2 import LocalClient
from tools.build_basemap import BasemapUnavailable


def tiny_archive(path: Path, tile: bytes = b'tile') -> Path:
    with open(path, 'wb') as f:
        w = Writer(f)
        w.write_tile(0, tile)
        w.finalize({'tile_type': TileType.MVT, 'tile_compression': Compression.NONE, 'min_zoom': 0, 'max_zoom': 0,
                    'min_lon_e7': 0, 'min_lat_e7': 0, 'max_lon_e7': 0, 'max_lat_e7': 0,
                    'center_zoom': 0, 'center_lon_e7': 0, 'center_lat_e7': 0}, {})
    return path


@pytest.fixture
def fake_builders(monkeypatch, tmp_path):
    calls = []
    monkeypatch.setattr(build_tiles, 'LIFTS', tmp_path / 'no-lifts' / 'lifts.geojson')

    def build_vectors(out_dir, renderer, input_dir=None):
        out_dir.mkdir(parents=True, exist_ok=True)
        out = {'tracks': out_dir / 'tracks.pmtiles', 'descents': out_dir / 'descents.json',
               'heat': out_dir / 'heat.pmtiles'}
        for p in out.values():
            p.write_bytes(b'[]')
        tiny_archive(out['tracks'])
        tiny_archive(out['heat'])
        (out_dir / 'points.csv').write_text('d,lon,lat,ele,t\n1,12.69,47.2,2000,0\n1,12.70,47.21,1900,5\n')
        calls.append('vectors')
        return out

    def build_basemap(region, detail, cfg, out, dry_run=False):
        if areas.get('unavailable'):
            raise BasemapUnavailable('protomaps_build 20261201 is gone')
        tiny_archive(out, b'b' * 100)
        calls.append('basemap')
        return out

    def build_hillshade(detail, cfg, out):
        tiny_archive(out, b'h')
        calls.append('hillshade')
        return out

    def copy_fonts(out_dir):
        f = out_dir / 'assets' / 'fonts' / 'Noto Sans Regular' / '0-255.pbf'
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_bytes(b'g')
        calls.append('fonts')
        return out_dir / 'assets'

    def build_surface(points, runs, out_dir, cfg, dem=None):
        out_dir.mkdir(parents=True, exist_ok=True)
        out = {'surface': out_dir / 'surface.pmtiles', 'segments': out_dir / 'segments.pmtiles',
               'segstats': out_dir / 'segments.json'}
        for p in out.values():
            p.write_bytes(b'[]')
        tiny_archive(out['surface'])
        tiny_archive(out['segments'])
        calls.append('surface')
        return out

    monkeypatch.setattr(build_tiles, 'build_vectors', build_vectors)
    monkeypatch.setattr(build_tiles, 'build_surface', build_surface)
    monkeypatch.setattr(build_tiles, 'build_basemap', build_basemap)
    monkeypatch.setattr(build_tiles, 'build_hillshade', build_hillshade)
    monkeypatch.setattr(build_tiles, 'copy_fonts', copy_fonts)
    monkeypatch.setattr(build_tiles, 'track_areas', lambda heat, cfg: (areas['region'], areas['detail']))
    return calls


# What track_areas returns; tests change it to move the tracks.
areas = {}


@pytest.fixture(autouse=True)
def kaprun():
    areas.clear()
    areas.update(region={(68, 44)}, detail={(2192, 1437)})


def test_local_skip_basemap(fake_builders, tmp_path):
    site = tmp_path / 'site'
    build_tiles.main(['--local', str(site), '--skip-basemap', '--work', str(tmp_path / 'work')])
    m = json.loads((site / 'latest.json').read_text())
    assert 'basemap' not in m and 'hillshade' not in m
    assert (site / m['tracks']).exists() and (site / m['heat']).exists()
    assert (site / 'assets' / 'fonts' / 'Noto Sans Regular' / '0-255.pbf').exists()
    assert fake_builders == ['vectors', 'surface', 'fonts']
    for k in ('surface', 'segments', 'segstats'):
        assert (site / m[k]).exists()


def test_basemap_built_then_reused(fake_builders, tmp_path):
    site, work = tmp_path / 'site', tmp_path / 'work'
    build_tiles.main(['--local', str(site), '--work', str(work)])
    assert fake_builders.count('basemap') == 1 and fake_builders.count('hillshade') == 1
    build_tiles.main(['--local', str(site), '--work', str(work)])
    assert fake_builders.count('basemap') == 1
    m = json.loads((site / 'latest.json').read_text())
    assert (site / m['basemap']).exists() and (site / m['hillshade']).exists()


def test_oversized_basemap_is_not_published(fake_builders, tmp_path, monkeypatch):
    monkeypatch.setattr(build_tiles, 'MAX_BASEMAP_BYTES', 50)
    site = tmp_path / 'site'
    with pytest.raises(SystemExit):
        build_tiles.main(['--local', str(site), '--work', str(tmp_path / 'work')])
    assert not (site / 'latest.json').exists()


def test_dry_run_uploads_nothing(fake_builders, tmp_path, monkeypatch):
    monkeypatch.setattr(build_tiles, 'r2_client', lambda: pytest.fail('dry run must not reach R2'))
    build_tiles.main(['--dry-run', '--skip-basemap', '--work', str(tmp_path / 'work')])
    assert 'vectors' in fake_builders


def test_version_format():
    v = build_tiles.make_version('abc1234')
    date, time, sha = v.split('-')
    assert len(date) == 8 and len(time) == 4 and sha == 'abc1234'


def _bases(site):
    return sorted(p.name for p in (site / 'base').iterdir())


def test_unavailable_basemap_keeps_the_previous_one(fake_builders, tmp_path, capsys):
    site, work = tmp_path / 'site', tmp_path / 'work'
    first = build_tiles.main(['--local', str(site), '--work', str(work)])
    areas['detail'] = {(2192, 1437), (2300, 1500)}
    areas['unavailable'] = True
    second = build_tiles.main(['--local', str(site), '--work', str(work)])
    assert second['version'] != first['version'] or second['tracks'] == first['tracks']
    assert second['basemap'] == first['basemap'] and second['hillshade'] == first['hillshade']
    assert (site / second['basemap']).exists()
    assert 'protomaps_build' in capsys.readouterr().err


def test_unavailable_basemap_first_time_publishes_the_tracks(fake_builders, tmp_path):
    areas['unavailable'] = True
    site = tmp_path / 'site'
    m = build_tiles.main(['--local', str(site), '--work', str(tmp_path / 'work')])
    assert 'basemap' not in m and (site / m['tracks']).exists()


def test_previous_basemap_survives_one_change(fake_builders, tmp_path):
    site, work = tmp_path / 'site', tmp_path / 'work'
    k1 = build_tiles.main(['--local', str(site), '--work', str(work)])['basemap'].split('/')[1]
    areas['detail'] = {(2300, 1500)}
    k2 = build_tiles.main(['--local', str(site), '--work', str(work)])['basemap'].split('/')[1]
    assert _bases(site) == sorted([k1, k2])
    areas['detail'] = {(2400, 1500)}
    k3 = build_tiles.main(['--local', str(site), '--work', str(work)])['basemap'].split('/')[1]
    assert _bases(site) == sorted([k2, k3])


def test_missing_hillshade_rebuilds_the_base(fake_builders, tmp_path):
    site, work = tmp_path / 'site', tmp_path / 'work'
    m = build_tiles.main(['--local', str(site), '--work', str(work)])
    (site / m['hillshade']).unlink()
    m = build_tiles.main(['--local', str(site), '--work', str(work)])
    assert fake_builders.count('hillshade') == 2 and (site / m['hillshade']).exists()


def test_surface_stage_with_nothing_still_publishes(fake_builders, tmp_path, monkeypatch):
    monkeypatch.setattr(build_tiles, 'build_surface', lambda *a, **k: {})
    site = tmp_path / 'site'
    m = build_tiles.main(['--local', str(site), '--skip-basemap', '--work', str(tmp_path / 'work')])
    assert not {'surface', 'segments', 'segstats'} & set(m)
    assert (site / m['tracks']).exists() and (site / 'latest.json').exists()


def test_surface_stage_failure_still_publishes(fake_builders, tmp_path, monkeypatch, capsys):
    def boom(*a, **k):
        raise MemoryError('out of memory in the surface stage')
    monkeypatch.setattr(build_tiles, 'build_surface', boom)
    site = tmp_path / 'site'
    m = build_tiles.main(['--local', str(site), '--skip-basemap', '--work', str(tmp_path / 'work')])
    assert not {'surface', 'segments', 'segstats'} & set(m)
    assert (site / m['tracks']).exists() and (site / 'latest.json').exists()
    out = capsys.readouterr()
    assert 'surface stage failed' in (out.out + out.err) and 'out of memory' in (out.out + out.err)


def test_offline_index_published(fake_builders, tmp_path):
    site = tmp_path / 'site'
    m = build_tiles.main(['--local', str(site), '--work', str(tmp_path / 'work')])
    index = json.loads((site / m['offline']).read_text())
    assert m['offline'] == f'v/{m["version"]}/offline.json'
    assert index['format'] == 1 and index['json'] == {'descents': 2, 'segstats': 2}
    kaprun = index['areas']['Kaprun - Kitzsteinhorn/Maiskogel']
    assert set(kaprun['archives']) == {'basemap', 'hillshade', 'tracks', 'heat', 'surface', 'segments'}
    assert kaprun['bytes'] == sum(a['bytes'] for a in kaprun['archives'].values()) + 4


def test_offline_index_reads_a_reused_basemap_from_the_bucket(fake_builders, tmp_path):
    site, work = tmp_path / 'site', tmp_path / 'work'
    build_tiles.main(['--local', str(site), '--work', str(work)])
    m = build_tiles.main(['--local', str(site), '--work', str(work)])
    assert fake_builders.count('basemap') == 1
    arch = json.loads((site / m['offline']).read_text())['areas']['Kaprun - Kitzsteinhorn/Maiskogel']['archives']
    assert arch['basemap']['bytes'] > 0 and arch['hillshade']['bytes'] > 0


def test_offline_stage_failure_still_publishes(fake_builders, tmp_path, monkeypatch, capsys):
    def boom(*a, **k):
        raise MemoryError('out of memory in the offline stage')
    monkeypatch.setattr(build_tiles, 'write_offline_index', boom)
    site = tmp_path / 'site'
    m = build_tiles.main(['--local', str(site), '--skip-basemap', '--work', str(tmp_path / 'work')])
    assert 'offline' not in m and (site / m['tracks']).exists() and (site / 'latest.json').exists()
    err = capsys.readouterr().err
    assert 'offline stage failed, publishing without offline' in err and 'out of memory' in err


def test_missing_reused_base_archive_warns(tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(build_tiles, 'load_resorts', lambda: [])
    monkeypatch.setattr(build_tiles, 'write_offline_index', lambda *a, **k: tmp_path / 'offline.json')
    files = {'tracks': tiny_archive(tmp_path / 'tracks.pmtiles')}
    build_tiles.offline_index(tmp_path, files, {'basemap': None}, 'abc123', LocalClient(tmp_path / 'site'), 'local')
    err = capsys.readouterr().err
    assert 'warning: base archive basemap not found in the bucket, offline.json lists no basemap tiles' in err


def write_lifts(path: Path):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({'type': 'FeatureCollection', 'features': [
        {'type': 'Feature', 'properties': {'name': 'Lift', 'liftType': 'chair_lift'},
         'geometry': {'type': 'LineString', 'coordinates': [[12.69, 47.2], [12.70, 47.21]]}}]}))


def test_build_publishes_routes(fake_builders, tmp_path):
    write_lifts(build_tiles.LIFTS)
    site = tmp_path / 'site'
    m = build_tiles.main(['--local', str(site), '--skip-basemap', '--work', str(tmp_path / 'work')])
    assert m['routes'] == f'v/{m["version"]}/routes.json'
    routes = json.loads((site / m['routes']).read_text())
    assert routes['format'] == 1 and routes['ids'] == ['L0b', 'L0t']
    index = json.loads((site / m['offline']).read_text())
    assert index['json']['routes'] == (site / m['routes']).stat().st_size


def test_routes_stage_failure_still_publishes(fake_builders, tmp_path, monkeypatch, capsys):
    def boom(*a, **k):
        raise MemoryError('out of memory in the routes stage')
    write_lifts(build_tiles.LIFTS)
    monkeypatch.setattr(build_tiles, 'build_routes', boom)
    site = tmp_path / 'site'
    m = build_tiles.main(['--local', str(site), '--skip-basemap', '--work', str(tmp_path / 'work')])
    assert 'routes' not in m and (site / m['tracks']).exists() and (site / 'latest.json').exists()
    err = capsys.readouterr().err
    assert 'routes stage failed, publishing without routes' in err and 'out of memory' in err


def test_routes_stage_without_lifts_is_skipped(fake_builders, tmp_path, capsys):
    site = tmp_path / 'site'
    m = build_tiles.main(['--local', str(site), '--skip-basemap', '--work', str(tmp_path / 'work')])
    assert 'routes' not in m and (site / m['tracks']).exists()
    assert 'warning: routes stage skipped: no lifts.geojson' in capsys.readouterr().err
