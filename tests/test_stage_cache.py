import gzip

import numpy as np
import pytest
from pmtiles.tile import Compression, TileType
from pmtiles.writer import Writer

from tools import stage_cache
from tools.stage_cache import StageCache, cached_stage, code_key, digest, watch


def one(text):
    return lambda d: (d / 'x.json').write_text(text)


def test_put_get_sweep(tmp_path):
    c = StageCache(tmp_path)
    assert c.get('surface', 'a') is None
    c.put('surface', 'a', one('1'))
    c.put('surface', 'b', one('2'))
    again = StageCache(tmp_path)
    assert (again.get('surface', 'a') / 'x.json').read_text() == '1'
    again.finished('surface')
    assert again.sweep() == 1 and StageCache(tmp_path).get('surface', 'b') is None


def test_put_replaces_an_entry(tmp_path):
    c = StageCache(tmp_path)
    c.put('surface', 'a', one('1'))
    assert (c.put('surface', 'a', one('22')) / 'x.json').read_text() == '22'
    c.finished('surface')
    assert c.sweep() == 0


def test_half_written_entry_is_a_miss(tmp_path):
    d = tmp_path / 'surface' / 'a'
    d.mkdir(parents=True)
    (d / 'x.json').write_text('1')
    assert StageCache(tmp_path).get('surface', 'a') is None


@pytest.mark.parametrize('harm', ['cut short', 'gone', 'done cut short'])
def test_a_damaged_entry_is_a_miss(tmp_path, harm):
    c = StageCache(tmp_path)
    d = c.put('surface', 'a', one('12345'))
    if harm == 'cut short':
        (d / 'x.json').write_text('12')
    elif harm == 'gone':
        (d / 'x.json').unlink()
    else:
        (d / 'done').write_text('{"x.js')
    assert c.get('surface', 'a') is None


def test_put_that_raises_leaves_no_entry(tmp_path):
    def fill(d):
        (d / 'x.json').write_text('1')
        raise RuntimeError('cancelled')

    c = StageCache(tmp_path)
    with pytest.raises(RuntimeError):
        c.put('surface', 'a', fill)
    assert c.get('surface', 'a') is None and not list((tmp_path / 'surface').iterdir())


def test_compare_never_hits_and_names_what_differs(tmp_path):
    StageCache(tmp_path / 'c').put('surface', 'a', one('1'))
    c = StageCache(tmp_path / 'c', compare=True)
    assert c.get('surface', 'a') is None
    fresh = tmp_path / 'fresh'
    fresh.mkdir()
    one('1')(fresh)
    c.check('surface', 'a', fresh, 'Kaprun')
    c.check('surface', 'no-such-entry', fresh, 'Kaprun')
    assert c.differences == []
    one('2')(fresh)
    c.check('surface', 'a', fresh, 'Kaprun')
    assert c.differences == ['surface Kaprun: x.json']
    c.finished('surface')
    assert c.sweep() == 0  # a checked entry is in use


def test_compare_names_a_file_only_one_side_has(tmp_path):
    StageCache(tmp_path / 'c').put('surface', 'a', one('1'))
    c = StageCache(tmp_path / 'c', compare=True)
    fresh = tmp_path / 'fresh'
    (fresh / 'wash' / '14').mkdir(parents=True)
    one('1')(fresh)
    (fresh / 'wash' / '14' / '1.png').write_bytes(b'p')
    c.check('surface', 'a', fresh, 'Kaprun')
    assert c.differences == ['surface Kaprun: wash/14/1.png']


def test_digest_separates_its_parts():
    assert digest('ab', 'c') != digest('a', 'bc')
    assert digest('a') != digest(b'a')
    a = np.arange(4, dtype=np.int64)
    assert digest(a) == digest(a.copy())
    assert digest(a) != digest(a.astype(np.float64))
    assert digest(a) != digest(a.reshape(2, 2))
    assert digest({'a': 1, 'b': 2}) == digest({'b': 2, 'a': 1})


@pytest.mark.parametrize('name', ['NPY_DISABLE_CPU_FEATURES', 'OPENBLAS_CORETYPE'])
def test_code_key_holds_the_arithmetic_settings(monkeypatch, name):
    code_key.cache_clear()
    monkeypatch.delenv(name, raising=False)
    before = code_key()
    monkeypatch.setenv(name, 'Haswell')
    code_key.cache_clear()
    assert code_key() != before
    code_key.cache_clear()


def test_code_key_changes_with_a_source_file(tmp_path, monkeypatch):
    (tmp_path / 'tools' / 'surface').mkdir(parents=True)
    (tmp_path / 'tools' / 'surface' / 'a.py').write_text('x = 1')
    monkeypatch.setattr(stage_cache, 'REPO', tmp_path)
    code_key.cache_clear()
    before = code_key()
    (tmp_path / 'tools' / 'surface' / 'a.py').write_text('x = 2')
    code_key.cache_clear()
    assert code_key() != before
    code_key.cache_clear()


def test_sweep_leaves_the_kinds_that_did_not_finish(tmp_path):
    c = StageCache(tmp_path)
    for kind in ('surface', 'europe', 'routes'):
        c.put(kind, 'old', one('1'))
    build = StageCache(tmp_path)
    build.finished('surface')
    assert build.sweep() == 1
    assert sorted(e.parent.name for e in tmp_path.glob('*/*')) == ['europe', 'routes']


def stage(folder, text='1', calls=None, keep=True):
    """A stage that writes a.json and areas/b.json into `folder`."""
    def run():
        (folder / 'areas').mkdir(parents=True, exist_ok=True)
        (folder / 'a.json').write_text(text)
        (folder / 'areas' / 'b.json').write_text(text)
        calls is None or calls.append(text)
        return keep
    return run


