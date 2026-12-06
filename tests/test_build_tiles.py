import json
from pathlib import Path

import pytest

from tools import build_tiles
from tools.build_basemap import BasemapUnavailable


@pytest.fixture
def fake_builders(monkeypatch):
    calls = []

    def build_vectors(out_dir, renderer, input_dir=None):
        out_dir.mkdir(parents=True, exist_ok=True)
        out = {'tracks': out_dir / 'tracks.pmtiles', 'descents': out_dir / 'descents.json',
               'heat': out_dir / 'heat.pmtiles'}
        for p in out.values():
            p.write_bytes(b'[]')
        calls.append('vectors')
        return out

    def build_basemap(region, detail, cfg, out, dry_run=False):
        if areas.get('unavailable'):
            raise BasemapUnavailable('protomaps_build 20261201 is gone')
        out.write_bytes(b'b' * 100)
        calls.append('basemap')
        return out

    def build_hillshade(detail, cfg, out):
        out.write_bytes(b'h')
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
