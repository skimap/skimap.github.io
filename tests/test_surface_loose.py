import json
import math

import pytest
from shapely.geometry import Polygon, mapping
from shapely.ops import unary_union

from tools.surface import loose

LAT0, LON0 = 47.0, 10.0
KX = 111320.0 * math.cos(math.radians(LAT0))
KY = 111320.0


def box(x0, x1, y0=0.0, y1=40.0):
    """A rectangle in metres from the origin, as lon/lat."""
    pts = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
    return Polygon([(LON0 + x / KX, LAT0 + y / KY) for x, y in pts])


def studio(path, shapes, runs=None):
    segs = {k: {'shape': mapping(g), **({'hidden': True, 'stats': {'run': runs[k]}} if runs and k in runs else {})}
            for k, g in shapes.items()}
    path.write_text(json.dumps({'segments': segs}))
    return path


def decisions(path, items):
    path.write_text(json.dumps([{'id': i, 'shape': mapping(g), 'accept': False, 'hide': False,
                                 'run': None, 'signed': None, 'grade': None, **say} for i, g, say in items]))
    return path


def run(capsys, *args):
    assert loose.main([str(a) for a in args]) == 0
    return capsys.readouterr().out


def test_same_segments_lose_nothing(tmp_path, capsys):
    segs = studio(tmp_path / 'old.json', {'a': box(0, 200), 'b': box(300, 500)})
    dec = decisions(tmp_path / 'd.json', [('d1', box(0, 200), {'accept': True}), ('d2', box(300, 500), {'hide': True})])
    out = run(capsys, dec, segs, segs)
    assert 'total: 2 decisions, 2 match, 0 come loose' in out
    assert 'siterkep.hu' not in out


def test_loose_decision_is_listed_and_nothing_is_written(tmp_path, capsys):
    old = studio(tmp_path / 'old.json', {'a': box(0, 300)})
    new = studio(tmp_path / 'new.json', {'x': box(0, 100), 'y': box(100, 200), 'z': box(200, 300)})
    dec = decisions(tmp_path / 'd.json', [('d1', box(0, 300), {'run': 'Lift run', 'signed': 2})])
    before = {p: p.read_bytes() for p in tmp_path.iterdir()}
    out = run(capsys, dec, old, new)
    assert 'Lift run' in out and 'black' in out
    assert 'best overlap: 33%' in out
    assert 'https://siterkep.hu/#17/47.00018/10.00198' in out
    assert 'total: 1 decisions, 0 match, 1 come loose' in out
    assert {p: p.read_bytes() for p in tmp_path.iterdir()} == before


def test_the_build_limit_decides(tmp_path, capsys, monkeypatch):
    old = studio(tmp_path / 'old.json', {'a': box(0, 300)})
    new = studio(tmp_path / 'new.json', {'x': box(0, 100)})
    dec = decisions(tmp_path / 'd.json', [('d1', box(0, 300), {'accept': True})])
    assert '1 come loose' in run(capsys, dec, old, new)
    cfg = loose.load_config()
    cfg['surface']['decision_match_iou'] = 0.3
    monkeypatch.setattr(loose, 'load_config', lambda: cfg)
    assert '0 come loose' in run(capsys, dec, old, new)


def test_already_loose_and_partly(tmp_path, capsys):
    old = studio(tmp_path / 'old.json', {'a': box(0, 200)})
    new = studio(tmp_path / 'new.json', {'a': box(0, 130)})  # IoU 0.65: matches, but the accept drifts
    dec = decisions(tmp_path / 'd.json', [('d1', box(0, 200), {'accept': True}), ('d2', box(900, 990), {'grade': 1})])
    out = run(capsys, dec, old, new)
    assert 'total: 2 decisions, 1 match (1 only partly), 0 come loose, 1 already loose, 1 accept no longer holds' in out


def test_pretend_takes_every_nth_old_segment_and_names_it_from_the_stats(tmp_path, capsys):
    old = studio(tmp_path / 'old.json', {f's{i}': box(300 * i, 300 * i + 200) for i in range(4)})
    (tmp_path / 'segments.json').write_text(json.dumps({'s0': {'run': 'Piste 7'}, 's2': {'run': None}}))
    new = studio(tmp_path / 'new.json', {'n': box(300, 500)})
    out = run(capsys, '--pretend', 2, old, new)
    assert 'total: 2 decisions, 0 match, 2 come loose' in out
    assert 'Piste 7' in out and 'no run name' in out


