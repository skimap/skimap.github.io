import hashlib
import itertools
import json
import os
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path

import numpy as np
import pytest

from pmtiles.tile import Compression, TileType
from pmtiles.writer import Writer

from tools import build_surface as build_surface_module
from tools import build_tiles, undo_build
from tools.stage_cache import StageCache
from tools.status_names import Resort, Thing
from tools.upload_r2 import LocalClient
from tools import build_basemap as basemap_mod
from tools.build_basemap import BasemapUnavailable
from tools.europe_routes import build_eu_routes
from tools.sun_format import write_sun_blocks
from tools.towns import Town
from tests.test_edge_grades import descent
from tests.test_build_surface import SLOPES, _decision, _slope_lifts, _slope_points, _slope_runs, needs_tippecanoe
from tests.test_osm_files import feed  # noqa: F401  (fixture)
from tools import europe
from shapely.geometry import mapping

REAL_STAGES = {name: getattr(build_tiles, name) for name in ('build_surface', 'build_europe')}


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
    monkeypatch.delenv('SKIMAP_OSM_DIR', raising=False)
    monkeypatch.setattr(build_tiles, 'LIFTS', tmp_path / 'no-lifts' / 'lifts.geojson')
    monkeypatch.setattr(build_tiles, 'TRACKED', tmp_path / 'no-areas.json')
    monkeypatch.setattr(build_tiles, 'RUNS', tmp_path / 'no-runs' / 'runs.geojson')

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

    def build_low_basemap(basemap, out, cfg):
        assert basemap.read_bytes()[:7] == b'PMTiles'
        if areas.get('no_low'):
            raise FileNotFoundError('tile-join')
        tiny_archive(out, b'l')
        calls.append('basemaplow')
        return out

    def build_hillshade(detail, cfg, out, known=None):
        tiny_archive(out, b'h')
        areas['known'] = known and known.read_bytes()
        calls.append('hillshade')
        return out

    def copy_fonts(out_dir):
        f = out_dir / 'assets' / 'fonts' / 'Noto Sans Regular' / '0-255.pbf'
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_bytes(b'g')
        calls.append('fonts')
        return out_dir / 'assets'

    def build_surface(points, runs, out_dir, cfg, dem=None, lifts=None, **kw):
        out_dir.mkdir(parents=True, exist_ok=True)
        out = {'surface': out_dir / 'surface.pmtiles', 'segments': out_dir / 'segments.pmtiles',
               'segstats': out_dir / 'segments.json', 'studio': out_dir / 'studio.json'}
        for p in out.values():
            p.write_bytes(b'{}')
        tiny_archive(out['surface'])
        tiny_archive(out['segments'])
        (out_dir / 'drawn_segments.geojsonl').write_text('')
        calls.append('surface')
        return out

    def build_europe(out_dir, segments=None, dem=None, osm_dir=None):
        out_dir.mkdir(parents=True, exist_ok=True)
        out = {'europe': out_dir / 'europe.pmtiles', 'areas': out_dir / 'areas.json'}
        out['areas'].write_text('{"areas":[]}')
        tiny_archive(out['europe'])
        calls.append('europe')
        return out

    def build_eu_sun(areas, runs, out, client, bucket, dem, canopy, budget_s, **kw):
        return write_sun_blocks(out, [])

    builds = itertools.count(1)  # one version per build: real builds are minutes apart
    monkeypatch.setattr(build_tiles, 'make_version', lambda sha: f'20261211-{next(builds):04d}-{sha}')
    monkeypatch.setattr(build_tiles, 'PRIORITY_FILE', tmp_path / 'no-priority.json')
    monkeypatch.setattr(build_tiles, 'AREA_NAMES', tmp_path / 'no-names.json')
    monkeypatch.setattr(build_tiles, 'build_europe', build_europe)
    monkeypatch.setattr(build_tiles, 'build_eu_sun', build_eu_sun)
    monkeypatch.setattr(build_tiles, 'build_eu_hillshade', lambda runs, client, bucket, budget_s, **kw: None)
    monkeypatch.setattr(build_tiles, 'build_vectors', build_vectors)
    monkeypatch.setattr(build_tiles, 'build_surface', build_surface)
    monkeypatch.setattr(build_tiles, 'build_basemap', build_basemap)
    monkeypatch.setattr(build_tiles, 'build_low_basemap', build_low_basemap)
    monkeypatch.setattr(build_tiles, 'build_hillshade', build_hillshade)
    monkeypatch.setattr(build_tiles, 'copy_fonts', copy_fonts)
    monkeypatch.setattr(build_tiles, 'track_areas', lambda heat, cfg: (areas['region'], areas['detail']))

    def probe_build(build):
        return not areas.get('no_list') and build in areas['builds']
    monkeypatch.setattr(basemap_mod, '_probe_build', probe_build)
    monkeypatch.setattr(build_tiles, '_today', lambda: areas['today'])
    # The resort list (frontend/public/map_data.json) is generated by merge.py
    # and gitignored; CI runs the tests before generating it.
    monkeypatch.setattr(build_tiles, 'load_resorts',
                        lambda: {'Kaprun - Kitzsteinhorn/Maiskogel': [47.2031, 12.6865]})
    return calls


# What track_areas returns; tests change it to move the tracks.
areas = {}


@pytest.fixture(autouse=True)
def kaprun():
    areas.clear()
    areas.update(region={(68, 44)}, detail={(2192, 1437)}, builds=['20261203', '20261210'], today=date(2026, 12, 11))


def test_lifts_are_passed_to_the_surface_stage(fake_builders, tmp_path, monkeypatch):
    seen = []
    inner = build_tiles.build_surface
    monkeypatch.setattr(build_tiles, 'build_surface', lambda *a, **k: (seen.append(k.get('lifts', 'missing')), inner(*a, **k))[1])
    build_tiles.main(['--local', str(tmp_path / 's1'), '--skip-basemap', '--work', str(tmp_path / 'w1')])
    assert seen == [None]                                    # no lifts file: none passed
    write_lifts(build_tiles.LIFTS)
    build_tiles.main(['--local', str(tmp_path / 's2'), '--skip-basemap', '--work', str(tmp_path / 'w2')])
    assert seen[1] == build_tiles.LIFTS


def europe_segments(monkeypatch):
    """What each build hands the europe stage as the drawn segments."""
    seen = []
    inner = build_tiles.build_europe
    monkeypatch.setattr(build_tiles, 'build_europe',
                        lambda out_dir, segments=None, **kw: (seen.append(segments), inner(out_dir))[1])
    return seen


def test_the_europe_stage_clips_against_this_builds_drawn_segments(fake_builders, tmp_path, monkeypatch):
    seen = europe_segments(monkeypatch)
    m = build_tiles.main(['--local', str(tmp_path / 'b'), '--work', str(tmp_path / 'w'), '--skip-basemap'])
    assert seen == [tmp_path / 'w' / 'surface' / 'drawn_segments.geojsonl']
    assert fake_builders.index('surface') < fake_builders.index('europe')
    assert not any('drawn' in v for v in m.values() if isinstance(v, str))  # never published


@pytest.mark.parametrize('surface', ['fails', 'empty'])
def test_without_drawn_segments_the_europe_stage_gets_none(fake_builders, tmp_path, monkeypatch, surface):
    stale = tmp_path / 'w' / 'surface' / 'drawn_segments.geojsonl'
    stale.parent.mkdir(parents=True)
    stale.write_text('left by an earlier local build\n')

    def no_surface(*a, **k):
        if surface == 'fails':
            raise MemoryError('out of memory in the surface stage')
        return {}

    monkeypatch.setattr(build_tiles, 'build_surface', no_surface)
    seen = europe_segments(monkeypatch)
    build_tiles.main(['--local', str(tmp_path / 'b'), '--work', str(tmp_path / 'w'), '--skip-basemap'])
    assert seen == [None]


def test_decisions_and_export_time_reach_the_surface_stage(fake_builders, tmp_path, monkeypatch):
    seen = []
    inner = build_tiles.build_surface
    monkeypatch.setattr(build_tiles, 'build_surface', lambda *a, **k: (seen.append(k), inner(*a, **k))[1])
    monkeypatch.setattr(build_tiles, 'EXPORTED_FILE', tmp_path / 'no-export.json')
    build_tiles.main(['--local', str(tmp_path / 's1'), '--skip-basemap', '--work', str(tmp_path / 'w1')])
    assert seen[0]['decisions'] == [] and seen[0]['exported'] is None
    dec = tmp_path / 'decisions.json'
    dec.write_text(json.dumps([{'id': 'a', 'shape': {'type': 'Polygon', 'coordinates': [[[0, 0], [1, 0], [1, 1], [0, 0]]]},
                                'accept': True, 'hide': False, 'run': None, 'signed': None, 'grade': None}]))
    exp = tmp_path / 'exported.json'
    exp.write_text('{"exported": 1700000000, "source": "cached"}')
    monkeypatch.setattr(build_tiles, 'EXPORTED_FILE', exp)
    build_tiles.main(['--local', str(tmp_path / 's2'), '--skip-basemap', '--work', str(tmp_path / 'w2'),
                      '--decisions', str(dec)])
    assert [d.id for d in seen[1]['decisions']] == ['a'] and seen[1]['exported'] == 1700000000


def test_local_skip_basemap(fake_builders, tmp_path):
    site = tmp_path / 'site'
    build_tiles.main(['--local', str(site), '--skip-basemap', '--work', str(tmp_path / 'work')])
    m = json.loads((site / 'latest.json').read_text())
    assert 'basemap' not in m and 'hillshade' not in m
    assert (site / m['tracks']).exists() and (site / m['heat']).exists()
    assert (site / 'assets' / 'fonts' / 'Noto Sans Regular' / '0-255.pbf').exists()
    assert fake_builders == ['vectors', 'surface', 'europe', 'fonts']
    for k in ('surface', 'segments', 'segstats', 'studio'):
        assert (site / m[k]).exists()


def test_basemap_built_then_reused(fake_builders, tmp_path):
    site, work = tmp_path / 'site', tmp_path / 'work'
    build_tiles.main(['--local', str(site), '--work', str(work)])
    assert fake_builders.count('basemap') == 1 and fake_builders.count('hillshade') == 1
    build_tiles.main(['--local', str(site), '--work', str(work)])
    assert fake_builders.count('basemap') == 1
    m = json.loads((site / 'latest.json').read_text())
    assert (site / m['basemap']).exists() and (site / m['hillshade']).exists()


def test_the_far_out_zooms_are_a_small_file_beside_the_basemap(fake_builders, tmp_path):
    site, args = tmp_path / 'site', ['--local', str(tmp_path / 'site'), '--work', str(tmp_path / 'work')]
    first = build_tiles.main(args)
    assert first['basemaplow'] == first['basemap'].replace('basemap.', 'basemaplow.') and (site / first['basemaplow']).exists()
    assert build_tiles.main(args)['basemaplow'] == first['basemaplow'] and fake_builders.count('basemaplow') == 1


def test_a_live_basemap_without_the_small_file_gets_one_and_is_not_cut_again(fake_builders, tmp_path):
    site, args = tmp_path / 'site', ['--local', str(tmp_path / 'site'), '--work', str(tmp_path / 'work')]
    areas['no_low'] = True
    first = build_tiles.main(args)
    assert 'basemaplow' not in first and (site / first['basemap']).exists()
    del areas['no_low']
    second = build_tiles.main(args)
    assert second['basemap'] == first['basemap'] and (site / second['basemaplow']).exists()
    assert fake_builders.count('basemap') == 1 and second == json.loads((site / 'latest.json').read_text())
    assert not list((tmp_path / 'work').rglob('live-*'))


def test_a_new_basemap_without_the_small_file_does_not_keep_the_old_one(fake_builders, tmp_path, monkeypatch, capsys):
    site, args, first = _first_then_moved(tmp_path)
    seen = _publish_then(monkeypatch, site)
    areas['no_low'] = True
    m = build_tiles.main(args)
    assert seen['live']['basemaplow'] == first['basemaplow']
    assert m['basemap'] != first['basemap'] and 'basemaplow' not in m
    assert 'warning: no small basemap file: FileNotFoundError' in capsys.readouterr().err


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


