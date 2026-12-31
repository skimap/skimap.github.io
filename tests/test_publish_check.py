import json

import pytest

from day.store import DayStore
from tests.test_day_store import result
from tools import publish_check
from tools.publish_check import Summary, compare, report, summarise
from tools.upload_r2 import LocalClient


def seg(length=100, d=(1,), c=(11.42, 47.18)):
    return {'len': length, 'c': list(c), 'd': list(d)}


def studio(**resorts):
    return {'segments': {sid: {'resort': r, 'hidden': False} for sid, r in resorts.items()}}


def descent(i, name):
    return {'id': i, 'file': f'{name}.gpx'}


def summary(descents=100, **resorts):
    return Summary({k: v for k, v in resorts.items()}, descents)


def test_summarise_groups_by_resort_and_by_place():
    got = summarise({'a': seg(100), 'b': seg(250), 'c': seg(70, c=(11.42, 47.18)), 'd': seg(30, c=(-111.65, 40.56))},
                    studio(a='Hochkar', b='Hochkar', c=None), [descent(1, 'x'), descent(2, 'y')])
    assert got.resorts == {'Hochkar': (2, 350), 'near 47.2, 11.4': (1, 70), 'near 40.6, -111.6': (1, 30)}
    assert got.descents == 2


def test_summarise_without_a_studio_file_groups_everything_by_place():
    assert summarise({'a': seg(100), 'b': seg(50)}, None, []).resorts == {'near 47.2, 11.4': (2, 150)}


def test_hidden_segments_count_with_the_numbers_the_studio_keeps():
    st = studio(a='Hochkar')
    st['segments']['h'] = {'resort': 'Hochkar', 'hidden': True, 'stats': seg(400)}
    hidden_now = summarise({'a': seg(100)}, st, [])
    shown_before = summarise({'a': seg(100), 'h': seg(400)}, studio(a='Hochkar', h='Hochkar'), [])
    assert hidden_now == shown_before == Summary({'Hochkar': (2, 500)}, 0)


def test_removed_tracks_leave_the_live_side():
    descents = [descent(1, 'gone'), descent(2, 'day-u-0'), descent(3, 'kept')]
    stats = {'all_gone': seg(100, d=(1, 2)), 'mixed': seg(200, d=(1, 3)), 'none': seg(40, d=())}
    st = studio(all_gone='R', mixed='R', none='R', hid='R')
    st['segments']['hid'] = {'resort': 'R', 'hidden': True, 'stats': seg(900, d=(2,))}
    got = summarise(stats, st, descents, frozenset({'gone', 'day-u-0'}))
    assert got == Summary({'R': (2, 240)}, 1)


def test_the_same_build_passes():
    s = summary(R=(10, 5000))
    assert compare(s, s) == []


def test_a_resort_that_lost_all_its_segments_stops_the_build():
    reasons = compare(summary(R=(3, 300), S=(9, 9000)), summary(S=(9, 9000)))
    assert len(reasons) == 1 and reasons[0].startswith('R ') and 'none' in reasons[0]


def test_under_300_m_is_never_a_reason():
    assert compare(summary(R=(3, 299)), summary()) == []
    assert compare(summary(R=(3, 1000)), summary(R=(2, 701))) == []  # 29.9 %, but 299 m
    assert compare(summary(R=(3, 1000)), summary(R=(2, 700)))        # 30 % and 300 m


def test_length_may_fall_by_20_per_cent_but_no_more():
    assert compare(summary(R=(10, 10000)), summary(R=(8, 8000))) == []
    reasons = compare(summary(R=(10, 10000)), summary(R=(8, 7999)))
    assert len(reasons) == 1 and '10.0 km' in reasons[0] and '8.0 km' in reasons[0]


def test_descents_may_fall_by_10_per_cent_but_no_more():
    assert compare(summary(100), summary(90)) == []
    reasons = compare(summary(100), summary(89))
    assert len(reasons) == 1 and '100' in reasons[0] and '89' in reasons[0]


def test_nothing_live_and_new_resorts_are_never_a_reason():
    assert compare(summary(0), summary(5, R=(1, 100))) == []
    assert compare(summary(R=(1, 5000)), summary(R=(1, 5000), New=(4, 4000))) == []


def test_report_lists_every_resort_with_segments_km_and_change():
    text = report(summary(100, A=(2, 2000), B=(1, 500)), summary(90, A=(3, 3500), C=(4, 1200)))
    rows = {line.split('|')[1].strip(): [c.strip() for c in line.split('|')[2:-1]]
            for line in text.splitlines() if line.startswith('|')}
    assert rows['A'] == ['2', '3', '2.0', '3.5', '+1.5']
    assert rows['B'] == ['1', '0', '0.5', '0.0', '-0.5']
    assert rows['C'] == ['0', '4', '0.0', '1.2', '+1.2']
    assert rows['Total'] == ['3', '7', '2.5', '4.7', '+2.2']
    assert 'Descents: 100 live, 90 new' in text


# ---- the check the build runs: live files from the bucket against the new files on disk

def put(root, key, value):
    f = root / key
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_text(json.dumps(value))


def build(tmp_path, stats=None, st=None, descents=()):
    files = {}
    for name, value in (('segstats', stats), ('studio', st), ('descents', list(descents))):
        if value is not None:
            put(tmp_path / 'new', f'{name}.json', value)
            files[name] = tmp_path / 'new' / f'{name}.json'
    return files


