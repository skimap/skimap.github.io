import gzip
import pickle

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
    before = code_key('tools.routes')
    monkeypatch.setenv(name, 'Haswell')
    code_key.cache_clear()
    assert code_key('tools.routes') != before
    code_key.cache_clear()


def _repo(tmp_path, monkeypatch, **files):
    for name, text in files.items():
        f = tmp_path / (name.replace('__', '/') + '.py')
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_text(text)
    for folder in {f.parent for f in tmp_path.rglob('*.py')}:
        (folder / '__init__.py').touch()
    monkeypatch.setattr(stage_cache, 'REPO', tmp_path)
    code_key.cache_clear()


def _change(tmp_path, name, text='x = 2'):
    (tmp_path / name).write_text(text)
    code_key.cache_clear()


def test_code_key_follows_what_a_stage_imports(tmp_path, monkeypatch):
    _repo(tmp_path, monkeypatch, tools__a='import numpy\nfrom tools.surface import b\n',
          tools__surface__b='def f():\n    from ..c import x\n', tools__c='x = 1', tools__other='x = 1')
    before = code_key('tools.a')
    _change(tmp_path, 'tools/other.py')
    assert code_key('tools.a') == before  # a tool the stage never reaches
    for name in ('tools/a.py', 'tools/surface/b.py', 'tools/c.py', 'tools/surface/__init__.py'):
        old = (tmp_path / name).read_text()
        _change(tmp_path, name, old + '\ny = 2')
        assert code_key('tools.a') != before, name
        _change(tmp_path, name, old)
        assert code_key('tools.a') == before


def test_code_key_holds_the_file_a_module_reads_beside_it(tmp_path, monkeypatch):
    _repo(tmp_path, monkeypatch, tools__a='from day.resorts import x', day__resorts='x = 1')
    (tmp_path / 'day' / 'resorts.json').write_text('[]')
    before = code_key('tools.a')
    _change(tmp_path, 'day/resorts.json', '[1]')
    assert code_key('tools.a') != before


def test_code_key_of_a_function_changes_with_its_text(monkeypatch):
    def one():
        return 1

    def two():
        return 2
    assert code_key('tools.stage_cache', one) != code_key('tools.stage_cache', two)


def test_code_key_wants_modules_that_exist():
    with pytest.raises(ModuleNotFoundError):
        code_key('tools.not_there')


def test_the_page_of_a_ski_area_is_no_part_of_the_slow_stages():
    """A change of tools/resorts.py threw away every stage of the build on 24 December."""
    for stage in ('tools.build_surface', 'tools.europe', 'tools.routes', 'tools.europe_routes'):
        parts = {f.relative_to(stage_cache.REPO).as_posix() for f in stage_cache.sources_of(stage)}
        assert stage.replace('.', '/') + '.py' in parts
        assert not parts & {'tools/resorts.py', 'tools/build_tiles.py', 'tools/offline_index.py'}
    assert {'tools/surface/segments.py', 'tools/build_hillshade.py', 'day/resorts.json', 'day/resorts.py'} <= \
        {f.relative_to(stage_cache.REPO).as_posix() for f in stage_cache.sources_of('tools.build_surface')}


def test_what_a_worker_used_and_found_different_counts_as_this_builds(tmp_path):
    cache = StageCache(tmp_path)
    for key in ('kept', 'old'):
        cache.put('k', key, lambda d: (d / 'a').write_text('1'))
    build = StageCache(tmp_path)
    worker = pickle.loads(pickle.dumps(build.for_worker()))  # as another process gets it and gives it back
    assert worker.get('k', 'kept') is not None
    worker.differences.append('k x: a')
    worker.finished('k')
    build.take_over(worker)
    assert build.differences == ['k x: a']
    assert build.sweep() == 1 and [p.name for p in (tmp_path / 'k').iterdir()] == ['kept']
