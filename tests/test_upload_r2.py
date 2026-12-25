import hashlib
import io
import json
from pathlib import Path

import pytest

from tools.upload_r2 import LocalClient, prune, publish, r2_client, read_manifest

IMMUTABLE = 'public, max-age=31536000, immutable'


class NotFound(Exception):
    response = {'Error': {'Code': '404'}}


class FakeClient:
    """Records calls in order; objects live in a dict of key -> (body, extra args)."""

    def __init__(self, objects=None, fail_on_upload=None):
        self.objects = dict(objects or {})
        self.calls = []
        self.fail_on_upload = fail_on_upload
        self.uploads = 0

    def upload_file(self, Filename, Bucket, Key, ExtraArgs=None):
        self.uploads += 1
        if self.uploads == self.fail_on_upload:
            raise OSError('network down')
        self.calls.append(('upload', Key, ExtraArgs))
        self.objects[Key] = (Path(Filename).read_bytes(), ExtraArgs)

    def put_object(self, Bucket, Key, Body, **kw):
        self.calls.append(('put', Key, kw))
        self.objects[Key] = (Body, kw)

    def head_object(self, Bucket, Key):
        if Key not in self.objects:
            raise NotFound()
        return {}

    def list_objects_v2(self, Bucket, Prefix='', Delimiter=None, ContinuationToken=None):
        keys = sorted(k for k in self.objects if k.startswith(Prefix))
        if Delimiter:
            prefixes = sorted({Prefix + k[len(Prefix):].split(Delimiter)[0] + Delimiter
                               for k in keys if Delimiter in k[len(Prefix):]})
            return {'CommonPrefixes': [{'Prefix': p} for p in prefixes], 'IsTruncated': False}
        return {'Contents': [{'Key': k} for k in keys], 'IsTruncated': False}

    def delete_objects(self, Bucket, Delete):
        for o in Delete['Objects']:
            self.calls.append(('delete', o['Key'], None))
            self.objects.pop(o['Key'], None)

    def get_object(self, Bucket, Key):
        if Key not in self.objects:
            raise NotFound()
        return {'Body': io.BytesIO(self.objects[Key][0])}


@pytest.fixture
def files(tmp_path):
    out = {}
    for name, fn in [('tracks', 'tracks.pmtiles'), ('descents', 'descents.json'), ('heat', 'heat.pmtiles'),
                     ('basemap', 'basemap.pmtiles'), ('hillshade', 'hillshade.pmtiles')]:
        p = tmp_path / fn
        p.write_bytes(b'x' * 10)
        out[name] = p
    return out


def _split(files):
    return ({k: files[k] for k in ('tracks', 'descents', 'heat')},
            {k: files[k] for k in ('basemap', 'hillshade')})


def test_publish_order(files):
    c = FakeClient()
    own, base = _split(files)
    m = publish(c, 'b', '20261206-1200-abc1234', own, 'k' * 12, base)
    keys = [k for _, k, _ in c.calls]
    assert keys[-1] == 'latest.json' and keys.count('latest.json') == 1
    assert {k for k in keys[:-1]} == {'v/20261206-1200-abc1234/tracks.pmtiles',
                                     'v/20261206-1200-abc1234/descents.json',
                                     'v/20261206-1200-abc1234/heat.pmtiles',
                                     'v/20261206-1200-abc1234/hashes.json',
                                     'v/20261206-1200-abc1234/manifest.json',
                                     f'base/{"k" * 12}/basemap.pmtiles', f'base/{"k" * 12}/hillshade.pmtiles'}
    latest = c.calls[-1][2]
    assert latest['CacheControl'] == 'public, max-age=60' and latest['ContentType'] == 'application/json'
    assert keys[-2] == 'v/20261206-1200-abc1234/manifest.json'
    assert c.calls[-2][2]['CacheControl'] == 'public, max-age=60'  # an undo rewrites it
    for kind, key, extra in c.calls[:-2]:
        assert extra['CacheControl'] == IMMUTABLE
        assert extra['ContentType'] == ('application/json' if key.endswith('.json') else 'application/vnd.pmtiles')
    body = json.loads(c.objects['latest.json'][0])
    assert body == m
    assert m['tracks'] == 'v/20261206-1200-abc1234/tracks.pmtiles'
    assert m['basemap'] == f'base/{"k" * 12}/basemap.pmtiles'
    assert m['glyphs'] == 'assets/fonts/{fontstack}/{range}.pbf' and m['sprite'] == 'assets/sprites/v4/light'
    assert m['built'].endswith('Z')