def test_basemaps_stay_as_long_as_a_kept_build_uses_them(fake_builders, tmp_path):
    site, work = tmp_path / 'site', tmp_path / 'work'
    keys = []
    for x in (2192, 2300, 2400):
        areas['detail'] = {(x, 1500)}
        keys.append(build_tiles.main(['--local', str(site), '--work', str(work)])['basemap'].split('/')[1])
    assert _bases(site) == sorted(keys)
    keys.append(build_tiles.main(['--local', str(site), '--work', str(work)])['basemap'].split('/')[1])
    assert _bases(site) == sorted(set(keys[1:]))  # the first build is gone, and its basemap


def fake_eu_routes(monkeypatch):
    """Each build writes one European area file of its own."""
    n = itertools.count(1)

    def build_europe(out_dir, segments=None, dem=None, osm_dir=None):
        out_dir.mkdir(parents=True, exist_ok=True)
        for fn in ('areas.json', 'eu_route_runs.jsonl', 'eu_lifts.jsonl'):
            (out_dir / fn).write_text('{"areas":[]}')
        return {'areas': out_dir / 'areas.json'}

    def build_eu_routes(runs, lifts, speed, skip, out_dir, cache=None, made_by=None):
        h = f'hash{next(n)}'
        out_dir.mkdir(parents=True, exist_ok=True)
        (out_dir / f'{h}.json').write_text('{}')
        (out_dir / 'routes-eu.json').write_text(json.dumps({'format': 1, 'areas': [['a', 0, 0, 1, 1, h]]}))
        return out_dir / 'routes-eu.json', {h: out_dir / f'{h}.json'}

    monkeypatch.setattr(build_tiles, 'build_europe', build_europe)
    monkeypatch.setattr(build_tiles, 'build_eu_routes', build_eu_routes)
    monkeypatch.setattr(build_tiles, '_read_descents', lambda *a: [])
    # a thread for the worker: another process would not see these fakes
    monkeypatch.setattr(build_tiles, 'eu_routes_pool', lambda: ThreadPoolExecutor(1))


def test_route_files_stay_as_long_as_a_kept_build_names_them(fake_builders, tmp_path, monkeypatch):
    fake_eu_routes(monkeypatch)
    site = tmp_path / 'site'
    args = ['--local', str(site), '--skip-basemap', '--work', str(tmp_path / 'work')]
    have = lambda: sorted(p.stem for p in (site / 'routes' / 'eu').iterdir())
    for _ in range(3):
        build_tiles.main(args)
    assert have() == ['hash1', 'hash2', 'hash3']
    build_tiles.main(args)
    assert have() == ['hash2', 'hash3', 'hash4']


def fake_unrecorded(monkeypatch, name=None):
    """A European area with one run, and no recording."""
    def build_europe(out_dir, segments=None, dem=None, osm_dir=None):
        out_dir.mkdir(parents=True, exist_ok=True)
        (out_dir / 'areas.json').write_text(json.dumps({'areas': [{'id': 'a', 'name': name, 'lon': 11.0, 'lat': 47.0}]}))
        run = {'id': 'r', 'name': 'Tal', 'ref': None, 'diff': 'easy', 'area': 'a', 'c': [[11.0, 47.0, 1500], [11.0, 46.99, 1300]]}
        (out_dir / 'eu_route_runs.jsonl').write_text(json.dumps(run) + '\n')
        (out_dir / 'eu_lifts.jsonl').write_text(json.dumps({'name': 'Skilift Halblech', 'areas': ['a']}) + '\n')
        (out_dir / 'eu_all_runs.geojsonl').write_text('')
        return {'areas': out_dir / 'areas.json'}

    fake_eu_routes(monkeypatch)
    monkeypatch.setattr(build_tiles, 'build_europe', build_europe)
    monkeypatch.setattr(build_tiles, 'load_towns', lambda: [])


def test_an_area_nobody_recorded_has_a_card_and_an_address_that_stays(fake_builders, tmp_path, monkeypatch):
    fake_unrecorded(monkeypatch)
    site = tmp_path / 'site'
    args = ['--local', str(site), '--skip-basemap', '--work', str(tmp_path / 'work'), '--cache', str(tmp_path / 'cache')]
    row, = json.loads((site / build_tiles.main(args)['areas']).read_text())['areas']
    assert (row['name'], row['unnamed'], row['slug'], row['runs']) == ('Skilift Halblech', True, 'skilift-halblech', 1)
    assert json.loads((site / 'cards' / 'eu' / f'{row["card"]}.json').read_text())['runs'][0]['name'] == 'Tal'
    fake_unrecorded(monkeypatch, name='Halblech Arena')  # it gets a real name
    again, = json.loads((site / build_tiles.main(args)['areas']).read_text())['areas']
    assert (again['name'], again['slug'], again['card']) == ('Halblech Arena', 'skilift-halblech', row['card'])
    assert 'unnamed' not in again


def test_cards_that_fail_to_upload_are_not_named(fake_builders, tmp_path, monkeypatch, capsys):
    fake_unrecorded(monkeypatch)

    def boom(*a, **k):
        raise OSError('network down')

    monkeypatch.setattr(build_tiles, 'upload_cards', boom)
    site = tmp_path / 'site'
    row, = json.loads((site / build_tiles.main(['--local', str(site), '--skip-basemap', '--work', str(tmp_path / 'work')])['areas']).read_text())['areas']
    assert 'card' not in row and row['slug'] == 'skilift-halblech'


def fake_reported(monkeypatch):
    """fake_unrecorded, whose one run is a slope that LiftRadar reports on."""
    fake_unrecorded(monkeypatch, name='Halblech')
    inner = build_tiles.build_europe

    def build_europe(out_dir, *a, **k):
        files = inner(out_dir, *a, **k)
        (out_dir / 'eu_lift_marks.jsonl').write_text(json.dumps(
            {'id': 'f' * 40, 'name': 'Hornlift', 'ref': None, 'areas': ['a'], 'len': 1000, 'lo': 1300, 'hi': 1500, 'at': [11.0, 47.0]}) + '\n')
        return files

    monkeypatch.setattr(build_tiles, 'build_europe', build_europe)
    monkeypatch.setattr(build_tiles, 'load_names', lambda: [
        Resort('de/halblech', 'Halblech', 47.0, 11.0, '', [Thing('Hornlift', (1000, 1300, 1500), None)], [])])


def test_a_reported_resort_has_a_file_that_ties_its_lifts_to_the_map(fake_builders, tmp_path, monkeypatch):
    fake_reported(monkeypatch)
    site = tmp_path / 'site'
    args = ['--local', str(site), '--skip-basemap', '--work', str(tmp_path / 'work'), '--cache', str(tmp_path / 'cache')]
    for _ in range(2):  # built, then from the cache
        row, = json.loads((site / build_tiles.main(args)['areas']).read_text())['areas']
        doc = json.loads((site / 'status' / f'{row["status"]}.json').read_text())
        assert [(r['key'], r['lifts']) for r in doc['resorts']] == [('de/halblech', {'Hornlift': ['f' * 10]})]
    fake_unrecorded(monkeypatch)  # a build without it: the kept builds still name the file
    build_tiles.main(args)
    assert [p.stem for p in (site / 'status').iterdir()] == [row['status']]


def test_the_file_of_a_recorded_area_says_what_its_page_calls_each_slope(fake_builders, tmp_path, monkeypatch):
    fake_reported(monkeypatch)
    _resort_inputs(tmp_path, monkeypatch)

    def build_resorts(*paths, drawn, given, ids):
        ids.write_text('{"a":{"1 · Blaue":["%s"]}}' % ('e' * 40))
        paths[-1].write_text('{"format":1,"resorts":[]}')
        return paths[-1]
    monkeypatch.setattr(build_tiles, 'build_resorts', build_resorts)
    monkeypatch.setattr(build_tiles, 'build_status', lambda names, runs, lifts, out: write_index(out))

    def write_index(out):
        (out / 'old.json').write_text(json.dumps({'format': 1, 'resorts': [{'key': 'k', 'slopes': {'1': ['e' * 10]}}]}))
        (out / 'index.json').write_text('{"a":"old"}')
        return out / 'index.json'
    site = tmp_path / 'site'
    args = ['--local', str(site), '--skip-basemap', '--work', str(tmp_path / 'work'), '--cache', str(tmp_path / 'cache')]
    for _ in range(2):  # built, then from the cache
        row, = json.loads((site / build_tiles.main(args)['areas']).read_text())['areas']
        assert json.loads((site / 'status' / f'{row["status"]}.json').read_text())['resorts'][0]['runs'] == {'1': ['1 · Blaue']}


def test_a_failed_status_stage_leaves_the_build_without_marks(fake_builders, tmp_path, monkeypatch, capsys):
    fake_reported(monkeypatch)

    def boom(*a, **k):
        raise ValueError('bad list')

    monkeypatch.setattr(build_tiles, 'build_status', boom)
    site = tmp_path / 'site'
    row, = json.loads((site / build_tiles.main(['--local', str(site), '--skip-basemap', '--work', str(tmp_path / 'work')])['areas']).read_text())['areas']
    assert 'status' not in row and 'card' in row
    assert 'status stage failed' in capsys.readouterr().err


def _during_the_build(monkeypatch, act):
    inner = build_tiles.build_surface
    monkeypatch.setattr(build_tiles, 'build_surface', lambda *a, **k: (act(), inner(*a, **k))[1])


def test_an_undo_during_a_build_is_not_published_over(fake_builders, tmp_path, monkeypatch):
    site = tmp_path / 'site'
    args = ['--local', str(site), '--skip-basemap', '--work', str(tmp_path / 'work')]
    build_tiles.main(args)
    second = build_tiles.main(args)
    after_undo = []

    def undo():
        undo_build.main(['--from', second['version'], '--local', str(site)])
        after_undo.append((site / 'latest.json').read_bytes())

    _during_the_build(monkeypatch, undo)
    with pytest.raises(SystemExit) as e:
        build_tiles.main(args)
    assert 'Not published' in str(e.value.code)
    assert (site / 'latest.json').read_bytes() == after_undo[0]


def test_a_build_started_after_an_undo_publishes_and_clears_the_pause(fake_builders, tmp_path):
    site = tmp_path / 'site'
    args = ['--local', str(site), '--skip-basemap', '--work', str(tmp_path / 'work')]
    first = build_tiles.main(args)
    second = build_tiles.main(args)
    undo_build.main(['--from', second['version'], '--local', str(site)])
    third = build_tiles.main(args)
    latest = json.loads((site / 'latest.json').read_text())
    assert latest == third and 'paused' not in latest and latest['previous'] == first['version']


def _tree(root):
    return {p.relative_to(root).as_posix(): p.read_bytes() for p in root.rglob('*') if p.is_file()}


def _paused_site(tmp_path):
    site = tmp_path / 'site'
    args = ['--local', str(site), '--skip-basemap', '--work', str(tmp_path / 'work')]
    build_tiles.main(args)
    second = build_tiles.main(args)
    undo_build.main(['--from', second['version'], '--local', str(site)])
    return site, args


def test_an_automatic_build_does_not_publish_over_a_pause(fake_builders, tmp_path):
    site, args = _paused_site(tmp_path)
    before = _tree(site)
    del fake_builders[:]
    with pytest.raises(SystemExit) as e:
        build_tiles.main([*args, '--automatic'])
    assert 'Not published' in str(e.value.code)
    assert _tree(site) == before and fake_builders == []  # nothing uploaded, nothing built


def test_an_automatic_build_publishes_when_not_paused(fake_builders, tmp_path):
    m = build_tiles.main(['--local', str(tmp_path / 's'), '--skip-basemap', '--automatic',
                          '--work', str(tmp_path / 'w')])
    assert m['version']


def test_an_automatic_build_does_not_publish_over_an_undo_made_while_it_runs(fake_builders, tmp_path, monkeypatch):
    site = tmp_path / 'site'
    args = ['--local', str(site), '--skip-basemap', '--automatic', '--work', str(tmp_path / 'work')]
    build_tiles.main(args)
    second = build_tiles.main(args)
    _during_the_build(monkeypatch, lambda: undo_build.main(['--from', second['version'], '--local', str(site)]))
    with pytest.raises(SystemExit):
        build_tiles.main(args)
    assert 'paused' in json.loads((site / 'latest.json').read_text())


