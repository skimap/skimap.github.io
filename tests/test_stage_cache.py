import numpy as np
import pytest

from tools import stage_cache
from tools.stage_cache import StageCache, code_key, digest


def one(text):
    return lambda d: (d / 'x.json').write_text(text)


def test_put_get_sweep(tmp_path):
    c = StageCache(tmp_path)
    assert c.get('surface', 'a') is None
    c.put('surface', 'a', one('1'))
    c.put('surface', 'b', one('2'))
    again = StageCache(tmp_path)
    assert (again.get('surface', 'a') / 'x.json').read_text() == '1'
    assert again.sweep() == 1 and StageCache(tmp_path).get('surface', 'b') is None


def test_put_replaces_an_entry(tmp_path):
    c = StageCache(tmp_path)
    c.put('surface', 'a', one('1'))
    assert (c.put('surface', 'a', one('22')) / 'x.json').read_text() == '22'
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