def test_publish_failure_keeps_manifest(files):
    c = FakeClient(fail_on_upload=2)
    own, base = _split(files)
    with pytest.raises(OSError):
        publish(c, 'b', 'v1', own, 'k' * 12, base)
    assert 'latest.json' not in c.objects


def test_basemap_reused(files):
    key = 'a' * 12
    c = FakeClient({f'base/{key}/basemap.pmtiles': (b'', {}), f'base/{key}/hillshade.pmtiles': (b'', {})})
    own, _ = _split(files)
    m = publish(c, 'b', 'v1', own, key, {'basemap': None, 'hillshade': None})
    assert not any(k.startswith('base/') for kind, k, _ in c.calls if kind == 'upload')
    assert m['basemap'] == f'base/{key}/basemap.pmtiles' and m['hillshade'] == f'base/{key}/hillshade.pmtiles'


def test_publish_without_basemap(files):
    c = FakeClient()
    own, _ = _split(files)
    m = publish(c, 'b', 'v1', own, 'b' * 12, {'basemap': None, 'hillshade': None})
    assert 'basemap' not in m and 'hillshade' not in m


def test_publish_assets_once(files, tmp_path):
    assets = tmp_path / 'assets'
    (assets / 'fonts' / 'Noto Sans Regular').mkdir(parents=True)
    (assets / 'fonts' / 'Noto Sans Regular' / '0-255.pbf').write_bytes(b'g')
    (assets / 'sprites' / 'v4').mkdir(parents=True)
    (assets / 'sprites' / 'v4' / 'light.png').write_bytes(b'p')
    own, base = _split(files)
    c = FakeClient()
    publish(c, 'b', 'v1', own, 'k' * 12, base, assets_dir=assets, assets_id='abc')
    up = {k: e for kind, k, e in c.calls if kind == 'upload'}
    assert up['assets/fonts/Noto Sans Regular/0-255.pbf']['ContentType'] == 'application/x-protobuf'
    assert up['assets/sprites/v4/light.png']['ContentType'] == 'image/png'
    assert 'assets/.abc' in c.objects
    n = len(c.calls)
    publish(c, 'b', 'v2', own, 'k' * 12, base, assets_dir=assets, assets_id='abc')
    assert not any(k.startswith('assets/') for _, k, _ in c.calls[n:])


def test_prune_keeps_two():
    objs = {f'v/{v}/{f}': (b'', {}) for v in ('20261201-0000-a', '20261202-0000-b', '20261203-0000-c')
            for f in ('tracks.pmtiles', 'descents.json')}
    objs.update({f'v/{v}/manifest.json': (b'{}', {}) for v in ('20261201-0000-a', '20261202-0000-b', '20261203-0000-c')})
    objs.update({'base/k/basemap.pmtiles': (b'', {}), 'assets/fonts/x.pbf': (b'', {}), 'latest.json': (b'{}', {})})
    c = FakeClient(objs)
    deleted = prune(c, 'b', 2)
    assert deleted == ['v/20261201-0000-a/']
    assert sorted(c.objects) == sorted(k for k in objs if not k.startswith('v/20261201-0000-a/'))
    assert not any(k.startswith(('base/', 'assets/')) for kind, k, _ in c.calls if kind == 'delete')


def test_prune_old_basemaps():
    objs = {'base/old/basemap.pmtiles': (b'', {}), 'base/new/basemap.pmtiles': (b'', {}),
            'v/20261201-0000-a/manifest.json': (b'{}', {})}
    c = FakeClient(objs)
    assert prune(c, 'b', 2, keep_base={'new'}) == ['base/old/']
    assert sorted(c.objects) == ['base/new/basemap.pmtiles', 'v/20261201-0000-a/manifest.json']


def test_prune_keeps_every_base_named():
    objs = {f'base/{k}/basemap.pmtiles': (b'', {}) for k in ('old', 'prev', 'new')}
    c = FakeClient(objs)
    assert prune(c, 'b', 2, keep_base={'prev', 'new'}) == ['base/old/']
    assert sorted(c.objects) == ['base/new/basemap.pmtiles', 'base/prev/basemap.pmtiles']