@pytest.mark.parametrize('broken', ['prune', 'prune_area_routes'])
def test_a_failed_prune_does_not_fail_the_run(fake_builders, tmp_path, monkeypatch, capsys, broken):
    fake_eu_routes(monkeypatch)

    def boom(*a, **k):
        raise OSError('network down')

    monkeypatch.setattr(build_tiles, broken, boom)
    site = tmp_path / 'site'
    m = build_tiles.main(['--local', str(site), '--skip-basemap', '--work', str(tmp_path / 'work')])
    assert json.loads((site / 'latest.json').read_text()) == m
    lines = capsys.readouterr().out.splitlines()
    warning, = [line for line in lines if line.startswith('::warning::')]
    assert 'OSError' in warning and 'network down' not in warning  # botocore messages hold the endpoint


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


def offline_rows(site, m):
    """offline.json's areas by id: the row, with the archives' bytes by name in its place."""
    index = json.loads((site / m['offline']).read_text())
    return index, {r[0]: (r[:-1], dict(zip(index['archives'], r[-1], strict=True))) for r in index['areas']}


KAPRUN = 'Kaprun - Kitzsteinhorn/Maiskogel'


def test_offline_index_published(fake_builders, tmp_path):
    site = tmp_path / 'site'
    m = build_tiles.main(['--local', str(site), '--work', str(tmp_path / 'work')])
    index, got = offline_rows(site, m)
    assert m['offline'] == f'v/{m["version"]}/offline.json'
    assert index['format'] == 2
    assert index['json'] == {'descents': 2, 'segstats': 2, 'areas': (site / m['areas']).stat().st_size,
                             'huts': (site / m['huts']).stat().st_size}
    row, sizes = got[KAPRUN]
    assert row[2] == KAPRUN and set(got) == {KAPRUN}
    assert set(sizes) == {'basemap', 'hillshade', 'tracks', 'heat', 'surface', 'segments', 'europe'}


def test_offline_index_lists_the_europe_stages_areas(fake_builders, tmp_path, monkeypatch):
    def build_europe(out_dir, segments=None, dem=None, osm_dir=None):
        out_dir.mkdir(parents=True, exist_ok=True)
        out = {'europe': out_dir / 'europe.pmtiles', 'areas': out_dir / 'areas.json'}
        out['areas'].write_text(json.dumps({'areas': [{'id': '0a', 'name': 'Far', 'lat': 0.0, 'lon': 0.0}]}))
        (out_dir / 'eu_all_runs.geojsonl').write_text('')
        tiny_archive(out['europe'], b'e' * 9)  # tile 0: the whole world
        return out

    monkeypatch.setattr(build_tiles, 'build_europe', build_europe)
    monkeypatch.setattr(build_tiles, 'build_eu_hillshade', lambda runs, client, bucket, budget_s, **kw:
                        (client.put_object(Bucket=bucket, Key='europe/hillshade/v1/8/128/127.png', Body=b'h' * 6),
                         'europe/hillshade/v1/{z}/{x}/{y}.png')[1])
    site = tmp_path / 'site'
    m = build_tiles.main(['--local', str(site), '--work', str(tmp_path / 'work')])
    _, got = offline_rows(site, m)
    row, sizes = got['0a']
    assert row[1] == 'Far' and sizes['europe'] == 9
    assert row[12] == 6  # the shading tile at zoom 8


def test_offline_index_reads_a_reused_basemap_from_the_bucket(fake_builders, tmp_path):
    site, work = tmp_path / 'site', tmp_path / 'work'
    build_tiles.main(['--local', str(site), '--work', str(work)])
    m = build_tiles.main(['--local', str(site), '--work', str(work)])
    assert fake_builders.count('basemap') == 1
    index, got = offline_rows(site, m)
    assert got[KAPRUN][1]['basemap'] == 100 and got[KAPRUN][1]['hillshade'] == 1  # tile 0 holds every box


def test_offline_index_leaves_out_a_route_index_that_failed_to_upload(fake_builders, tmp_path, monkeypatch):
    fake_eu_routes(monkeypatch)

    def boom(*a, **k):
        raise OSError('network down')

    monkeypatch.setattr(build_tiles, 'upload_area_routes', boom)
    site = tmp_path / 'site'
    m = build_tiles.main(['--local', str(site), '--skip-basemap', '--work', str(tmp_path / 'work')])
    assert 'routeseu' not in m
    assert 'routeseu' not in json.loads((site / m['offline']).read_text())['json']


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


def write_runs(path: Path):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({'type': 'FeatureCollection', 'features': [
        {'type': 'Feature', 'properties': {'name': 'Run', 'difficulty': 'easy'},
         'geometry': {'type': 'LineString', 'coordinates': [[12.69, 47.2], [12.70, 47.21]]}}]}))


def fake_routes(monkeypatch, calls):
    def build_routes(points, descents, lifts, runs, profiles, out, heights=None, speed=None):
        calls.append({'profiles': profiles, 'heights': heights, 'runs': runs, 'speed': speed})
        out.write_text(json.dumps({'format': 2, 'nodes': [[12.69, 47.2], [12.7, 47.21]], 'runs': [['Lift', None]],
                                   'edges': [[0, 1, 0, 120, None, 0, 0, 0]], 'geoms': [[[12.69, 47.2], [12.7, 47.21]]]}))
        return out
    monkeypatch.setattr(build_tiles, 'build_routes', build_routes)


def test_build_publishes_routes(fake_builders, tmp_path, monkeypatch, capsys):
    calls = []
    fake_routes(monkeypatch, calls)
    monkeypatch.setattr(build_tiles, 'dem_heights', 'the-dem')
    write_lifts(build_tiles.LIFTS)
    write_runs(build_tiles.RUNS)
    site = tmp_path / 'site'
    m = build_tiles.main(['--local', str(site), '--skip-basemap', '--work', str(tmp_path / 'work')])
    assert m['routes'] == f'v/{m["version"]}/routes.json'
    routes = json.loads((site / m['routes']).read_text())
    assert routes['format'] == 2 and len(routes['edges']) == 1
    assert calls[0]['heights'] == 'the-dem' and calls[0]['runs'] == build_tiles.RUNS
    assert calls[0]['profiles'] is None  # the fake surface stage writes no run_profiles.json
    assert re.search(r'routes\.json: \d+ bytes \(\d+ gzipped\)', capsys.readouterr().out)
    index = json.loads((site / m['offline']).read_text())
    assert index['json']['routes'] == (site / m['routes']).stat().st_size


def test_routes_without_dem_gets_no_heights(fake_builders, tmp_path, monkeypatch):
    calls = []
    fake_routes(monkeypatch, calls)
    write_lifts(build_tiles.LIFTS)
    write_runs(build_tiles.RUNS)
    build_tiles.main(['--local', str(tmp_path / 'site'), '--skip-basemap', '--no-dem', '--work', str(tmp_path / 'work')])
    assert calls[0]['heights'] is None


def test_routes_stage_failure_still_publishes(fake_builders, tmp_path, monkeypatch, capsys):
    def boom(*a, **k):
        raise MemoryError('out of memory in the routes stage')
    write_lifts(build_tiles.LIFTS)
    write_runs(build_tiles.RUNS)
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


def fake_sun(monkeypatch, calls):
    def build_sun(routes, resorts, out, dem, canopy=None, client=None, bucket=None):
        calls.append({'routes': routes, 'dem': dem, 'canopy': canopy, 'client': client, 'bucket': bucket})
        return write_sun_blocks(out, [({'name': 'Kaprun - Kitzsteinhorn/Maiskogel'}, b'block')])
    monkeypatch.setattr(build_tiles, 'build_sun', build_sun)


def test_sun_stage_adds_manifest_key(fake_builders, tmp_path, monkeypatch, capsys):
    calls = []
    fake_routes(monkeypatch, [])
    fake_sun(monkeypatch, calls)
    write_lifts(build_tiles.LIFTS)
    write_runs(build_tiles.RUNS)
    site = tmp_path / 'site'
    m = build_tiles.main(['--local', str(site), '--skip-basemap', '--work', str(tmp_path / 'work')])
    assert m['sun'] == f'v/{m["version"]}/sun.bin'
    assert (site / m['sun']).read_bytes().endswith(b'block')
    row, = json.loads((site / m['offline']).read_text())['areas']
    assert row[9:12] == [1, 'Kaprun - Kitzsteinhorn/Maiskogel', (site / m['sun']).stat().st_size]
    assert calls[0]['routes'].name == 'routes.json' and calls[0]['canopy'] is build_tiles.eth_canopy_heights
    assert re.search(r'sun\.bin: \d+ bytes', capsys.readouterr().out)


def test_sun_stage_failure_publishes_without_sun(fake_builders, tmp_path, monkeypatch, capsys):
    def boom(*a, **k):
        raise MemoryError('out of memory in the sun stage')
    fake_routes(monkeypatch, [])
    monkeypatch.setattr(build_tiles, 'build_sun', boom)
    write_lifts(build_tiles.LIFTS)
    write_runs(build_tiles.RUNS)
    site = tmp_path / 'site'
    m = build_tiles.main(['--local', str(site), '--skip-basemap', '--work', str(tmp_path / 'work')])
    assert 'sun' not in m and 'routes' in m and (site / m['tracks']).exists() and (site / 'latest.json').exists()
    err = capsys.readouterr().err
    assert 'sun stage failed, publishing without sun' in err and 'out of memory' in err


def test_no_dem_skips_the_sun_stage(fake_builders, tmp_path, monkeypatch, capsys):
    calls = []
    fake_routes(monkeypatch, [])
    fake_sun(monkeypatch, calls)
    write_lifts(build_tiles.LIFTS)
    write_runs(build_tiles.RUNS)
    m = build_tiles.main(['--local', str(tmp_path / 'site'), '--skip-basemap', '--no-dem',
                          '--work', str(tmp_path / 'work')])
    assert 'sun' not in m and calls == []
    assert 'sun stage skipped' in capsys.readouterr().out


def test_latest_basemap_is_cut_from_the_newest_build_and_kept_while_young(fake_builders, tmp_path):
    site, work = tmp_path / 'site', tmp_path / 'work'
    k1 = build_tiles.main(['--local', str(site), '--work', str(work)])['basemap'].split('/')[1]
    assert k1.endswith('-20261210')
    areas.update(builds=['20261210', '20261219'], today=date(2026, 12, 20))
    k2 = build_tiles.main(['--local', str(site), '--work', str(work)])['basemap'].split('/')[1]
    assert k2 == k1 and fake_builders.count('basemap') == 1


def test_an_old_basemap_is_cut_again_from_the_newest_build(fake_builders, tmp_path):
    site, work = tmp_path / 'site', tmp_path / 'work'
    k1 = build_tiles.main(['--local', str(site), '--work', str(work)])['basemap'].split('/')[1]
    areas.update(builds=['20270315'], today=date(2027, 3, 20))
    m = build_tiles.main(['--local', str(site), '--work', str(work)])
    k2 = m['basemap'].split('/')[1]
    assert k2.endswith('-20270315') and k2.split('-')[0] == k1.split('-')[0]
    assert fake_builders.count('basemap') == 2 and (site / m['hillshade']).exists()


def test_new_tracks_take_the_newest_build(fake_builders, tmp_path):
    site, work = tmp_path / 'site', tmp_path / 'work'
    build_tiles.main(['--local', str(site), '--work', str(work)])
    areas.update(detail={(2192, 1437), (2300, 1500)}, builds=['20261212'], today=date(2026, 12, 12))
    k2 = build_tiles.main(['--local', str(site), '--work', str(work)])['basemap'].split('/')[1]
    assert k2.endswith('-20261212') and fake_builders.count('basemap') == 2


def test_no_reachable_daily_build_keeps_the_previous_basemap(fake_builders, tmp_path, capsys):
    site, work = tmp_path / 'site', tmp_path / 'work'
    first = build_tiles.main(['--local', str(site), '--work', str(work)])
    areas.update(detail={(2192, 1437), (2300, 1500)}, no_list=True)
    second = build_tiles.main(['--local', str(site), '--work', str(work)])
    assert second['basemap'] == first['basemap'] and second['hillshade'] == first['hillshade']
    assert fake_builders.count('basemap') == 1
    assert 'no Protomaps daily build' in capsys.readouterr().err


def test_europe_runs_and_areas_are_published(fake_builders, tmp_path):
    site = tmp_path / 'site'
    m = build_tiles.main(['--local', str(site), '--skip-basemap', '--work', str(tmp_path / 'work')])
    assert m['europe'].endswith('/europe.pmtiles') and m['areas'].endswith('/areas.json')
    assert (site / m['europe']).exists() and (site / m['areas']).exists()


