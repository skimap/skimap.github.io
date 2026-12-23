import json

import pytest

from tools import undo_build, upload_r2
from tools.upload_r2 import LocalClient, kept_manifests, publish, prune, undo_target

A, B, C, D = ('20261201-0000-a', '20261202-0000-b', '20261203-0000-c', '20261204-0000-d')
E = '20261205-0000-e'


@pytest.fixture
def site(tmp_path):
    return tmp_path / 'site'


def build(site, version, base='k', same=(), **kw):
    """One publish of a small build, as build_tiles does it. `same` names files whose bytes every build
    has alike."""
    src = site.parent / 'src' / version
    src.mkdir(parents=True, exist_ok=True)
    files = {}
    for name, fn in [('tracks', 'tracks.pmtiles'), ('descents', 'descents.json'),
                     *((n, f'{n}.json') for n in same)]:
        files[name] = src / fn
        files[name].write_bytes(name.encode() if name in same else version.encode())
    base_file = src / 'basemap.pmtiles'
    base_file.write_bytes(b'b')
    m = publish(LocalClient(site), 'b', version, files, base, {'basemap': base_file},
                links={'euhillshade': 'europe/hillshade/v1/{z}/{x}/{y}.png'}, **kw)
    prune(LocalClient(site), 'b', 3, keep_base={base})
    return m


def latest(site):
    return json.loads((site / 'latest.json').read_text())


def own(site, version):
    return json.loads((site / 'v' / version / 'manifest.json').read_text())


def undo(site, version):
    undo_build.main(['--from', version, '--local', str(site)])


def refused(site, version):
    before = (site / 'latest.json').read_bytes()
    marks = {p: p.read_bytes() for p in site.glob('v/*/manifest.json')}
    with pytest.raises(SystemExit) as e:
        undo(site, version)
    assert e.value.code not in (0, None)
    assert (site / 'latest.json').read_bytes() == before
    assert {p: p.read_bytes() for p in site.glob('v/*/manifest.json')} == marks
    return str(e.value.code)


def test_each_publish_names_the_way_back(site):
    assert 'previous' not in build(site, A)
    assert build(site, B)['previous'] == A
    assert build(site, C)['previous'] == B
    assert own(site, C) == latest(site)
    assert list(kept_manifests(LocalClient(site), 'b')) == [A, B, C]


def test_undo_target_skips_undone_and_newer_builds():
    manifests = {A: {}, B: {'undone': 'x'}, C: {}, D: {}}
    assert undo_target(manifests, C) == A
    assert undo_target(manifests, A) is None


def test_a_fourth_publish_prunes_the_oldest_only(site):
    for v in (A, B, C, D):
        build(site, v)
    assert sorted(p.name for p in (site / 'v').iterdir()) == [B, C, D]


def test_undo_twice_then_publish(site):
    for v in (A, B, C):
        build(site, v)
    built_b = own(site, B)['built']
    undo(site, C)
    m = latest(site)
    assert m['version'] == B and m['built'] == built_b and m['previous'] == A
    assert m['paused'].endswith('Z') and len(m['paused']) == 20
    assert own(site, C)['undone'] == m['paused']
    assert 'paused' not in own(site, B) and 'undone' not in own(site, B)
    undo(site, B)
    m = latest(site)
    assert m['version'] == A and m['paused'] and 'previous' not in m
    assert 'undone' in own(site, B)
    d = build(site, D)
    assert d['previous'] == A and 'paused' not in d
    # A is older than the three newest, but it is where "back" goes from D
    assert (site / 'v' / A).is_dir()
    undo(site, D)
    assert latest(site)['version'] == A


def test_publish_after_an_undo_goes_back_to_what_was_live(site):
    for v in (A, B, C):
        build(site, v)
    undo(site, C)
    d = build(site, D)
    assert d['previous'] == B and 'paused' not in d


def test_undo_refuses_a_version_that_is_not_live(site):
    for v in (A, B, C):
        build(site, v)
    said = refused(site, B)
    assert B in said and C in said


def test_undo_refuses_without_an_older_build(site):
    build(site, A)
    assert 'no earlier' in refused(site, A)


def test_undo_refuses_on_an_empty_bucket(site):
    with pytest.raises(SystemExit) as e:
        undo(site, A)
    assert e.value.code not in (0, None) and not (site / 'latest.json').exists()


@pytest.mark.parametrize('gone', ['v/%s/descents.json' % B, 'base/k/basemap.pmtiles'])
def test_undo_refuses_when_a_file_of_the_target_is_gone(site, gone):
    for v in (A, B, C):
        build(site, v)
    (site / gone).unlink()
    assert gone in refused(site, C)


def test_undo_refuses_when_a_build_publishes_while_it_checks(site, monkeypatch):
    for v in (A, B):
        build(site, v)
    real = undo_build._missing

    def publish_meanwhile(client, bucket, manifest):
        build(site, C)
        return real(client, bucket, manifest)

    monkeypatch.setattr(undo_build, '_missing', publish_meanwhile)
    with pytest.raises(SystemExit):
        undo(site, B)
    assert latest(site)['version'] == C and 'paused' not in latest(site)
    assert 'undone' not in own(site, B)


def test_first_publish_over_an_older_bucket_stores_the_live_manifest(site):
    (site / 'v' / A).mkdir(parents=True)
    for fn in ('tracks.pmtiles', 'descents.json'):
        (site / 'v' / A / fn).write_bytes(b'x')
    old = {'version': A, 'tracks': f'v/{A}/tracks.pmtiles', 'descents': f'v/{A}/descents.json',
           'built': '2026-12-01T00:00:00Z'}
    (site / 'latest.json').write_text(json.dumps(old))
    assert build(site, B)['previous'] == A
    assert own(site, A) == old
    undo(site, B)
    assert latest(site)['version'] == A and latest(site)['built'] == old['built']