@pytest.fixture
def live(tmp_path, monkeypatch):
    monkeypatch.delenv('GITHUB_STEP_SUMMARY', raising=False)
    site = tmp_path / 'site'
    put(site, 'v/1/segments.json', {'a': seg(5000)})
    put(site, 'v/1/studio.json', studio(a='Hochkar'))
    put(site, 'v/1/descents.json', [descent(1, 'x')])
    manifest = {k: f'v/1/{n}.json' for k, n in (('segstats', 'segments'), ('studio', 'studio'),
                                                ('descents', 'descents'))}
    return LocalClient(site), manifest


def check(live, files, removed=frozenset(), accept=None):
    publish_check.check(live[0], 'b', live[1], files, removed, accept)


def test_check_passes_and_reports_to_the_log_and_the_step_summary(live, tmp_path, monkeypatch, capsys):
    out = tmp_path / 'summary.md'
    out.write_text('before\n')
    monkeypatch.setenv('GITHUB_STEP_SUMMARY', str(out))
    check(live, build(tmp_path, {'a': seg(5000)}, studio(a='Hochkar'), [descent(1, 'x')]))
    assert 'Hochkar' in capsys.readouterr().out
    assert out.read_text().startswith('before\n') and 'Hochkar' in out.read_text()


def test_check_stops_a_build_without_segments(live, tmp_path, capsys):
    with pytest.raises(SystemExit) as e:
        check(live, build(tmp_path, descents=[descent(1, 'x')]))  # the surface stage made nothing
    assert 'Not published' in str(e.value) and 'Hochkar' in capsys.readouterr().out


def test_check_accepts_a_reason_on_one_line(live, tmp_path, monkeypatch, capsys):
    out = tmp_path / 'summary.md'
    monkeypatch.setenv('GITHUB_STEP_SUMMARY', str(out))
    check(live, build(tmp_path), accept='old tracks\n::error::binned')
    log = capsys.readouterr().out
    assert 'old tracks ::error::binned' in log and '\n::error' not in log
    assert 'old tracks ::error::binned' in out.read_text()


def test_a_blank_reason_accepts_nothing(live, tmp_path):
    with pytest.raises(SystemExit):
        check(live, build(tmp_path), accept='  ')


def test_check_takes_removed_tracks_off_the_live_side(live, tmp_path):
    check(live, build(tmp_path, {}, {'segments': {}}), removed=frozenset({'x'}))


def test_live_files_that_are_gone_only_warn(live, tmp_path, capsys):
    (tmp_path / 'site' / 'v' / '1' / 'segments.json').unlink()
    check(live, build(tmp_path))
    assert '::warning::' in capsys.readouterr().out


def test_the_first_publish_passes(live, tmp_path):
    publish_check.check(live[0], 'b', None, build(tmp_path, {'a': seg(10)}, None), frozenset(), None)


def test_a_studio_file_on_one_side_only_compares_both_by_place(live, tmp_path):
    del live[1]['studio']
    check(live, build(tmp_path, {'a': seg(5000)}, studio(a='Hochkar'), [descent(1, 'x')]))


def test_a_resorts_only_track_deleted_by_its_owner_does_not_stop_the_build(tmp_path, monkeypatch):
    monkeypatch.delenv('GITHUB_STEP_SUMMARY', raising=False)
    store = DayStore(str(tmp_path / 'd'), b's' * 32, set())
    visitor = store.create_account('1.1.1.1')
    up = store.add_upload(visitor, '1.1.1.1', b'<gpx>1</gpx>', result(1))['id']
    site = tmp_path / 'site'
    put(site, 'segments.json', {'a': seg(5000)})
    put(site, 'studio.json', studio(a='Hochkar'))
    put(site, 'descents.json', [descent(1, f'day-{up}-0')])
    live = (LocalClient(site), {k: f'{n}.json' for k, n in (('segstats', 'segments'), ('studio', 'studio'),
                                                            ('descents', 'descents'))})
    store.delete_upload(up, visitor)
    check(live, build(tmp_path, {}, {'segments': {}}), removed=frozenset(store.export_all()['removed']))
    with pytest.raises(SystemExit):
        check(live, build(tmp_path, {}, {'segments': {}}))


@pytest.mark.parametrize('removed, line', [(frozenset({'x'}), 1), (frozenset(), 0)])
def test_check_reports_how_many_live_descents_were_set_aside(live, tmp_path, capsys, removed, line):
    check(live, build(tmp_path, {'a': seg(5000)}, studio(a='Hochkar'), [descent(1, 'x')]), removed=removed)
    assert f'Live descents set aside (hidden, binned or deleted): {line}\n' in capsys.readouterr().out


def test_a_bucket_that_cannot_be_read_stops_the_build_without_naming_it(live, tmp_path):
    class Broken:
        def get_object(self, **kw):
            raise ConnectionError('https://secret-account.r2.cloudflarestorage.com refused')

    with pytest.raises(SystemExit) as e:
        publish_check.check(Broken(), 'b', live[1], build(tmp_path), frozenset(), None)
    assert str(e.value) == 'Not published: could not read the live build from the bucket (ConnectionError).'
    assert e.value.__suppress_context__  # no traceback with the endpoint in it


def test_a_build_without_a_feature_the_live_map_has_is_stopped(capsys):
    live = {'version': '1', 'built': 'x', 'previous': '0', 'exported': 'x', 'basemap': 'b', 'basemaplow': 'l', 'tracks': 't', 'routes': 'r', 'sun': 's'}
    publish_check.check_features(live, {'tracks', 'routes', 'sun'}, None)
    publish_check.check_features(None, {'tracks'}, None)
    with pytest.raises(SystemExit, match='lacks routes, sun'):
        publish_check.check_features(live, {'tracks'}, ' ')
    publish_check.check_features(live, {'tracks'}, 'no routes tonight')
    assert '::warning::this build has no routes, sun' in capsys.readouterr().out