def test_europe_stage_failure_still_publishes(fake_builders, tmp_path, monkeypatch, capsys):
    def boom(*a, **k):
        raise OSError('OpenSkiData is down')
    monkeypatch.setattr(build_tiles, 'build_europe', boom)
    site = tmp_path / 'site'
    m = build_tiles.main(['--local', str(site), '--skip-basemap', '--work', str(tmp_path / 'work')])
    assert not {'europe', 'areas'} & set(m) and (site / m['tracks']).exists()
    out = capsys.readouterr()
    assert 'europe stage failed' in (out.out + out.err)


def test_europe_sun_published(fake_builders, tmp_path, monkeypatch):
    seen = []
    monkeypatch.setattr(build_tiles, 'build_eu_sun', lambda areas, runs, out, client, bucket, dem, canopy, budget_s, **kw:
                        (seen.append((areas, runs.name, dem, canopy, budget_s)), write_sun_blocks(out, []))[1])
    site = tmp_path / 'site'
    m = build_tiles.main(['--local', str(site), '--skip-basemap', '--work', str(tmp_path / 'work')])
    assert m['suneu'].endswith('/sun-eu.bin') and (site / m['suneu']).read_bytes().startswith(b'SKSN')
    assert seen == [([], 'eu_all_runs.geojsonl', build_tiles.dem_heights, build_tiles.eth_canopy_heights,
                     build_tiles.load_config()['eu_sun_minutes'] * 60)]


def test_europe_sun_skipped_without_dem_or_bucket(fake_builders, tmp_path, monkeypatch):
    monkeypatch.setattr(build_tiles, 'build_eu_sun', lambda *a, **k: pytest.fail('must not run'))
    m = build_tiles.main(['--local', str(tmp_path / 's'), '--skip-basemap', '--no-dem', '--work', str(tmp_path / 'w')])
    assert 'suneu' not in m
    assert build_tiles.main(['--dry-run', '--skip-basemap', '--work', str(tmp_path / 'w2')]) is None


def test_europe_sun_failure_still_publishes(fake_builders, tmp_path, monkeypatch, capsys):
    def boom(*a, **k):
        raise RuntimeError('canopy server down')
    monkeypatch.setattr(build_tiles, 'build_eu_sun', boom)
    m = build_tiles.main(['--local', str(tmp_path / 's'), '--skip-basemap', '--work', str(tmp_path / 'w')])
    assert 'suneu' not in m and 'europe' in m
    assert 'europe sun stage failed' in capsys.readouterr().err


def test_europe_hillshade_template_in_manifest(fake_builders, tmp_path, monkeypatch):
    seen = []
    monkeypatch.setattr(build_tiles, 'build_eu_hillshade', lambda runs, client, bucket, budget_s, skip, skip_zoom, **kw:
                        (seen.append((runs.name, budget_s, skip, skip_zoom)), 'europe/hillshade/v1/{z}/{x}/{y}.png')[1])
    m = build_tiles.main(['--local', str(tmp_path / 's'), '--work', str(tmp_path / 'w')])
    assert m['euhillshade'] == 'europe/hillshade/v1/{z}/{x}/{y}.png'
    cfg = build_tiles.load_config()
    assert seen == [('eu_all_runs.geojsonl', cfg['eu_hillshade_minutes'] * 60, areas['detail'], cfg['detail_zoom'])]


def test_europe_gets_the_dem_unless_no_dem(fake_builders, tmp_path, monkeypatch):
    seen = []
    inner = build_tiles.build_europe
    monkeypatch.setattr(build_tiles, 'build_europe', lambda out, **kw: (seen.append(kw['dem']), inner(out, **kw))[1])
    build_tiles.main(['--local', str(tmp_path / 's'), '--skip-basemap', '--work', str(tmp_path / 'w')])
    build_tiles.main(['--local', str(tmp_path / 's2'), '--skip-basemap', '--no-dem', '--work', str(tmp_path / 'w2')])
    assert seen == [build_tiles.dem_heights, None]


def test_europe_hillshade_skipped_with_skip_basemap_or_no_dem(fake_builders, tmp_path, monkeypatch):
    monkeypatch.setattr(build_tiles, 'build_eu_hillshade', lambda *a, **k: pytest.fail('must not run'))
    for flag in ('--skip-basemap', '--no-dem'):
        m = build_tiles.main(['--local', str(tmp_path / flag), flag, '--work', str(tmp_path / ('w' + flag))])
        assert 'euhillshade' not in m


def test_europe_hillshade_failure_still_publishes(fake_builders, tmp_path, monkeypatch, capsys):
    def boom(*a, **k):
        raise OSError('DEM bucket unreachable')
    monkeypatch.setattr(build_tiles, 'build_eu_hillshade', boom)
    m = build_tiles.main(['--local', str(tmp_path / 's'), '--work', str(tmp_path / 'w')])
    assert 'euhillshade' not in m and 'europe' in m
    assert 'europe hillshade stage failed' in capsys.readouterr().err


def _spy_stages(monkeypatch):
    seen = {}

    def sun(areas, runs, out, client, bucket, dem, canopy, budget_s, **kw):
        seen['sun'] = kw
        kw['progress']['sun'] = {'A': 'done', 'B': 'failed'}
        return write_sun_blocks(out, [])

    def shade(runs, client, bucket, budget_s, **kw):
        seen['shade'] = kw
        kw['progress']['shade'] = ['A']
        return None
    monkeypatch.setattr(build_tiles, 'build_eu_sun', sun)
    monkeypatch.setattr(build_tiles, 'build_eu_hillshade', shade)
    return seen


def test_priority_list_and_progress_reach_both_stages_and_status_is_published(fake_builders, tmp_path, monkeypatch):
    pri = tmp_path / 'priority.json'
    pri.write_text('["B", "A"]')
    monkeypatch.setattr(build_tiles, 'PRIORITY_FILE', pri)
    seen = _spy_stages(monkeypatch)
    site = tmp_path / 'site'
    m = build_tiles.main(['--local', str(site), '--work', str(tmp_path / 'w')])
    assert seen['sun']['priority'] == ['B', 'A'] and seen['shade']['priority'] == ['B', 'A']
    assert seen['sun']['progress'] is seen['shade']['progress']
    assert m['eustatus'].endswith('/europe-status.json')
    status = json.loads((site / m['eustatus']).read_text())
    assert status['sun'] == {'done': ['A'], 'failed': ['B']} and status['shade'] == ['A']


@pytest.mark.parametrize('content', [None, '', '{broken', '{"a": 1}', '[]'])
def test_missing_or_bad_priority_file_behaves_as_before(fake_builders, tmp_path, monkeypatch, content):
    pri = tmp_path / 'priority.json'
    if content is not None:
        pri.write_text(content)
    monkeypatch.setattr(build_tiles, 'PRIORITY_FILE', pri)
    seen = _spy_stages(monkeypatch)
    m = build_tiles.main(['--local', str(tmp_path / 's'), '--work', str(tmp_path / 'w')])
    assert seen['sun']['priority'] == [] and seen['shade']['priority'] == []
    assert 'suneu' in m and 'tracks' in m


def test_no_status_without_dem_or_when_nothing_was_recorded(fake_builders, tmp_path, monkeypatch):
    seen = _spy_stages(monkeypatch)
    m = build_tiles.main(['--local', str(tmp_path / 's'), '--no-dem', '--work', str(tmp_path / 'w')])
    assert 'eustatus' not in m and not seen
    monkeypatch.setattr(build_tiles, 'build_eu_sun', lambda *a, **k: (a[2].write_bytes(b'x'), a[2])[1])
    monkeypatch.setattr(build_tiles, 'build_eu_hillshade', lambda *a, **k: None)
    m = build_tiles.main(['--local', str(tmp_path / 's2'), '--work', str(tmp_path / 'w2')])
    assert 'eustatus' not in m


def test_dry_run_writes_no_status(fake_builders, tmp_path):
    assert build_tiles.main(['--dry-run', '--skip-basemap', '--work', str(tmp_path / 'w')]) is None
    assert not (tmp_path / 'w' / 'europe' / 'europe-status.json').exists()


def _eu_inputs(monkeypatch, run_x=300):
    """The fake europe stage also writes the route inputs: runs in areas A and T, one lift in A."""
    inner = build_tiles.build_europe

    def build_europe(out_dir, segments=None, dem=None, osm_dir=None):
        out = inner(out_dir, segments, dem)
        (out_dir / 'eu_route_runs.jsonl').write_text('\n'.join(json.dumps(
            {'id': i, 'name': None, 'ref': None, 'diff': 'easy', 'area': a,
             'c': [[12.69, 47.2 + x / 1000, 2000], [12.70, 47.19 + x / 1000, 1900]]})
            for i, a, x in (('r1', 'A', 0), ('r2', 'T', run_x))) + '\n')
        (out_dir / 'eu_lifts.jsonl').write_text(json.dumps(
            {'id': 'l1', 'name': 'Lift', 'type': 'chair_lift', 'areas': ['A'],
             'c': [[12.69, 47.19], [12.70, 47.2]]}) + '\n')
        return out
    monkeypatch.setattr(build_tiles, 'build_europe', build_europe)


def _eu_keys(site):
    return sorted(p.stem for p in (site / 'routes' / 'eu').glob('*.json'))


def test_area_route_files_are_built_uploaded_and_listed(fake_builders, tmp_path, monkeypatch):
    _eu_inputs(monkeypatch)
    write_runs(build_tiles.RUNS)  # its run has no area: no area is tracked
    site = tmp_path / 'site'
    m = build_tiles.main(['--local', str(site), '--skip-basemap', '--work', str(tmp_path / 'work')])
    assert m['routeseu'] == f'v/{m["version"]}/routes-eu.json'
    index = json.loads((site / m['routeseu']).read_text())
    assert [r[0] for r in index['areas']] == ['A', 'T'] and _eu_keys(site) == sorted(r[5] for r in index['areas'])
    assert json.loads((site / f'routes/eu/{index["areas"][0][5]}.json').read_text())['format'] == 2


def test_tracked_areas_get_no_area_file(fake_builders, tmp_path, monkeypatch):
    _eu_inputs(monkeypatch)
    build_tiles.RUNS.parent.mkdir(parents=True)
    build_tiles.RUNS.write_text(json.dumps({'type': 'FeatureCollection', 'features': [
        {'type': 'Feature', 'properties': {'id': 'x', 'area': 'T'},
         'geometry': {'type': 'LineString', 'coordinates': [[12.69, 47.2], [12.70, 47.21]]}}]}))
    m = build_tiles.main(['--local', str(tmp_path / 'site'), '--skip-basemap', '--work', str(tmp_path / 'work')])
    assert [r[0] for r in json.loads((tmp_path / 'site' / m['routeseu']).read_text())['areas']] == ['A']


def test_route_files_of_an_earlier_index_stay_until_its_build_is_pruned(fake_builders, tmp_path, monkeypatch):
    site = tmp_path / 'site'
    argv = ['--local', str(site), '--skip-basemap', '--work', str(tmp_path / 'work')]
    _eu_inputs(monkeypatch, run_x=300)
    first = json.loads((site / build_tiles.main(argv)['routeseu']).read_text())
    client = LocalClient(site)
    client.put_object(Bucket='local', Key='routes/eu/0000000000000000.json', Body=b'{}')
    _eu_inputs(monkeypatch, run_x=500)  # area T changes: a new file for it
    second = json.loads((site / build_tiles.main(argv)['routeseu']).read_text())
    old_t, new_t = first['areas'][1][5], second['areas'][1][5]
    assert old_t != new_t and first['areas'][0][5] == second['areas'][0][5]
    keys = _eu_keys(site)
    assert old_t in keys and new_t in keys and '0000000000000000' not in keys
    for _ in range(2):  # the first build stays one more publish, then goes, and its own file with it
        assert old_t in _eu_keys(site)
        _eu_inputs(monkeypatch, run_x=500)
        build_tiles.main(argv)
    assert old_t not in _eu_keys(site) and new_t in _eu_keys(site)