NAMES = ['a.json', 'areas/*.json', 'not-written.json']


def test_cached_stage_runs_once_and_copies_a_hit(tmp_path):
    calls = []
    for name in ('one', 'two'):
        c = StageCache(tmp_path / 'c')
        out = cached_stage(c, 'europe', 'k', tmp_path / name, NAMES, stage(tmp_path / name, calls=calls))
        assert out == {'a.json': tmp_path / name / 'a.json', 'areas/b.json': tmp_path / name / 'areas' / 'b.json'}
        assert (tmp_path / name / 'areas' / 'b.json').read_text() == '1' and c.sweep() == 0
    assert calls == ['1']


@pytest.mark.parametrize('case', ['no cache', 'no key', 'not to be kept'])
def test_cached_stage_that_keeps_nothing(tmp_path, case):
    calls = []
    c = None if case == 'no cache' else StageCache(tmp_path / 'c')
    for _ in range(2):
        cached_stage(c, 'europe', None if case == 'no key' else 'k', tmp_path / 'w', NAMES,
                     stage(tmp_path / 'w', calls=calls, keep=case != 'not to be kept'))
    assert calls == ['1', '1'] and not list((tmp_path / 'c').glob('*/*'))


@pytest.mark.parametrize('broken', ['put', 'check'])
def test_a_full_disk_never_costs_a_stage_its_result(tmp_path, monkeypatch, capsys, broken):
    StageCache(tmp_path / 'c').put('europe', 'k', one('old'))
    c = StageCache(tmp_path / 'c', compare=True)

    def full(*a, **k):
        raise OSError(28, 'No space left on device')

    monkeypatch.setattr(c, broken, full)
    out = cached_stage(c, 'europe', 'k', tmp_path / 'w', NAMES, stage(tmp_path / 'w'))
    assert out['a.json'].read_text() == '1'
    assert 'No space left' in capsys.readouterr().err


def test_a_hit_that_cannot_be_copied_is_computed(tmp_path, monkeypatch, capsys):
    calls = []
    cached_stage(StageCache(tmp_path / 'c'), 'europe', 'k', tmp_path / 'w', NAMES, stage(tmp_path / 'w', calls=calls))
    real = stage_cache.shutil.copyfile

    def full(src, dst):
        if dst.is_relative_to(tmp_path / 'x'):
            raise OSError(28, 'No space left on device')
        return real(src, dst)

    monkeypatch.setattr(stage_cache.shutil, 'copyfile', full)
    cached_stage(StageCache(tmp_path / 'c'), 'europe', 'k', tmp_path / 'x', NAMES, stage(tmp_path / 'x', calls=calls))
    assert calls == ['1', '1']


def archive(path, tile: bytes, description: str):
    with open(path, 'wb') as f:
        w = Writer(f)
        w.write_tile(0, gzip.compress(tile))
        w.finalize({'tile_type': TileType.MVT, 'tile_compression': Compression.GZIP, 'min_zoom': 0, 'max_zoom': 0,
                    'min_lon_e7': 0, 'min_lat_e7': 0, 'max_lon_e7': 0, 'max_lat_e7': 0,
                    'center_zoom': 0, 'center_lon_e7': 0, 'center_lat_e7': 0}, {'generator_options': description})


def test_compare_reads_the_tiles_of_an_archive(tmp_path):
    """tippecanoe writes its command line, temp folders and all, into the file."""
    StageCache(tmp_path / 'c').put('europe', 'k', lambda d: archive(d / 'e.pmtiles', b'tile', '/tmp/one'))
    c = StageCache(tmp_path / 'c', compare=True)
    fresh = tmp_path / 'fresh'
    fresh.mkdir()
    archive(fresh / 'e.pmtiles', b'tile', '/tmp/two')
    c.check('europe', 'k', fresh, 'x')
    assert c.differences == []
    archive(fresh / 'e.pmtiles', b'other', '/tmp/one')
    c.check('europe', 'k', fresh, 'x')
    assert c.differences == ['europe x: e.pmtiles']


@pytest.mark.parametrize('answer', ['whole', 'hole', 'wrong shape', 'raises'])
def test_watch_notes_a_terrain_read_without_every_height(answer):
    def dem(lon, lat):
        if answer == 'raises':
            raise OSError('down')
        return {'whole': lon * 0, 'hole': np.where(lon > 0, np.nan, 0.0), 'wrong shape': lon[:1]}[answer]

    gaps = []
    try:
        watch(dem, gaps)(np.array([0.0, 1.0]), np.array([0.0, 1.0]))
    except OSError:
        assert answer == 'raises'
    assert bool(gaps) == (answer != 'whole')
    assert watch(None, gaps) is None


def test_code_key_holds_the_tippecanoe_version(monkeypatch):
    keys = []
    for version in ('v2.49.0', 'v2.80.0'):
        monkeypatch.setattr(stage_cache, 'tippecanoe_version', lambda: version)
        code_key.cache_clear()
        keys.append(code_key())
    code_key.cache_clear()
    assert keys[0] != keys[1]


def test_compare_tells_each_difference_as_it_is_found(tmp_path, capsys):
    """A build that is stopped half way has said by then what differed."""
    StageCache(tmp_path / 'c').put('surface', 'k', lambda d: (d / 'x.json').write_text('1'))
    c = StageCache(tmp_path / 'c', compare=True)
    c.keep('surface', 'k', lambda d: (d / 'x.json').write_text('2'), 'Kaprun')
    assert 'cache differs: surface Kaprun: x.json' in capsys.readouterr().err