def test_tiles_are_joined_by_id(tmp_path, monkeypatch):
    halves = [{'type': 'Feature', 'properties': {'id': 'a'}, 'geometry': mapping(g)}
              for g in (box(0, 110), box(90, 200))]
    tile = {'type': 'FeatureCollection', 'features': [
        {'type': 'FeatureCollection', 'properties': {'layer': 'segments'}, 'features': [h]} for h in halves]}
    monkeypatch.setattr(loose, '_decode_tiles', lambda path: {'type': 'FeatureCollection', 'features': [tile]})
    segs, _ = loose.load_segments(tmp_path / 'segments.pmtiles')
    assert list(segs) == ['a']
    assert abs(segs['a'].area - unary_union([box(0, 200)]).area) < 1e-12


def fails(capsys, *args):
    with pytest.raises(SystemExit) as e:
        loose.main([str(a) for a in args])
    assert e.value.code != 0
    got = capsys.readouterr()
    assert 'total:' not in got.out
    return got.err


def test_an_accept_that_falls_to_drift_is_listed_on_its_own(tmp_path, capsys):
    old = studio(tmp_path / 'old.json', {'a': box(0, 200), 'b': box(300, 500)})
    new = studio(tmp_path / 'new.json', {'a': box(0, 130), 'b': box(300, 430)})
    dec = decisions(tmp_path / 'd.json', [('d1', box(0, 200), {'accept': True, 'run': 'Piste 3'}),
                                          ('d2', box(300, 500), {'grade': 1})])  # no accept: it still applies
    out = run(capsys, dec, old, new)
    assert out.count('accept no longer holds: ') == 1
    assert 'accept no longer holds: Piste 3' in out and 'best overlap: 65%' in out
    assert '  loose:' not in out
    assert '0 come loose, 1 accept no longer holds' in out


def test_a_hide_that_comes_loose(tmp_path, capsys):
    old = studio(tmp_path / 'old.json', {'a': box(0, 200)})
    new = studio(tmp_path / 'new.json', {'x': box(120, 420)})  # 80 of 300 m lie in the hidden shape
    dec = decisions(tmp_path / 'd.json', [('d1', box(0, 200), {'hide': True})])
    out = run(capsys, dec, old, new)
    assert 'says: hide' in out and 'best overlap: 27%' in out
    assert '1 come loose' in out


def test_a_displaced_decision_says_so(tmp_path, capsys):
    old = studio(tmp_path / 'old.json', {'a': box(0, 200), 'b': box(0, 200, 0, 62)})
    new = studio(tmp_path / 'new.json', {'x': box(0, 200, 0, 72)})  # both fit; one wins
    dec = decisions(tmp_path / 'd.json', [('d1', box(0, 200), {'grade': 1}),
                                          ('d2', box(0, 200, 0, 60), {'grade': 2})])
    out = run(capsys, dec, old, new)
    assert out.count('taken by another decision') == 1
    assert '1 come loose' in out


@pytest.mark.parametrize('text', ['{"decisions": []}', '[]', '[{"id": "x"}]', '<html>502</html>'])
def test_no_decisions_read_is_an_error(tmp_path, capsys, text):
    segs = studio(tmp_path / 'old.json', {'a': box(0, 200)})
    dec = tmp_path / 'decisions.json'
    dec.write_text(text)
    err = fails(capsys, dec, segs, segs)
    assert 'decisions.json' in err and 'decision' in err.split('decisions.json', 1)[1]


def test_skipped_entries_are_counted(tmp_path, capsys):
    segs = studio(tmp_path / 'old.json', {'a': box(0, 200)})
    dec = decisions(tmp_path / 'd.json', [('d1', box(0, 200), {'accept': True})])
    dec.write_text(json.dumps([*json.loads(dec.read_text()), {'id': 'broken'}, 7]))
    out = run(capsys, dec, segs, segs)
    assert 'warning: 2 entries of d.json are not decisions, skipped' in out
    assert 'total: 1 decisions' in out


@pytest.mark.parametrize('name,text', [('segments.json', '{"a": {"run": null}}'), ('studio.json', '<html>404</html>'),
                                       ('drawn.geojsonl', '<html>404</html>'), ('segments.pmtiles', '<html></html>'),
                                       ('empty.geojsonl', '')])
def test_a_wrong_segments_file_is_named(tmp_path, capsys, name, text):
    good = studio(tmp_path / 'good.json', {'a': box(0, 200)})
    dec = decisions(tmp_path / 'd.json', [('d1', box(0, 200), {'accept': True})])
    bad = tmp_path / name
    bad.write_text(text)
    for old, new in ((bad, good), (good, bad)):
        err = fails(capsys, dec, old, new)
        assert name in err and 'segments' in err


def test_a_wrong_stats_file_and_a_missing_file_are_named(tmp_path, capsys):
    good = studio(tmp_path / 'good.json', {'a': box(0, 200)})
    bad = tmp_path / 'stats.json'
    bad.write_text('<html></html>')
    assert 'stats.json' in fails(capsys, '--pretend', 1, '--stats', bad, good, good)
    assert 'nothing.json' in fails(capsys, tmp_path / 'nothing.json', good, good)