def test_publish_refuses_when_the_live_map_changed_since_the_build_started(site):
    for v in (A, B):
        build(site, v)
    started = (B, None)
    undo(site, B)
    before = (site / 'latest.json').read_bytes()
    with pytest.raises(SystemExit) as e:
        build(site, C, started=started)
    assert e.value.code not in (0, None)
    assert (site / 'latest.json').read_bytes() == before
    assert not (site / 'v' / C).exists()


def test_publish_refuses_an_undo_that_happens_during_the_uploads(site):
    for v in (A, B):
        build(site, v)

    class UndoDuringUpload(LocalClient):
        done = False

        def upload_file(self, *a, **k):
            super().upload_file(*a, **k)
            if not self.done:
                self.done = True
                undo(site, B)

    src = site.parent / 'tracks.pmtiles'
    src.write_bytes(b'x')
    with pytest.raises(SystemExit):
        publish(UndoDuringUpload(site), 'b', C, {'tracks': src}, 'k', {}, started=(B, None))
    assert latest(site)['version'] == A
    assert not (site / 'v' / C / 'manifest.json').exists()


class LatestWriteFails(LocalClient):
    def put_object(self, Bucket, Key, Body, **kw):
        if Key == 'latest.json':
            raise OSError('network down')
        super().put_object(Bucket, Key, Body, **kw)


def test_a_build_that_never_went_live_is_not_a_way_back(site):
    for v in (A, B):
        build(site, v)
    src = site.parent / 'tracks.pmtiles'
    src.write_bytes(b'x')
    with pytest.raises(OSError):
        publish(LatestWriteFails(site), 'b', C, {'tracks': src}, 'k', {})
    assert (site / 'v' / C / 'manifest.json').exists()
    assert build(site, D)['previous'] == B
    assert list(kept_manifests(LocalClient(site), 'b')) == [A, B, D]
    assert sorted(p.name for p in (site / 'v').iterdir()) == [A, B, D]


def test_taken_back_builds_keep_their_manifest(site):
    for v in (A, B, C):
        build(site, v)
    undo(site, C)
    build(site, D)
    assert own(site, C)['undone']


def test_the_changed_map_check_is_right_before_the_manifests(site, monkeypatch):
    for v in (A, B):
        build(site, v)
    (site / 'v' / A / 'manifest.json').unlink()
    real = upload_r2.kept_manifests

    def undo_while_listing(client, bucket):
        out = real(client, bucket)
        monkeypatch.setattr(upload_r2, 'kept_manifests', real)
        upload_r2.write_manifest(client, bucket, 'latest.json', {**own(site, B), 'paused': '2026-12-02T01:00:00Z'})
        return out

    monkeypatch.setattr(upload_r2, 'kept_manifests', undo_while_listing)
    src = site.parent / 'tracks.pmtiles'
    src.write_bytes(b'x')
    with pytest.raises(SystemExit):
        publish(LocalClient(site), 'b', C, {'tracks': src}, 'k', {}, started=(B, None))
    assert latest(site)['paused'] and not (site / 'v' / C / 'manifest.json').exists()


@pytest.mark.parametrize('broken', ['r2_client', 'read_manifest'])
def test_a_bucket_failure_is_told_without_naming_the_bucket(monkeypatch, broken):
    def refuse(*a, **kw):
        raise ConnectionError('https://secret-account.r2.cloudflarestorage.com refused')

    monkeypatch.setenv('R2_BUCKET', 'b')
    monkeypatch.setattr(undo_build, 'r2_client', lambda: object())
    monkeypatch.setattr(undo_build, broken, refuse)
    with pytest.raises(SystemExit) as e:
        undo_build.main(['--from', A])
    assert str(e.value) == 'Not put back: could not work with the bucket (ConnectionError).'
    assert e.value.__suppress_context__  # no traceback with the endpoint in it


def test_prune_keeps_an_old_file_still_named(site):
    for v in (A, B, C, D, E):
        build(site, v, same=('routes',))
    assert latest(site)['routes'] == f'v/{A}/routes.json'
    assert sorted(p.name for p in (site / 'v' / A).iterdir()) == ['routes.json']
    assert not (site / 'v' / B).exists()
    assert list(kept_manifests(LocalClient(site), 'b')) == [C, D, E]
    assert prune(LocalClient(site), 'b', 3) == []  # nothing left to delete, nothing reported


def test_undo_after_reuse_finds_every_file(site):
    for v in (A, B, C, D):
        build(site, v, same=('routes',))
    undo(site, D)
    m = latest(site)
    assert m['version'] == C and m['routes'] == f'v/{A}/routes.json'
    assert all((site / p).is_file() for p in upload_r2.named_files(m))
    d = build(site, E, same=('routes',))  # compares with the build that was put back
    assert d['routes'] == f'v/{A}/routes.json' and d['tracks'] == f'v/{E}/tracks.pmtiles'
    undo(site, E)
    assert latest(site)['version'] == C


def test_a_reused_file_gone_from_the_bucket_is_uploaded_again(site):
    build(site, A, same=('routes',))
    (site / 'v' / A / 'routes.json').unlink()
    assert build(site, B, same=('routes',))['routes'] == f'v/{B}/routes.json'
    assert (site / 'v' / B / 'routes.json').read_bytes() == b'routes'