def test_only_missing_area_files_are_uploaded(fake_builders, tmp_path, monkeypatch):
    site = tmp_path / 'site'
    argv = ['--local', str(site), '--skip-basemap', '--work', str(tmp_path / 'work')]
    _eu_inputs(monkeypatch)
    build_tiles.main(argv)
    uploads = []
    orig = LocalClient.upload_file
    monkeypatch.setattr(LocalClient, 'upload_file', lambda self, Filename, Bucket, Key, ExtraArgs=None:
                        (uploads.append(Key), orig(self, Filename, Bucket, Key, ExtraArgs))[1])
    build_tiles.main(argv)
    assert not [k for k in uploads if k.startswith('routes/eu/')]


def test_europe_routes_stage_failure_still_publishes(fake_builders, tmp_path, monkeypatch, capsys):
    _eu_inputs(monkeypatch)
    inner = build_tiles.build_europe

    def half_written(out_dir, segments=None, dem=None, osm_dir=None):
        out = inner(out_dir, segments, dem)
        (out_dir / 'eu_route_runs.jsonl').write_text('{"id": "r1", ')  # fails in the worker process
        return out

    monkeypatch.setattr(build_tiles, 'build_europe', half_written)
    m = build_tiles.main(['--local', str(tmp_path / 'site'), '--skip-basemap', '--work', str(tmp_path / 'work')])
    assert 'routeseu' not in m and 'europe' in m and (tmp_path / 'site' / m['tracks']).exists()
    err = capsys.readouterr().err
    assert 'europe routes stage failed, publishing without routeseu: JSONDecodeError' in err


def test_europe_routes_worker_is_another_process():
    with build_tiles.eu_routes_pool() as pool:
        assert pool.submit(os.getpid).result() != os.getpid()


def test_europe_routes_from_the_worker_are_those_of_a_run_in_a_row(fake_builders, tmp_path, monkeypatch):
    _eu_inputs(monkeypatch)
    work, site = tmp_path / 'work', tmp_path / 'site'
    m = build_tiles.main(['--local', str(site), '--skip-basemap', '--work', str(work)])
    speed = build_tiles.table_speed(json.loads((work / 'speed.json').read_text()))
    index, files = build_eu_routes(work / 'europe' / 'eu_route_runs.jsonl', work / 'europe' / 'eu_lifts.jsonl',
                                   speed, set(), tmp_path / 'in-a-row')
    assert (site / m['routeseu']).read_bytes() == index.read_bytes()
    assert _eu_keys(site) == sorted(files)
    assert all((site / 'routes' / 'eu' / f'{h}.json').read_bytes() == p.read_bytes() for h, p in files.items())


def test_europe_routes_are_built_beside_the_routes_and_sun_stages(fake_builders, tmp_path, monkeypatch, capsys):
    fake_eu_routes(monkeypatch)
    inner, routes_started, sun_done = build_tiles.build_eu_routes, threading.Event(), threading.Event()

    def build_eu_routes(*a):
        assert routes_started.wait(20), 'the routes stage did not start beside it'
        assert sun_done.wait(20), 'the sun stage did not run beside it'
        return inner(*a)

    calls = []
    fake_routes(monkeypatch, calls)
    fake_sun(monkeypatch, [])
    routes, sun = build_tiles.build_routes, build_tiles.build_sun
    monkeypatch.setattr(build_tiles, 'build_routes', lambda *a, **k: (routes_started.set(), routes(*a, **k))[1])
    monkeypatch.setattr(build_tiles, 'build_sun', lambda *a, **k: (sun(*a, **k), sun_done.set())[0])
    monkeypatch.setattr(build_tiles, 'build_eu_routes', build_eu_routes)
    write_lifts(build_tiles.LIFTS)
    write_runs(build_tiles.RUNS)
    m = build_tiles.main(['--local', str(tmp_path / 'site'), '--skip-basemap', '--work', str(tmp_path / 'work')])
    assert {'routes', 'sun', 'routeseu'} <= set(m)
    out = capsys.readouterr().out
    for name in ('routes', 'sun', 'eu routes'):
        assert re.search(rf'^stage {name}: \d+\.\ds$', out, re.M), name


def test_europe_routes_upload_failure_publishes_without_the_index(fake_builders, tmp_path, monkeypatch, capsys):
    _eu_inputs(monkeypatch)
    monkeypatch.setattr(build_tiles, 'upload_area_routes', lambda *a, **k: (_ for _ in ()).throw(OSError('down')))
    m = build_tiles.main(['--local', str(tmp_path / 'site'), '--skip-basemap', '--work', str(tmp_path / 'work')])
    assert 'routeseu' not in m and 'tracks' in m
    assert 'europe routes upload failed' in capsys.readouterr().err


def test_no_route_inputs_no_europe_routes(fake_builders, tmp_path):
    m = build_tiles.main(['--local', str(tmp_path / 'site'), '--skip-basemap', '--work', str(tmp_path / 'work')])
    assert 'routeseu' not in m and not (tmp_path / 'site' / 'routes').exists()


def test_dry_run_builds_area_files_but_uploads_nothing(fake_builders, tmp_path, monkeypatch):
    _eu_inputs(monkeypatch)
    assert build_tiles.main(['--dry-run', '--skip-basemap', '--work', str(tmp_path / 'work')]) is None
    assert (tmp_path / 'work' / 'routes-eu' / 'routes-eu.json').exists()


def test_stage_times_are_printed(fake_builders, tmp_path, capsys):
    build_tiles.main(['--local', str(tmp_path / 'site'), '--work', str(tmp_path / 'work')])
    out = capsys.readouterr().out
    for name in ('tracks', 'europe', 'eu sun', 'eu hillshade', 'surface', 'basemap', 'publish'):
        assert re.search(rf'^stage {name}: \d+\.\ds$', out, re.M), name


def test_stage_time_is_printed_when_the_stage_raises(fake_builders, tmp_path, monkeypatch, capsys):
    def boom(*a, **k):
        raise RuntimeError('nope')
    monkeypatch.setattr(build_tiles, 'build_surface', boom)
    build_tiles.main(['--local', str(tmp_path / 'site'), '--skip-basemap', '--work', str(tmp_path / 'work')])
    cap = capsys.readouterr()
    assert re.search(r'^stage surface: \d+\.\ds$', cap.out, re.M)
    assert 'warning: surface stage failed' in cap.err


def test_eu_minutes_overrides_both_budgets(fake_builders, tmp_path, monkeypatch):
    seen = {}
    monkeypatch.setattr(build_tiles, 'build_eu_sun',
                        lambda areas, runs, out, client, bucket, dem, canopy, budget_s, **kw:
                        (seen.__setitem__('sun', budget_s), write_sun_blocks(out, []))[1])
    monkeypatch.setattr(build_tiles, 'build_eu_hillshade',
                        lambda runs, client, bucket, budget_s, **kw: seen.__setitem__('shade', budget_s))
    build_tiles.main(['--local', str(tmp_path / 's1'), '--work', str(tmp_path / 'w1')])
    cfg = build_tiles.load_config()
    assert seen == {'sun': cfg['eu_sun_minutes'] * 60, 'shade': cfg['eu_hillshade_minutes'] * 60}
    build_tiles.main(['--local', str(tmp_path / 's2'), '--work', str(tmp_path / 'w2'), '--eu-minutes', '0.5'])
    assert seen == {'sun': 30.0, 'shade': 30.0}
    build_tiles.main(['--local', str(tmp_path / 's3'), '--work', str(tmp_path / 'w3'), '--eu-minutes', '0'])
    assert seen == {'sun': 0.0, 'shade': 0.0}


@pytest.mark.parametrize('bad', ['-1', 'nan', 'inf'])
def test_eu_minutes_must_be_a_finite_budget(bad, tmp_path, capsys):
    # nan would never reach the budget and build without one; a negative value is a typo
    with pytest.raises(SystemExit):
        build_tiles.main(['--local', str(tmp_path / 's'), '--work', str(tmp_path / 'w'), '--eu-minutes', bad])
    assert '--eu-minutes' in capsys.readouterr().err


def test_jobs_reaches_the_surface_stage_and_must_be_positive(fake_builders, tmp_path, monkeypatch, capsys):
    seen = []
    inner = build_tiles.build_surface
    monkeypatch.setattr(build_tiles, 'build_surface', lambda *a, **k: (seen.append(k.get('jobs', 'missing')), inner(*a, **k))[1])
    build_tiles.main(['--local', str(tmp_path / 's1'), '--skip-basemap', '--work', str(tmp_path / 'w1')])
    build_tiles.main(['--local', str(tmp_path / 's2'), '--skip-basemap', '--work', str(tmp_path / 'w2'), '--jobs', '3'])
    assert seen == [None, 3]
    with pytest.raises(SystemExit):
        build_tiles.main(['--local', str(tmp_path / 's3'), '--work', str(tmp_path / 'w3'), '--jobs', '0'])
    assert '--jobs' in capsys.readouterr().err


def _surface_with(monkeypatch, segments):
    """The surface stage writes these {segment id: length in metres}, all at Kaprun."""
    inner = build_tiles.build_surface

    def build_surface(*a, **k):
        out = inner(*a, **k)
        out['segstats'].write_text(json.dumps({s: {'len': n, 'c': [12.69, 47.2], 'd': [1]}
                                               for s, n in segments.items()}))
        out['studio'].write_text(json.dumps({'segments': {s: {'resort': 'Kaprun', 'hidden': False}
                                                          for s in segments}}))
        return out
    monkeypatch.setattr(build_tiles, 'build_surface', build_surface)


def test_a_build_that_loses_slopes_is_stopped_unless_accepted(fake_builders, tmp_path, monkeypatch, capsys):
    site = tmp_path / 'site'
    args = ['--local', str(site), '--skip-basemap', '--work', str(tmp_path / 'w')]
    original = build_tiles.build_surface
    _surface_with(monkeypatch, {'a': 900})
    build_tiles.main(args)  # the first publish into an empty folder passes
    before, latest = _tree(site), (site / 'latest.json').read_bytes()
    monkeypatch.setattr(build_tiles, 'build_surface', original)
    with pytest.raises(SystemExit) as e:
        build_tiles.main(args)
    assert 'Not published' in str(e.value) and 'Kaprun' in capsys.readouterr().out
    assert (site / 'latest.json').read_bytes() == latest and _tree(site) == before
    build_tiles.main(args + ['--accept-changes', 'the season was binned'])
    assert (site / 'latest.json').read_bytes() != latest
    assert 'the season was binned' in capsys.readouterr().out


def test_removed_tracks_are_not_a_loss(fake_builders, tmp_path, monkeypatch):
    site = tmp_path / 'site'
    args = ['--local', str(site), '--skip-basemap', '--work', str(tmp_path / 'w')]
    vectors = build_tiles.build_vectors

    def with_descent(*a, **k):
        out = vectors(*a, **k)
        out['descents'].write_text('[{"id": 1, "file": "binned.gpx"}]')
        return out
    monkeypatch.setattr(build_tiles, 'build_vectors', with_descent)
    original = build_tiles.build_surface
    _surface_with(monkeypatch, {'a': 900})
    build_tiles.main(args)
    monkeypatch.setattr(build_tiles, 'build_surface', original)
    monkeypatch.setattr(build_tiles, 'build_vectors', vectors)
    removed = tmp_path / 'removed.json'
    removed.write_text('["binned"]')
    build_tiles.main(args + ['--removed', str(removed)])


SECRET_URL = 'https://secret-account.r2.cloudflarestorage.com refused'


def _refuse(*a, **kw):
    raise ConnectionError(SECRET_URL)


@pytest.mark.parametrize('broken, args, message', [
    ('r2_client', [], 'Not published: could not read the live map from the bucket (ConnectionError).'),
    ('read_manifest', ['--local'], 'Not published: could not read the live map from the bucket (ConnectionError).'),
    ('_exists', ['--local'], 'Not published: could not read the bucket (ConnectionError).'),
    ('publish', ['--local', '--skip-basemap'], 'Not published: could not publish to the bucket (ConnectionError).'),
])
def test_a_bucket_failure_is_told_without_naming_the_bucket(fake_builders, tmp_path, monkeypatch, broken, args, message):
    monkeypatch.setattr(build_tiles, broken, _refuse)
    if args[:1] == ['--local']:
        args = ['--local', str(tmp_path / 'site'), *args[1:]]
    with pytest.raises(SystemExit) as e:
        build_tiles.main([*args, '--work', str(tmp_path / 'work')])
    assert str(e.value) == message
    assert e.value.__suppress_context__  # no traceback with the endpoint in it