def test_prune_drops_every_manifest_first():
    """A prune that stops half way must leave no manifest naming a file it deleted."""
    versions = ('20261201-0000-a', '20261202-0000-b', '20261203-0000-c', '20261204-0000-d')
    objs = {f'v/{v}/{f}': (b'{}', {}) for v in versions for f in ('descents.json', 'manifest.json', 'tracks.pmtiles')}
    c = FakeClient(objs)
    prune(c, 'b', 2)
    deleted = [k for kind, k, _ in c.calls if kind == 'delete']
    assert sorted(deleted[:2]) == [f'v/{v}/manifest.json' for v in versions[:2]]
    assert sorted(deleted[2:]) == [f'v/{v}/{f}' for v in versions[:2] for f in ('descents.json', 'tracks.pmtiles')]


def test_read_manifest(tmp_path):
    assert read_manifest(FakeClient(), 'b') is None
    m = {'version': 'v1', 'basemap': 'base/k/basemap.pmtiles'}
    assert read_manifest(FakeClient({'latest.json': (json.dumps(m).encode(), {})}), 'b') == m
    local = LocalClient(tmp_path)
    assert read_manifest(local, 'b') is None
    (tmp_path / 'latest.json').write_text(json.dumps(m))
    assert read_manifest(local, 'b') == m


def test_local_client_publishes_a_tree(files, tmp_path):
    root = tmp_path / 'site'
    own, base = _split(files)
    c = LocalClient(root)
    publish(c, 'b', 'v1', own, 'k' * 12, base)
    assert json.loads((root / 'latest.json').read_text())['tracks'] == 'v/v1/tracks.pmtiles'
    assert (root / 'v' / 'v1' / 'heat.pmtiles').exists()
    publish(c, 'b', 'v2', own, 'k' * 12, {'basemap': None, 'hillshade': None})
    publish(c, 'b', 'v3', own, 'k' * 12, {'basemap': None, 'hillshade': None})
    assert prune(c, 'b', 1) == ['v/v1/']  # v2 stays: it is where "back" goes from v3
    # v3's files are v1's bytes, so v1's addresses stay, without its manifest
    assert sorted(p.name for p in (root / 'v' / 'v1').iterdir()) == ['descents.json', 'heat.pmtiles', 'tracks.pmtiles']
    assert (root / 'base' / ('k' * 12)).exists()


def test_r2_client_sends_checksums_only_when_required(monkeypatch):
    import boto3
    seen = {}
    monkeypatch.setattr(boto3, 'client', lambda *a, **kw: seen.update(kw))
    for k in ('R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY'):
        monkeypatch.setenv(k, 'test')
    r2_client()
    cfg = seen['config']
    assert cfg.request_checksum_calculation == 'when_required'
    assert cfg.response_checksum_validation == 'when_required'
    assert seen['endpoint_url'] == 'https://test.r2.cloudflarestorage.com'


def test_publish_reports_each_upload(files, capsys):
    own, base = _split(files)
    publish(FakeClient(), 'b', 'v1', own, 'k' * 12, base)
    out = capsys.readouterr().out
    assert 'v/v1/tracks.pmtiles' in out and 'MB' in out


def test_publish_links_set_manifest_entries_without_uploading(files):
    c = FakeClient()
    own, base = _split(files)
    m = publish(c, 'b', 'v1', own, 'k' * 12, base, links={'euhillshade': 'europe/hillshade/v1/{z}/{x}/{y}.png'})
    assert m['euhillshade'] == 'europe/hillshade/v1/{z}/{x}/{y}.png'
    assert not any('europe/' in k for kind, k, _ in c.calls if kind == 'upload')


def test_prune_never_deletes_the_live_build():
    versions = ('20261201-0000-a', '20261202-0000-b', '20261203-0000-c', '20261204-0000-d')
    objs = {f'v/{v}/manifest.json': (b'{}', {}) for v in versions}
    objs['latest.json'] = (json.dumps({'version': versions[0]}).encode(), {})
    c = FakeClient(objs)
    assert prune(c, 'b', 2) == ['v/20261202-0000-b/']
    assert 'v/20261201-0000-a/manifest.json' in c.objects


