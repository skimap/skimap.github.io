import json
from pathlib import Path

import pytest

from tools import build_tiles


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

    def build_basemap(bboxes, cfg, out, dry_run=False):
        out.write_bytes(b'b' * 100)
        calls.append('basemap')
        return out

    def build_hillshade(bboxes, cfg, out):
        out.write_bytes(b'h')
        calls.append('hillshade')
        return out

    def copy_fonts(out_dir):
        f = out_dir / 'assets' / 'fonts' / 'Noto Sans Regular' / '0-255.pbf'
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_bytes(b'g')
        calls.append('fonts')
        return out_dir / 'assets'

    monkeypatch.setattr(build_tiles, 'build_vectors', build_vectors)
    monkeypatch.setattr(build_tiles, 'build_basemap', build_basemap)
    monkeypatch.setattr(build_tiles, 'build_hillshade', build_hillshade)
    monkeypatch.setattr(build_tiles, 'copy_fonts', copy_fonts)
    monkeypatch.setattr(build_tiles, 'project_bboxes', lambda cfg: {'Kaprun': (12.5, 47.1, 12.9, 47.3)})
    return calls


def test_local_skip_basemap(fake_builders, tmp_path):
    site = tmp_path / 'site'
    build_tiles.main(['--local', str(site), '--skip-basemap', '--work', str(tmp_path / 'work')])
    m = json.loads((site / 'latest.json').read_text())
    assert 'basemap' not in m and 'hillshade' not in m
    assert (site / m['tracks']).exists() and (site / m['heat']).exists()
    assert (site / 'assets' / 'fonts' / 'Noto Sans Regular' / '0-255.pbf').exists()
    assert fake_builders == ['vectors', 'fonts']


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