def europe_with_one_area(monkeypatch):
    """A europe stage writing one area with a run and a lift, for the real European route stage."""
    def build_europe(out_dir, segments=None, dem=None, osm_dir=None):
        out_dir.mkdir(parents=True, exist_ok=True)
        (out_dir / 'areas.json').write_text('{"areas":[]}')
        run = {'id': 'r', 'name': 'Run', 'ref': None, 'diff': 'easy', 'area': 'a',
               'c': [[13.0, 47.01, 1500], [13.0, 47.0, 1400]]}
        lift = {'id': 'l', 'name': 'Lift', 'type': 'chair_lift', 'areas': ['a'], 'c': [[13.0, 47.0], [13.0, 47.01]]}
        (out_dir / 'eu_route_runs.jsonl').write_text(json.dumps(run))
        (out_dir / 'eu_lifts.jsonl').write_text(json.dumps(lift))
        return {'areas': out_dir / 'areas.json'}

    monkeypatch.setattr(build_tiles, 'build_europe', build_europe)


def recorded_speeds(monkeypatch, factor):
    """The descents the speed model is fitted to, `factor` times as fast as the usual ones."""
    found = descent(10, 8 * factor[0], 40) + descent(30, 12 * factor[0], 40)
    monkeypatch.setattr(build_tiles, '_read_descents', lambda *a: found)


def test_route_files_keep_still_while_the_speeds_barely_move(fake_builders, tmp_path, monkeypatch):
    europe_with_one_area(monkeypatch)
    write_lifts(build_tiles.LIFTS)
    write_runs(build_tiles.RUNS)
    calls = []
    fake_routes(monkeypatch, calls)
    fake_sun(monkeypatch, [])
    site, factor = tmp_path / 'site', [1.0]
    args = ['--local', str(site), '--skip-basemap', '--work', str(tmp_path / 'work')]

    def build():
        recorded_speeds(monkeypatch, factor)
        m = build_tiles.main(args)
        return (site / m['speed']).read_bytes(), json.loads((site / m['routeseu']).read_text())['areas']

    speed, areas_ = build()
    assert json.loads(speed)['overall'] > 8 and areas_
    factor[0] = 1.02
    assert build() == (speed, areas_)
    assert calls[1]['speed'](10) == calls[0]['speed'](10) == 8.0  # both route stages get the stilled model
    factor[0] = 1.2
    moved_speed, moved_areas = build()
    assert moved_speed != speed and moved_areas != areas_
    assert calls[2]['speed'](10) == 9.6


def test_an_unreadable_published_speed_file_only_warns(fake_builders, tmp_path, capsys):
    site = tmp_path / 'site'
    args = ['--local', str(site), '--skip-basemap', '--work', str(tmp_path / 'work')]
    m = build_tiles.main(args)
    (site / m['speed']).write_text('not json')
    capsys.readouterr()
    build_tiles.main(args)
    assert json.loads((tmp_path / 'work' / 'speed.json').read_text())['format'] == 1
    assert 'published speed table not read' in capsys.readouterr().err


def test_a_speed_model_that_cannot_be_fitted_leaves_each_stage_its_own(fake_builders, tmp_path, monkeypatch, capsys):
    europe_with_one_area(monkeypatch)
    write_lifts(build_tiles.LIFTS)
    write_runs(build_tiles.RUNS)
    calls = []
    fake_routes(monkeypatch, calls)
    fake_sun(monkeypatch, [])
    reads = []

    def read_descents(*a):
        reads.append(a)
        if len(reads) == 1:
            raise OSError('no points')
        return []

    monkeypatch.setattr(build_tiles, '_read_descents', read_descents)
    m = build_tiles.main(['--local', str(tmp_path / 's'), '--skip-basemap', '--work', str(tmp_path / 'w')])
    assert 'speed' not in m and {'routes', 'routeseu'} <= set(m) and calls[0]['speed'] is None
    assert 'speed model not fitted' in capsys.readouterr().err


def test_the_cache_reaches_the_surface_stage_and_is_swept(fake_builders, tmp_path, monkeypatch):
    seen = []
    inner = build_tiles.build_surface
    monkeypatch.setattr(build_tiles, 'build_surface', lambda *a, **k: (seen.append(k.get('cache')), inner(*a, **k))[1])
    StageCache(tmp_path / 'cache').put('surface', 'left-over', lambda d: None)
    build_tiles.main(['--local', str(tmp_path / 'b'), '--skip-basemap', '--work', str(tmp_path / 'w1')])
    assert seen == [None]                                      # no --cache: no cache
    build_tiles.main(['--local', str(tmp_path / 'b'), '--skip-basemap', '--work', str(tmp_path / 'w2'),
                      '--cache', str(tmp_path / 'cache')])
    assert seen[1].root == tmp_path / 'cache' and not seen[1].compare
    assert not (tmp_path / 'cache' / 'surface' / 'left-over').exists()


@pytest.mark.parametrize('dry', [False, True])
def test_a_cache_difference_fails_the_run_after_publishing(fake_builders, tmp_path, monkeypatch, dry):
    published = []
    real = build_tiles.publish
    monkeypatch.setattr(build_tiles, 'publish', lambda *a, **k: (published.append(True), real(*a, **k))[1])
    inner = build_tiles.build_surface

    def differing(*a, **k):
        assert k['cache'].compare
        k['cache'].differences.append('surface Kaprun: result.json')
        return inner(*a, **k)

    monkeypatch.setattr(build_tiles, 'build_surface', differing)
    where = ['--dry-run'] if dry else ['--local', str(tmp_path / 'b')]
    with pytest.raises(SystemExit) as e:
        build_tiles.main([*where, '--skip-basemap', '--work', str(tmp_path / 'w'),
                          '--cache', str(tmp_path / 'cache'), '--compare-cache'])
    assert str(e.value.code) == 'Cached results differ from fresh ones: surface Kaprun: result.json'
    assert published == ([] if dry else [True])


def test_compare_cache_needs_a_cache(fake_builders, tmp_path, capsys):
    with pytest.raises(SystemExit):
        build_tiles.main(['--local', str(tmp_path / 'b'), '--compare-cache'])
    assert '--compare-cache needs --cache' in capsys.readouterr().err


# ---------------------------------------------------------------- the cache: whole stages, built for real

def _europe_feeds(feed):
    """One European ski area beside each slope, its run over it with heights."""
    def feature(props, coords):
        return {'type': 'Feature', 'properties': props, 'geometry': {'type': 'LineString', 'coordinates': coords}}

    runs, lifts, areas = [], [], []
    for i, f in enumerate(_slope_runs()):
        top, bottom = f['geometry']['coordinates']
        area = [{'properties': {'id': f'a{i}'}}]
        runs.append(feature({'id': f'e{i}', 'name': f'Run {i}', 'uses': ['downhill'], 'skiAreas': area},
                            [[*top, 2000.0], [*bottom, 1880.0]]))
        lifts.append(feature({'id': f'l{i}', 'liftType': 't-bar', 'skiAreas': area}, [bottom, top]))
        areas.append({'type': 'Feature', 'properties': {'id': f'a{i}', 'name': f'a{i}', 'activities': ['downhill']},
                      'geometry': {'type': 'Point', 'coordinates': top}})
    for name, feats in (('runs.geojson', runs), ('ski_areas.geojson', areas), ('lifts.geojson', lifts)):
        feed.files[name] = (json.dumps({'type': 'FeatureCollection', 'features': feats}).encode(), '"1"')


@pytest.fixture
def real_stages(fake_builders, feed, monkeypatch, tmp_path, capfd):
    """Builds with the real surface, europe and route stages; returns build(*arguments) -> (files, log)."""
    for name, stage in REAL_STAGES.items():
        monkeypatch.setattr(build_tiles, name, stage)
    fake = build_tiles.build_vectors

    def build_vectors(out_dir, renderer, input_dir=None):
        out = fake(out_dir, renderer)
        (out_dir / 'points.csv').write_text(_slope_points())
        out['descents'].write_text(json.dumps([{'id': d, 'dur': 100} for d in range(1, 13)]))
        return out

    monkeypatch.setattr(build_tiles, 'build_vectors', build_vectors)
    monkeypatch.setattr(build_surface_module, 'dem_heights', None)  # no terrain model: --no-dem
    monkeypatch.setattr(build_tiles, 'EXPORTED_FILE', tmp_path / 'no-export.json')
    for name, path, feats in (('RUNS', 'runs.geojson', _slope_runs()), ('LIFTS', 'lifts.geojson', _slope_lifts())):
        (tmp_path / path).write_text(json.dumps({'type': 'FeatureCollection', 'features': feats}))
        monkeypatch.setattr(build_tiles, name, tmp_path / path)
    _europe_feeds(feed)
    for name, attr in (('runs.geojson', 'RUNS_URL'), ('ski_areas.geojson', 'AREAS_URL'), ('lifts.geojson', 'LIFTS_URL')):
        monkeypatch.setattr(europe, attr, feed.url(name))
    monkeypatch.setenv('SKIMAP_OSM_DIR', str(tmp_path / 'osm'))

    def build(*args):
        capfd.readouterr()
        site = tmp_path / 'site'
        m = build_tiles.main(['--local', str(site), '--work', str(tmp_path / 'work'), '--cache', str(tmp_path / 'cache'),
                              '--skip-basemap', '--no-dem', '--jobs', '1', *args])
        files = {k: (site / v).read_bytes() for k, v in m.items() if isinstance(v, str) and (site / v).is_file()}
        out = capfd.readouterr()
        assert 'failed' not in out.err and 'not kept' not in out.err, out.err
        return files, out.out

    return build


WHOLE = ('surface-pack', 'europe', 'routes')


def from_cache(log):
    return [k for k in WHOLE if f'{k}: from the cache' in log]


def eu_routes_kept(log):
    """Whether every European area's route file came out of the cache."""
    areas, kept = re.search(r'eu routes: (\d+) areas, (\d+) from the cache', log).groups()
    return areas == kept != '0'


@needs_tippecanoe
def test_a_second_build_takes_every_stage_from_the_cache(real_stages, feed):
    first, log = real_stages()
    assert from_cache(log) == [] and 'surface: 2 areas, 0 from the cache' in log
    found = re.search(r'eu routes: (\d+) areas, 0 from the cache', log)
    assert found and int(found[1]) > 0
    assert {'surface', 'segments', 'europe', 'routes', 'routeseu'} <= set(first)
    second, log = real_stages()
    assert from_cache(log) == list(WHOLE) and 'surface: 2 areas, 2 from the cache' in log
    assert eu_routes_kept(log) and f'eu routes: {found[1]} areas, {found[1]} from the cache' in log
    assert second.keys() == first.keys()
    assert [k for k in first if first[k] != second[k]] == []
    assert [status for _, status in feed.log[-3:]] == [304, 304, 304]


@needs_tippecanoe
def test_a_hide_decision_recomputes_one_area_and_europe_only(real_stages, tmp_path):
    real_stages()
    d = _decision('gone', *SLOPES[0], hide=True)
    decisions = tmp_path / 'decisions.json'
    decisions.write_text(json.dumps([{'id': d.id, 'shape': mapping(d.shape), 'accept': d.accept, 'hide': d.hide,
                                      'run': d.run, 'signed': d.signed, 'grade': d.grade}]))
    _, log = real_stages('--decisions', str(decisions), '--accept-changes', 'hidden on purpose')
    assert 'surface: 2 areas, 1 from the cache' in log
    assert from_cache(log) == ['routes'] and eu_routes_kept(log)


@needs_tippecanoe
def test_a_changed_openskimap_recomputes_europe(real_stages, feed):
    real_stages()
    body, _ = feed.files['ski_areas.geojson']
    feed.files['ski_areas.geojson'] = (body, '"2"')
    _, log = real_stages()
    assert from_cache(log) == ['surface-pack', 'routes'] and eu_routes_kept(log)  # the same route inputs came out of it


@needs_tippecanoe
def test_the_sunday_compare_of_whole_stages_finds_no_difference(real_stages):
    real_stages()
    _, log = real_stages('--compare-cache')  # exits if anything came out otherwise
    assert from_cache(log) == [] and 'surface: 2 areas, 0 from the cache' in log