def test_prune_keeps_the_basemaps_of_kept_builds():
    objs = {f'base/{k}/basemap.pmtiles': (b'', {}) for k in ('gone', 'a', 'b', 'c')}
    for v, base in [('1', 'gone'), ('2', 'a'), ('3', 'b'), ('4', 'c')]:
        m = {'version': v, 'basemap': f'base/{base}/basemap.pmtiles'}
        objs[f'v/{v}/manifest.json'] = (json.dumps(m).encode(), {})
    c = FakeClient(objs)
    assert prune(c, 'b', 3, keep_base={'c'}) == ['v/1/', 'base/gone/']


def test_prune_counts_only_builds_with_a_manifest():
    objs = {f'v/{v}/manifest.json': (b'{}', {}) for v in ('1', '2', '4')}
    objs.update({f'v/{v}/tracks.pmtiles': (b'', {}) for v in ('0', '1', '2', '3', '4', '5')})
    objs['latest.json'] = (json.dumps({'version': '0'}).encode(), {})  # live, published before manifests
    c = FakeClient(objs)
    assert prune(c, 'b', 3) == ['v/3/', 'v/5/']  # the failed uploads take none of the three places
    assert {k.split('/')[1] for k in c.objects if k.startswith('v/')} == {'0', '1', '2', '4'}


def test_same_bytes_keep_the_live_address(files, capsys):
    c = FakeClient()
    files['routes'] = files['tracks'].with_name('routes.json')
    files['routes'].write_bytes(b'{}')
    own = {k: files[k] for k in ('tracks', 'descents', 'routes')}
    none = {'basemap': None, 'hillshade': None}
    publish(c, 'b', 'v1', own, 'k', none)
    files['tracks'].write_bytes(b'new tracks')
    n = len(c.calls)
    m = publish(c, 'b', 'v2', own, 'k', none)
    assert m['routes'] == 'v/v1/routes.json' and m['descents'] == 'v/v1/descents.json'
    assert m['tracks'] == 'v/v2/tracks.pmtiles'
    assert [k for kind, k, _ in c.calls[n:] if kind == 'upload'] == ['v/v2/tracks.pmtiles']
    hashes = json.loads(c.objects['v/v2/hashes.json'][0])
    assert hashes == {name: hashlib.sha256(path.read_bytes()).hexdigest() for name, path in own.items()}
    assert 'unchanged' in capsys.readouterr().out
    n = len(c.calls)  # a reused file is reused again, at its first address
    assert publish(c, 'b', 'v3', own, 'k', none)['routes'] == 'v/v1/routes.json'
    assert not [k for kind, k, _ in c.calls[n:] if kind == 'upload']


def test_a_live_build_without_hashes_is_uploaded_whole(files):
    c = FakeClient()
    own, _ = _split(files)
    none = {'basemap': None, 'hillshade': None}
    publish(c, 'b', 'v1', own, 'k', none)
    del c.objects['v/v1/hashes.json']  # published before builds wrote their hashes
    m = publish(c, 'b', 'v2', own, 'k', none)
    assert m['tracks'] == 'v/v2/tracks.pmtiles' and m['heat'] == 'v/v2/heat.pmtiles'


@pytest.mark.parametrize('body', [b'{"tracks": "ab', b'\xff\xfe', b'[]'])
def test_hashes_that_do_not_parse_count_as_none(files, capsys, body):
    c = FakeClient()
    own, _ = _split(files)
    none = {'basemap': None, 'hillshade': None}
    publish(c, 'b', 'v1', own, 'k', none)
    c.objects['v/v1/hashes.json'] = (body, {})
    m = publish(c, 'b', 'v2', own, 'k', none)
    assert m['tracks'] == 'v/v2/tracks.pmtiles' and m['heat'] == 'v/v2/heat.pmtiles'
    assert 'warning: v/v1/hashes.json does not parse' in capsys.readouterr().err
    assert json.loads(c.objects['v/v2/hashes.json'][0]).keys() == own.keys()


def test_the_apps_manifest_and_this_one_name_the_same_keys():
    import re
    from pathlib import Path
    from tools.upload_r2 import Manifest
    ts = (Path(__file__).resolve().parent.parent / 'frontend/src/map/manifest.ts').read_text(encoding='utf-8')
    body = ts.split('export interface Manifest {', 1)[1].split('\n}', 1)[0]
    app = set(re.findall(r'^\s+(\w+)\??:', body, re.M))
    assert app == set(Manifest.__annotations__) - {'undone', 'speed'}  # for the build only