@needs_tippecanoe
def test_a_failed_stage_keeps_its_entries(real_stages, monkeypatch, tmp_path):
    real_stages()
    entries = lambda kind: sorted(p.name for p in (tmp_path / 'cache' / kind).iterdir())
    before = {k: entries(k) for k in ('surface', 'europe', 'routes')}

    def boom(*a, **k):
        raise MemoryError('out of memory')

    monkeypatch.setattr(build_tiles, 'build_surface', boom)
    monkeypatch.setattr(build_tiles, 'build_routes', boom)
    monkeypatch.setattr(europe, 'RUNS_URL', europe.RUNS_URL + '.gone')  # europe: no ETag, then the fetch fails
    lifts = tmp_path / 'lifts.geojson'  # other lifts: routes are not in the cache, so their stage runs and fails
    lifts.write_text(json.dumps({'type': 'FeatureCollection', 'features': _slope_lifts()[:1]}))
    with pytest.raises(AssertionError) as failed:
        real_stages('--accept-changes', 'stages failed on purpose')
    for name in ('surface', 'europe', 'routes'):
        assert f'warning: {name} stage failed' in str(failed.value)
    assert {k: entries(k) for k in before} == before


@needs_tippecanoe
def test_nothing_made_over_a_hole_in_the_terrain_model_is_kept(real_stages, feed, monkeypatch, tmp_path):
    def sea(lon, lat):  # a cell the bucket denies looks like sea: no height
        return np.full(np.shape(lon), np.nan)

    def build_sun(routes, resorts, out, *a, **k):
        return write_sun_blocks(out, [])

    def asking(s, cfg, dem, a):  # every area asks the terrain model, whatever its phone heights
        dem(np.array([a.lon0]), np.array([a.lat0]))
        return streamline(s, cfg, dem, a)

    streamline = build_surface_module.streamline
    monkeypatch.setattr(build_surface_module, 'streamline', asking)
    monkeypatch.setattr(build_tiles, 'dem_heights', sea)
    monkeypatch.setattr(build_tiles, 'build_sun', build_sun)
    body, etag = feed.files['runs.geojson']  # runs without heights, so the europe stage asks too
    runs = json.loads(body)
    for f in runs['features']:
        f['geometry']['coordinates'] = [c[:2] for c in f['geometry']['coordinates']]
    feed.files['runs.geojson'] = (json.dumps(runs).encode(), etag)

    m = build_tiles.main(['--local', str(tmp_path / 'site'), '--work', str(tmp_path / 'work'),
                          '--cache', str(tmp_path / 'cache'), '--skip-basemap', '--jobs', '1'])
    assert {'surface', 'segments', 'europe', 'routes'} <= set(m)  # built, only not kept
    kept = {p.parent.name for p in (tmp_path / 'cache').glob('*/*')}
    assert not kept & {'surface', 'surface-pack', 'europe', 'routes'}, kept


def _publish_then(monkeypatch, site, act=lambda: None):
    """Holds the basemap cut until the build has published; `seen` gets the manifest that was live then."""
    published, seen = threading.Event(), {}
    real_publish, real_basemap = build_tiles.publish, build_tiles.build_basemap

    def publish(*a, **k):
        manifest = real_publish(*a, **k)
        seen['live'] = json.loads((site / 'latest.json').read_text())
        act()
        published.set()
        return manifest

    def build_basemap(*a, **k):
        assert published.wait(20), 'the build waited for the cut before publishing'
        return real_basemap(*a, **k)

    monkeypatch.setattr(build_tiles, 'publish', publish)
    monkeypatch.setattr(build_tiles, 'build_basemap', build_basemap)
    return seen


def _first_then_moved(tmp_path):
    site = tmp_path / 'site'
    args = ['--local', str(site), '--work', str(tmp_path / 'work')]
    first = build_tiles.main(args)
    areas['detail'] = areas['detail'] | {(2300, 1500)}
    return site, args, first


def _area_of(site, manifest):
    return json.loads((site / manifest['basemap']).with_name('area.json').read_text())


def test_a_new_basemap_says_which_squares_it_holds(fake_builders, tmp_path):
    site = tmp_path / 'site'
    m = build_tiles.main(['--local', str(site), '--work', str(tmp_path / 'work')])
    assert _area_of(site, m) == {'region': [[68, 44]], 'detail': [[2192, 1437]], 'zooms': [7, 12, 10, 15, 5],
                                 'hillshade': build_tiles.HILLSHADE_VERSION}


def test_a_new_cut_gets_the_terrain_shading_of_the_live_one(fake_builders, tmp_path):
    site, args, first = _first_then_moved(tmp_path)
    assert areas['known'] is None  # the first one had nothing to start from
    m = build_tiles.main(args)
    assert m['hillshade'] != first['hillshade']
    assert areas['known'] == (site / first['hillshade']).read_bytes()
    assert not list((tmp_path / 'work').rglob('live-*'))


@pytest.mark.parametrize('why', ['another way of shading', 'unreadable'])
def test_the_live_terrain_shading_is_left_when_it_is_no_use(fake_builders, tmp_path, monkeypatch, capsys, why):
    site, args, first = _first_then_moved(tmp_path)
    if why == 'unreadable':
        real = LocalClient.get_object

        def get_object(self, Bucket, Key, Range=None):
            if Key.endswith('hillshade.pmtiles') and Range is None:
                raise OSError('https://secret-endpoint')
            return real(self, Bucket, Key, Range)
        monkeypatch.setattr(LocalClient, 'get_object', get_object)
    else:
        monkeypatch.setattr(build_tiles, 'HILLSHADE_VERSION', build_tiles.HILLSHADE_VERSION + 1)
    m = build_tiles.main(args)
    assert m['hillshade'] != first['hillshade'] and areas['known'] is None
    out = capsys.readouterr()
    assert 'secret-endpoint' not in out.out + out.err


def test_a_slow_cut_is_swapped_into_the_published_build(fake_builders, tmp_path, monkeypatch):
    site, args, first = _first_then_moved(tmp_path)
    seen = _publish_then(monkeypatch, site)
    swapped_at_prune = []
    real_prune = build_tiles.prune
    monkeypatch.setattr(build_tiles, 'prune', lambda *a, **k: (swapped_at_prune.append(
        json.loads((site / 'latest.json').read_text())['basemap']), real_prune(*a, **k))[1])
    m = build_tiles.main(args)
    live = json.loads((site / 'latest.json').read_text())
    assert m == live and swapped_at_prune == [live['basemap']]
    assert seen['live']['basemap'] == first['basemap'] and seen['live']['hillshade'] == first['hillshade']
    assert live['basemap'] != first['basemap'] and live['hillshade'] != first['hillshade']
    assert (live['version'], live['built']) == (seen['live']['version'], seen['live']['built'])
    assert {k for k in live if live[k] != seen['live'][k]} == {'basemap', 'basemaplow', 'hillshade', 'offline'}
    key = live['basemap'].split('/')[1]
    assert live['offline'] == f'v/{live["version"]}/offline-{key}.json' and (site / live['offline']).is_file()
    assert json.loads((site / 'v' / live['version'] / 'manifest.json').read_text()) == live
    assert [2300, 1500] in _area_of(site, live)['detail'] and [2298, 1498] in _area_of(site, live)['detail']
    hashes = json.loads((site / 'v' / live['version'] / 'hashes.json').read_text())
    assert hashes['offline'] == hashlib.sha256((site / live['offline']).read_bytes()).hexdigest()


def test_no_swap_after_an_undo(fake_builders, tmp_path, monkeypatch):
    site, args, first = _first_then_moved(tmp_path)
    after_undo = {}

    def undo():
        version = json.loads((site / 'latest.json').read_text())['version']
        undo_build.main(['--from', version, '--local', str(site)])
        after_undo['latest'] = (site / 'latest.json').read_bytes()
        after_undo['own'] = (site / 'v' / version / 'manifest.json').read_bytes()
        after_undo['path'] = site / 'v' / version / 'manifest.json'

    _publish_then(monkeypatch, site, undo)
    build_tiles.main(args)
    assert (site / 'latest.json').read_bytes() == after_undo['latest']
    assert after_undo['path'].read_bytes() == after_undo['own']


def test_the_first_basemap_is_waited_for(fake_builders, tmp_path, monkeypatch):
    real_basemap, real_publish, published = build_tiles.build_basemap, build_tiles.publish, []
    monkeypatch.setattr(build_tiles, 'build_basemap', lambda *a, **k: (time.sleep(0.5), real_basemap(*a, **k))[1])
    monkeypatch.setattr(build_tiles, 'publish', lambda *a, **k: published.append(real_publish(*a, **k)) or published[0])
    build_tiles.main(['--local', str(tmp_path / 'site'), '--work', str(tmp_path / 'work')])
    assert 'basemap' in published[0] and 'hillshade' in published[0]


@pytest.mark.parametrize('failure', ['unavailable', 'error', 'too big'])
def test_a_cut_that_fails_after_publishing_only_warns(fake_builders, tmp_path, monkeypatch, capsys, failure):
    site, args, first = _first_then_moved(tmp_path)
    inner = build_tiles.build_basemap

    def broken(*a, **k):
        if failure == 'unavailable':
            raise BasemapUnavailable('the daily build is gone')
        if failure == 'error':
            raise OSError('https://secret-endpoint')
        return inner(*a, **k)

    monkeypatch.setattr(build_tiles, 'build_basemap', broken)
    if failure == 'too big':
        monkeypatch.setattr(build_tiles, 'MAX_BASEMAP_BYTES', 50)
    _publish_then(monkeypatch, site)
    m = build_tiles.main(args)
    assert m['version'] != first['version'] and m['basemap'] == first['basemap']
    assert json.loads((site / 'latest.json').read_text()) == m
    out = capsys.readouterr()
    assert 'basemap' in out.out + out.err and 'secret-endpoint' not in out.out + out.err
    assert 'Nothing was published' not in out.out + out.err


def test_a_cut_over_the_limit_before_publishing_keeps_the_previous_basemap(fake_builders, tmp_path, monkeypatch,
                                                                         capsys):
    site, args, first = _first_then_moved(tmp_path)
    cut_over = threading.Event()
    inner, real_check = build_tiles.cut_basemap, build_tiles.check

    def cut_basemap(*a):
        try:
            return inner(*a)
        finally:
            cut_over.set()

    def check(*a):
        assert cut_over.wait(20)
        time.sleep(0.2)  # the future is done just after the cut returns
        return real_check(*a)

    monkeypatch.setattr(build_tiles, 'cut_basemap', cut_basemap)
    monkeypatch.setattr(build_tiles, 'check', check)
    monkeypatch.setattr(build_tiles, 'MAX_BASEMAP_BYTES', 50)
    m = build_tiles.main(args)
    assert m['version'] != first['version']
    assert (m['basemap'], m['hillshade']) == (first['basemap'], first['hillshade'])
    assert json.loads((site / 'latest.json').read_text()) == m
    err = capsys.readouterr().err
    assert 'warning: basemap not rebuilt, keeping the previous one' in err and 'over the' in err


def test_the_surface_workers_are_not_forked_beside_the_cut(fake_builders, tmp_path, monkeypatch):
    seen = []
    inner = build_tiles.build_surface
    monkeypatch.setattr(build_tiles, 'build_surface',
                        lambda *a, **k: (seen.append(k.get('mp_context')), inner(*a, **k))[1])
    build_tiles.main(['--local', str(tmp_path / 's'), '--work', str(tmp_path / 'w')])
    build_tiles.main(['--local', str(tmp_path / 's2'), '--skip-basemap', '--work', str(tmp_path / 'w2')])
    assert seen[0].get_start_method() != 'fork' and seen[1] is None


def _while_swapping(monkeypatch, site, at, act):
    """Runs act(put) in place of the first write of a key ending in `at` that follows the publish."""
    armed = []
    real_put = LocalClient.put_object

    def put_object(self, Bucket, Key, Body, **kw):
        if armed and Key.endswith(at):
            armed.clear()
            return act(lambda: real_put(self, Bucket, Key, Body, **kw))
        return real_put(self, Bucket, Key, Body, **kw)

    monkeypatch.setattr(LocalClient, 'put_object', put_object)
    _publish_then(monkeypatch, site, lambda: armed.append(True))


def test_a_swap_that_stops_half_way_does_not_keep_the_old_offline_index(fake_builders, tmp_path, monkeypatch):
    site, args, first = _first_then_moved(tmp_path)
    real_publish, real_basemap = build_tiles.publish, build_tiles.build_basemap

    def bigger(region, detail, cfg, out):  # so that the new basemap's offline index differs from the old one's
        real_basemap(region, detail, cfg, out)
        return tiny_archive(out, b'B' * 500)

    def fail(put):
        raise ConnectionError('gone')

    monkeypatch.setattr(build_tiles, 'build_basemap', bigger)
    _while_swapping(monkeypatch, site, 'latest.json', fail)
    second = build_tiles.main(args)
    assert second['basemap'] == first['basemap']
    monkeypatch.setattr(build_tiles, 'publish', real_publish)
    fonts = build_tiles.copy_fonts
    monkeypatch.setattr(build_tiles, 'copy_fonts', lambda work: (time.sleep(0.5), fonts(work))[1])  # the cut is done
    third = build_tiles.main(args)
    assert third['basemap'] != first['basemap']
    key = third['basemap'].split('/')[1]
    swapped = site / 'v' / second['version'] / f'offline-{key}.json'
    assert (site / third['offline']).read_bytes() == swapped.read_bytes()


def test_an_undo_between_the_uploads_and_the_manifest_writes_stays(fake_builders, tmp_path, monkeypatch):
    site, args, first = _first_then_moved(tmp_path)
    after = {}

    def undo(put):
        put()
        version = json.loads((site / 'latest.json').read_text())['version']
        undo_build.main(['--from', version, '--local', str(site)])
        after.update({p: p.read_bytes() for p in (site / 'latest.json', site / 'v' / version / 'manifest.json')})

    _while_swapping(monkeypatch, site, 'hashes.json', undo)
    build_tiles.main(args)
    assert after and {p: p.read_bytes() for p in after} == after


def test_no_swap_into_a_build_an_undo_has_begun_to_take_back(fake_builders, tmp_path, monkeypatch):
    site, args, first = _first_then_moved(tmp_path)

    def mark():  # an undo marks the build before it switches latest.json
        version = json.loads((site / 'latest.json').read_text())['version']
        own = site / 'v' / version / 'manifest.json'
        own.write_text(json.dumps({**json.loads(own.read_text()), 'undone': '2026-12-11T00:00:00Z'}))

    _publish_then(monkeypatch, site, mark)
    m = build_tiles.main(args)
    live = json.loads((site / 'latest.json').read_text())
    assert live['basemap'] == first['basemap'] == m['basemap']
    assert json.loads((site / 'v' / live['version'] / 'manifest.json').read_text())['undone']


def test_a_cut_too_big_with_the_kept_squares_is_cut_again_without_them(fake_builders, tmp_path, monkeypatch, capsys):
    site, args, first = _first_then_moved(tmp_path)
    areas['detail'] = {(2300, 1500)}  # the first build's square is wanted no more, but would be kept
    inner, cuts = build_tiles.build_basemap, []

    def by_size(region, detail, cfg, out):
        cuts.append(set(detail))
        inner(region, detail, cfg, out)
        if len(detail) > 1:
            out.write_bytes(b'x' * 5000)
        return out

    monkeypatch.setattr(build_tiles, 'build_basemap', by_size)
    monkeypatch.setattr(build_tiles, 'MAX_BASEMAP_BYTES', 2000)
    m = build_tiles.main(args)
    assert len(cuts) == 2 and (2192, 1437) in cuts[0] and cuts[1] == {(2300, 1500)}
    assert m['basemap'] != first['basemap'] and _area_of(site, m)['detail'] == [[2300, 1500]]
    assert 'without the squares kept' in capsys.readouterr().out


def _no_area(*a):
    raise ConnectionError('https://secret-endpoint')


def test_an_area_record_that_cannot_be_written_stops_the_first_publish(fake_builders, tmp_path, monkeypatch):
    monkeypatch.setattr(build_tiles, 'put_area', _no_area)
    with pytest.raises(SystemExit) as e:
        build_tiles.main(['--local', str(tmp_path / 'site'), '--work', str(tmp_path / 'work')])
    assert str(e.value.code) == 'Not published: could not publish to the bucket (ConnectionError).'
    assert not (tmp_path / 'site' / 'latest.json').exists()


def test_an_area_record_that_cannot_be_written_after_publishing_only_warns(fake_builders, tmp_path, monkeypatch,
                                                                           capsys):
    site, args, first = _first_then_moved(tmp_path)
    monkeypatch.setattr(build_tiles, 'put_area', _no_area)
    _publish_then(monkeypatch, site)
    m = build_tiles.main(args)
    assert m['basemap'] == first['basemap'] and json.loads((site / 'latest.json').read_text()) == m
    out = capsys.readouterr()
    assert '::warning::basemap not swapped in: ConnectionError' in out.out
    assert 'secret-endpoint' not in out.out + out.err


def test_tracked_areas_are_marked_in_the_list_of_areas(fake_builders, tmp_path, monkeypatch):
    tracked = tmp_path / 'tracked_areas.json'
    tracked.write_text(json.dumps({'areas': {'a1': {'name': 'Hochkar', 'bbox': [0, 0, 1, 1]},
                                             'c3': {'name': 'Val Gardena', 'bbox': [11.6, 46.5, 11.8, 46.6]},
                                             'd4': {'name': None, 'bbox': [0, 0, 1, 1]}}, 'runs': {'a1': 3}}))
    areas = tmp_path / 'areas.json'
    areas.write_text(json.dumps({'areas': [{'id': 'a1', 'name': 'Hochkar'}, {'id': 'b2', 'name': 'Ötztal'}]}))
    build_tiles.mark_tracked(areas, tracked)
    doc = json.loads(areas.read_text(encoding='utf-8'))
    assert doc['areas'] == [{'id': 'a1', 'name': 'Hochkar', 'tracked': True}, {'id': 'b2', 'name': 'Ötztal'}]
    # no run has it as its first area: only the search knows it
    assert doc['more'] == [{'id': 'c3', 'name': 'Val Gardena', 'lon': 11.7, 'lat': 46.55, 'tracked': True}]
    # the build does it when fetch_runs.py left the list, and only then
    seen = []
    monkeypatch.setattr(build_tiles, 'mark_tracked', lambda a, t: seen.append((a.name, t)))
    gpx = tmp_path / 'gpx'
    gpx.mkdir(exist_ok=True)
    build_tiles.main(['--local', str(tmp_path / 'site'), '--input', str(gpx), '--work', str(tmp_path / 'w'), '--skip-basemap'])
    assert seen == []
    monkeypatch.setattr(build_tiles, 'TRACKED', tracked)
    build_tiles.main(['--local', str(tmp_path / 'site'), '--input', str(gpx), '--work', str(tmp_path / 'w'), '--skip-basemap'])
    assert seen == [('areas.json', tracked)]


def test_the_towns_near_a_ski_area_are_added_and_a_failure_costs_only_them(fake_builders, tmp_path, monkeypatch, capsys):
    def build_europe(out_dir, **kw):
        out_dir.mkdir(parents=True, exist_ok=True)
        (out_dir / 'areas.json').write_text(json.dumps({'areas': [{'id': 'a1', 'name': 'Kreischberg', 'lat': 47.08, 'lon': 14.07}]}))
        (out_dir / 'eu_all_runs.geojsonl').write_text('')
        return {'areas': out_dir / 'areas.json'}
    monkeypatch.setattr(build_tiles, 'build_europe', build_europe)
    monkeypatch.setattr(build_tiles, 'load_towns', lambda: [Town(47.11, 14.17, True, 3714, ('Murau',))])
    gpx, site = tmp_path / 'gpx', tmp_path / 'site'
    gpx.mkdir(exist_ok=True)
    args = ['--local', str(site), '--input', str(gpx), '--work', str(tmp_path / 'w'), '--skip-basemap']

    def published():
        return json.loads((site / build_tiles.main(args)['areas']).read_text())['areas'][0]
    assert published()['towns'] == [[8.3, 'Murau']]

    def broken():
        raise OSError('no list')
    monkeypatch.setattr(build_tiles, 'load_towns', broken)
    assert 'towns' not in published()
    assert 'warning: no towns near the ski areas' in capsys.readouterr().err


def _resort_inputs(tmp_path, monkeypatch):
    write_runs(build_tiles.RUNS)
    tracked = tmp_path / 'tracked_areas.json'
    tracked.write_text(json.dumps({'areas': {}, 'runs': {}, 'own': {}}))
    monkeypatch.setattr(build_tiles, 'TRACKED', tracked)
    return tracked


def test_the_pages_of_the_ski_areas_are_published(fake_builders, tmp_path, monkeypatch):
    tracked = _resort_inputs(tmp_path, monkeypatch)
    seen = []

    def build_resorts(*paths, drawn, given, ids):
        seen.append((*paths, drawn))
        paths[-1].write_text('{"format":1,"resorts":[]}')
        return paths[-1]
    monkeypatch.setattr(build_tiles, 'build_resorts', build_resorts)
    site = tmp_path / 'site'
    m = build_tiles.main(['--local', str(site), '--skip-basemap', '--work', str(tmp_path / 'work')])
    assert m['resorts'] == f'v/{m["version"]}/resorts.json'
    assert json.loads((site / m['resorts']).read_text()) == {'format': 1, 'resorts': []}
    assert [p.name for p in seen[0]] == ['segments.json', 'runs.geojson', 'descents.json', tracked.name, 'areas.json', 'resorts.json',
                                         'drawn_segments.geojsonl']


def test_a_failed_page_file_does_not_stop_the_map(fake_builders, tmp_path, monkeypatch, capsys):
    _resort_inputs(tmp_path, monkeypatch)

    def broken(*paths, **_):
        raise ValueError('no')
    monkeypatch.setattr(build_tiles, 'build_resorts', broken)
    m = build_tiles.main(['--local', str(tmp_path / 'site'), '--skip-basemap', '--work', str(tmp_path / 'work')])
    assert 'resorts' not in m and 'segstats' in m
    assert 'publishing without resorts' in capsys.readouterr().err


def test_an_approved_name_is_published_and_gets_its_towns(fake_builders, tmp_path, monkeypatch, capsys):
    def build_europe(out_dir, segments=None, dem=None, osm_dir=None):
        out_dir.mkdir(parents=True, exist_ok=True)
        out = {'europe': out_dir / 'europe.pmtiles', 'areas': out_dir / 'areas.json'}
        out['areas'].write_text('{"areas":[{"id":"a","name":null,"lon":14.1,"lat":47.1,"country":"AT"}]}')
        (out_dir / 'eu_all_runs.geojsonl').write_text('')
        tiny_archive(out['europe'])
        return out
    names = tmp_path / 'area_names.json'
    monkeypatch.setattr(build_tiles, 'AREA_NAMES', names)
    monkeypatch.setattr(build_tiles, 'build_europe', build_europe)
    monkeypatch.setattr(build_tiles, 'load_towns', lambda: [Town(47.11, 14.17, True, 3714, ('Murau',))])
    site = tmp_path / 'site'

    def published():
        m = build_tiles.main(['--local', str(site), '--work', str(tmp_path / 'w')])
        return json.loads((site / m['areas']).read_text())['areas'][0]
    assert published()['name'] is None
    names.write_text('[{"area":"a","name":"Kreischberg","lat":47.1,"lon":14.1}]')
    got = published()
    assert got['name'] == 'Kreischberg' and got['towns'][0][1] == 'Murau'
    names.write_text('{broken')
    assert published()['name'] is None
    assert 'warning: the suggested names of ski areas are left out' in capsys.readouterr().err


def test_the_low_edges_go_into_the_published_numbers(fake_builders, tmp_path, monkeypatch):
    monkeypatch.setattr(build_tiles, 'add_low_edges', lambda segstats, drawn: segstats.write_text('{ }'))
    m = build_tiles.main(['--local', str(tmp_path / 'b'), '--work', str(tmp_path / 'w'), '--skip-basemap'])
    assert (tmp_path / 'b' / m['segstats']).read_text() == '{ }'


def test_low_edges_that_fail_leave_the_numbers_as_they_were(fake_builders, tmp_path, monkeypatch, capsys):
    def boom(*a):
        raise ValueError('a broken outline')
    monkeypatch.setattr(build_tiles, 'add_low_edges', boom)
    m = build_tiles.main(['--local', str(tmp_path / 'b'), '--work', str(tmp_path / 'w'), '--skip-basemap'])
    assert (tmp_path / 'b' / m['segstats']).read_text() == '{}'
    assert 'a broken outline' in capsys.readouterr().err
