"""Versioned uploads to Cloudflare R2 (or a local folder laid out the same way).

Layout in the bucket:
    v/<version>/tracks.pmtiles, descents.json, heat.pmtiles   one folder per track build
    v/<version>/hashes.json                                   {name: sha256} of that build's files
    routes/eu/<hash>.json                                     per-area route files, content-addressed, pruned by build_tiles
    v/<version>/manifest.json                                 that build's own manifest: what an undo writes back
    base/<area>-<build>/basemap.pmtiles, hillshade.pmtiles    reused while it covers the tracks, until it ages out
    base/<area>-<build>/basemaplow.pmtiles                    its far-out zooms, small: what a phone opens the map with
    base/<area>-<build>/area.json                             the squares and zooms it was cut for
    assets/fonts/..., assets/sprites/v4/light*                glyphs and icons for the style
    t/<ski area>.jpg, t/pictures.json                         pictures for the areas' own pages (tools/area_pictures.py)
    latest.json                                               the manifest, written last
A file with the same bytes as the live build's is not uploaded again: the new manifest names the live address, so
phones that hold it fetch nothing. A manifest may therefore name files in older builds' folders.
`exported` is when the tracks of the build left the day server.
The manifest's optional `previous` names the build an undo would go back to, `paused` is the time of the
undo that put this build back, and `undone` (only in a build's own manifest) the time it was taken back.
A basemap cut that outlasts its build is swapped into that build's manifest afterwards (swap_base).
"""
import hashlib
import io
import json
import os
import shutil
import sys
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import NotRequired, TypedDict

IMMUTABLE = 'public, max-age=31536000, immutable'
MANIFEST_CACHE = 'public, max-age=60'
ASSETS_CACHE = 'public, max-age=86400'
CONTENT_TYPES = {'.pmtiles': 'application/vnd.pmtiles', '.json': 'application/json',
                 '.pbf': 'application/x-protobuf', '.png': 'image/png', '.jpg': 'image/jpeg'}
GLYPHS = 'assets/fonts/{fontstack}/{range}.pbf'
SPRITE = 'assets/sprites/v4/light'
# Manifest entries that are not one file in the bucket. Templates (with "{") are not either.
# Raise it (and MANIFEST_FORMAT in frontend/src/map/manifest.ts) when older apps cannot read a build's files any more:
# they then ask for the newer app instead of showing a broken map.
FORMAT = 1
NOT_FILES = ('format', 'version', 'built', 'exported', 'previous', 'paused', 'undone', 'glyphs', 'sprite')


class Manifest(TypedDict):
    format: NotRequired[int]
    version: str
    tracks: str
    descents: str
    heat: NotRequired[str]
    surface: NotRequired[str]
    segments: NotRequired[str]
    skiareas: NotRequired[str]
    segstats: NotRequired[str]
    routes: NotRequired[str]
    routeseu: NotRequired[str]
    speed: NotRequired[str]
    sun: NotRequired[str]
    offline: NotRequired[str]
    basemap: NotRequired[str]
    basemaplow: NotRequired[str]
    hillshade: NotRequired[str]
    eustatus: NotRequired[str]
    europe: NotRequired[str]
    areas: NotRequired[str]
    suneu: NotRequired[str]
    euhillshade: NotRequired[str]
    resorts: NotRequired[str]
    huts: NotRequired[str]
    studio: NotRequired[str]
    glyphs: str
    sprite: str
    built: str
    exported: NotRequired[str]
    previous: NotRequired[str]
    paused: NotRequired[str]
    undone: NotRequired[str]


def utc_now() -> str:
    return datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')


def r2_client():
    import boto3
    from botocore.config import Config
    # boto3 1.36+ adds CRC checksums to every upload by default, which R2 does not fully support.
    # connections for the threads that read side by side (tools.europe_sun.READ_WORKERS): with fewer, urllib3
    # warns into the public log, naming the endpoint
    config = Config(request_checksum_calculation='when_required', response_checksum_validation='when_required',
                    max_pool_connections=16)
    return boto3.client('s3', endpoint_url=f'https://{os.environ["R2_ACCOUNT_ID"]}.r2.cloudflarestorage.com',
                        aws_access_key_id=os.environ['R2_ACCESS_KEY_ID'],
                        aws_secret_access_key=os.environ['R2_SECRET_ACCESS_KEY'],
                        region_name='auto', config=config)


@contextmanager
def bucket_errors(failed: str):
    """Around work on the bucket: an error's text holds the endpoint and the workflow's log is public, so
    exit with `failed` and only the error's type, without a traceback."""
    try:
        yield
    except Exception as e:
        raise SystemExit(f'{failed} ({type(e).__name__}).') from None


def _content_type(path: Path | str) -> str:
    return CONTENT_TYPES.get(Path(path).suffix, 'application/octet-stream')


def _exists(client, bucket: str, key: str) -> bool:
    try:
        client.head_object(Bucket=bucket, Key=key)
        return True
    except Exception as e:  # botocore ClientError, or LocalClient's NotFound
        code = getattr(e, 'response', {}).get('Error', {}).get('Code')
        if code in ('404', 'NoSuchKey', 'NotFound'):
            return False
        raise


def _get_json(client, bucket: str, key: str) -> dict | None:
    """The JSON object at key, or None when there is none."""
    try:
        body = client.get_object(Bucket=bucket, Key=key)['Body'].read()
    except Exception as e:  # botocore ClientError, or LocalClient's NotFound
        if getattr(e, 'response', {}).get('Error', {}).get('Code') in ('404', 'NoSuchKey', 'NotFound'):
            return None
        raise
    return json.loads(body)


def write_manifest(client, bucket: str, key: str, manifest: dict):
    client.put_object(Bucket=bucket, Key=key, Body=json.dumps(manifest, indent=1).encode(),
                      ContentType='application/json', CacheControl=MANIFEST_CACHE)


def own_key(version: str) -> str:
    return f'v/{version}/manifest.json'


def _hashes_key(version: str) -> str:
    return f'v/{version}/hashes.json'


def named_files(manifest: dict) -> list[str]:
    """The keys of every single file a manifest names."""
    return [v for k, v in manifest.items() if k not in NOT_FILES and '{' not in v]


def live_state(manifest: dict | None) -> tuple[str | None, str | None]:
    """What tells a running build whether the live map changed under it: (version, paused)."""
    return (manifest or {}).get('version'), (manifest or {}).get('paused')


def _stop_if_changed(client, bucket: str, started: tuple[str | None, str | None] | None):
    if started is not None and live_state(read_manifest(client, bucket)) != started:
        raise SystemExit('Not published: the live map changed while this build was running (put back with '
                         '"Back to the previous map", or another build). latest.json is as it was.')


def _upload(client, bucket: str, path: Path, key: str, cache: str = IMMUTABLE, quiet: bool = False):
    if not quiet:
        print(f'uploading {key} ({path.stat().st_size / 1e6:.1f} MB)', flush=True)
    client.upload_file(Filename=str(path), Bucket=bucket, Key=key,
                       ExtraArgs={'ContentType': _content_type(path), 'CacheControl': cache})


def _drop_never_live(client, bucket: str, live: dict | None):
    """A build writes its own manifest just before latest.json. If that switch never happened, the build is
    newer than the live one and not marked `undone`: take its manifest away, so nothing goes back to it."""
    newer = [v for v, m in kept_manifests(client, bucket).items()
             if (live is None or v > live['version']) and not m.get('undone')]
    if newer:
        client.delete_objects(Bucket=bucket, Delete={'Objects': [{'Key': own_key(v)} for v in newer]})


def _hashes(client, bucket: str, version: str) -> dict:
    """That build's hashes.json; one that does not parse counts as none, so everything is uploaded."""
    try:
        hashes = _get_json(client, bucket, _hashes_key(version))
        if hashes is None or isinstance(hashes, dict):
            return hashes or {}
    except ValueError:
        pass
    print(f'warning: {_hashes_key(version)} does not parse, counting it as empty', file=sys.stderr)
    return {}


def _upload_changed(client, bucket: str, version: str, files: dict[str, Path]) -> dict[str, str]:
    """name -> address for `files`: the live build's address where that holds the same bytes, else uploaded
    under this version. Writes this build's hashes.json for the next one to compare with."""
    live = read_manifest(client, bucket) or {}
    known = _hashes(client, bucket, live['version']) if live else {}
    addresses, hashes = {}, {}
    for name, path in files.items():
        with open(path, 'rb') as f:
            hashes[name] = hashlib.file_digest(f, 'sha256').hexdigest()
        key = live.get(name)
        if key and known.get(name) == hashes[name] and _exists(client, bucket, key):
            print(f'unchanged, kept at {key}', flush=True)
        else:
            key = f'v/{version}/{path.name}'
            _upload(client, bucket, path, key)
        addresses[name] = key
    client.put_object(Bucket=bucket, Key=_hashes_key(version), Body=json.dumps(hashes).encode(),
                      ContentType='application/json', CacheControl=IMMUTABLE)
    return addresses


def publish(client, bucket: str, version: str, files: dict[str, Path], base_key: str,
            base_files: dict[str, Path | None], assets_dir: Path | None = None,
            assets_id: str | None = None, links: dict[str, str] | None = None,
            started: tuple[str | None, str | None] | None = None) -> Manifest:
    """Upload everything, then switch latest.json. Any failed upload raises before the switch,
    so a partial build is never visible. `links` are manifest entries naming what is already in the
    bucket (the European hillshade tile template). With `started` (live_state() when the build began),
    nothing is switched if the live map has changed since."""
    _stop_if_changed(client, bucket, started)
    manifest: dict = {'format': FORMAT, 'version': version, **_upload_changed(client, bucket, version, files)}
    for name, path in base_files.items():
        key = f'base/{base_key}/{name}.pmtiles'
        if path is not None:
            _upload(client, bucket, path, key)
            manifest[name] = key
        elif _exists(client, bucket, key):
            manifest[name] = key
    if assets_dir is not None:
        marker = f'assets/.{assets_id}'
        if not _exists(client, bucket, marker):
            assets = sorted(p for p in assets_dir.rglob('*') if p.is_file())
            print(f'uploading {len(assets)} font and icon files', flush=True)
            for f in assets:
                _upload(client, bucket, f, f'assets/{f.relative_to(assets_dir).as_posix()}', ASSETS_CACHE, quiet=True)
            client.put_object(Bucket=bucket, Key=marker, Body=b'', ContentType='text/plain')
    manifest.update(links or {})
    manifest.update({'glyphs': GLYPHS, 'sprite': SPRITE, 'built': utc_now()})
    live = read_manifest(client, bucket)
    _drop_never_live(client, bucket, live)
    if live and _get_json(client, bucket, own_key(live['version'])) is None:
        write_manifest(client, bucket, own_key(live['version']), live)  # published before builds kept their own
    back = undo_target(kept_manifests(client, bucket), version)
    if back:
        manifest['previous'] = back
    _stop_if_changed(client, bucket, started)  # again, last: the uploads take minutes
    write_manifest(client, bucket, own_key(version), manifest)
    write_manifest(client, bucket, 'latest.json', manifest)
    return manifest


def put_area(client, bucket: str, base_key: str, area: dict):
    """What the basemap of base_key holds, for the next build to tell whether it must be cut again."""
    client.put_object(Bucket=bucket, Key=f'base/{base_key}/area.json', Body=json.dumps(area).encode(),
                      ContentType='application/json', CacheControl=IMMUTABLE)


def swap_base(client, bucket: str, version: str, key: str, base_files: dict[str, Path | None],
              offline: Path) -> bool:
    """Give the published build `version` the basemap `key` in place of the one it went out with: upload its
    files and the offline index made for it, then, only while that build is live and was not put back
    there by an undo, rewrite its manifests. False when the live map is another one."""
    for name, path in base_files.items():
        if path is not None:
            _upload(client, bucket, path, f'base/{key}/{name}.pmtiles')
    changed = {name: f'base/{key}/{name}.pmtiles' for name in base_files}
    changed['offline'] = f'v/{version}/offline-{key}.json'
    _upload(client, bucket, offline, changed['offline'])
    # A swap may stop anywhere, so until both manifests name the new index no hash is on record for it:
    # the next build then uploads its own instead of keeping an address that may hold the old one.
    hashes = _hashes(client, bucket, version)
    hashes.pop('offline', None)

    def write_hashes():
        client.put_object(Bucket=bucket, Key=_hashes_key(version), Body=json.dumps(hashes).encode(),
                          ContentType='application/json', CacheControl=IMMUTABLE)

    write_hashes()
    own = _get_json(client, bucket, own_key(version))
    live = read_manifest(client, bucket)  # last before the writes: an undo must not be written over
    if live_state(live) != (version, None) or (own or {}).get('undone'):
        return False
    for target, manifest in ((own_key(version), own or live), ('latest.json', live)):
        kept = {k: v for k, v in manifest.items() if not str(v).startswith('base/')}  # no file of the basemap before it
        write_manifest(client, bucket, target, {**kept, **changed})
    hashes['offline'] = hashlib.sha256(offline.read_bytes()).hexdigest()
    write_hashes()
    return True


def _pages(client, bucket: str, prefix: str, delimiter: str | None = None):
    token = None
    while True:
        kw = {'Bucket': bucket, 'Prefix': prefix}
        if delimiter:
            kw['Delimiter'] = delimiter
        if token:
            kw['ContinuationToken'] = token
        page = client.list_objects_v2(**kw)
        yield page
        if not page.get('IsTruncated'):
            return
        token = page['NextContinuationToken']


def _list(client, bucket: str, prefix: str, delimiter: str | None = None):
    for page in _pages(client, bucket, prefix, delimiter):
        yield from (p['Prefix'] for p in page.get('CommonPrefixes', []))
        yield from (o['Key'] for o in page.get('Contents', []))


def _list_sizes(client, bucket: str, prefix: str):
    """(key, bytes) of every object under the prefix."""
    for page in _pages(client, bucket, prefix):
        yield from ((o['Key'], o['Size']) for o in page.get('Contents', []))


def _delete_keys(client, bucket: str, keys: list[str]):
    for i in range(0, len(keys), 1000):
        client.delete_objects(Bucket=bucket, Delete={'Objects': [{'Key': k} for k in keys[i:i + 1000]]})


def read_manifest(client, bucket: str) -> dict | None:
    """The live latest.json, or None before the first publish."""
    return _get_json(client, bucket, 'latest.json')


def _versions(client, bucket: str) -> list[str]:
    """Every build folder, oldest first (versions start with a UTC timestamp)."""
    return sorted(p.split('/')[1] for p in _list(client, bucket, 'v/', '/'))


def kept_manifests(client, bucket: str) -> dict[str, dict]:
    """version -> that build's own manifest, oldest first; builds without one are left out."""
    out = {}
    for version in _versions(client, bucket):
        manifest = _get_json(client, bucket, own_key(version))
        if manifest is not None:
            out[version] = manifest
    return out


def undo_target(manifests: dict[str, dict], live: str) -> str | None:
    """The newest build older than `live` that was not itself taken back."""
    return max((v for v, m in manifests.items() if v < live and not m.get('undone')), default=None)


def prune(client, bucket: str, keep: int, keep_base: set[str] | None = None) -> list[str]:
    """Delete all but the newest `keep` track builds, the live build and the one an undo of it would go
    back to. A folder without a manifest (a failed or refused publish) is no build: it takes none of the
    places and is deleted. Of a deleted build, the files a remaining manifest names stay, without its own
    manifest, so it is no build any more. Runs after publish(), so the published build has its manifest.
    With keep_base, also every basemap build that neither it nor a remaining build names.
    Returns the folders something was deleted from."""
    manifests = kept_manifests(client, bucket)
    spared = set(list(manifests)[-keep:] if keep > 0 else [])
    latest = read_manifest(client, bucket) or {}
    live = latest.get('version')
    if live:
        spared |= {live, undo_target(manifests, live)}
    named = set(named_files(latest))
    for v, m in manifests.items():
        if v in spared:
            named.update(named_files(m))
    doomed, keys = [], []
    for v in _versions(client, bucket):
        if v not in spared:
            gone = [k for k in _list(client, bucket, f'v/{v}/') if k not in named]
            if gone:
                keys += gone
                doomed.append(f'v/{v}/')
    # every manifest first: a prune that stops half way leaves none naming a deleted file
    first = {own_key(v) for v in manifests}
    _delete_keys(client, bucket, [k for k in keys if k in first])
    _delete_keys(client, bucket, [k for k in keys if k not in first])
    if keep_base is not None:
        bases = {m[k].split('/')[1] for v, m in manifests.items() if v in spared
                 for k in ('basemap', 'hillshade') if k in m}
        kept = {f'base/{k}/' for k in keep_base | bases}
        for prefix in sorted(_list(client, bucket, 'base/', '/')):
            if prefix not in kept:
                _delete_keys(client, bucket, list(_list(client, bucket, prefix)))
                doomed.append(prefix)
    return doomed


class _NotFound(Exception):
    response = {'Error': {'Code': '404'}}


class LocalClient:
    """The subset of the boto3 S3 client publish(), prune() and tools.undo_build use, writing to a folder.
    Used by `build_tiles --local DIR` for local runs and the end-to-end check."""

    def __init__(self, root: Path):
        self.root = Path(root)

    def _path(self, key: str) -> Path:
        return self.root / key

    def upload_file(self, Filename, Bucket, Key, ExtraArgs=None):
        dst = self._path(Key)
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(Filename, dst)

    def put_object(self, Bucket, Key, Body, **kw):
        dst = self._path(Key)
        dst.parent.mkdir(parents=True, exist_ok=True)
        dst.write_bytes(Body)

    def head_object(self, Bucket, Key):
        if not self._path(Key).is_file():
            raise _NotFound(Key)
        return {}

    def get_object(self, Bucket, Key, Range=None):
        if not self._path(Key).is_file():
            raise _NotFound(Key)
        data = self._path(Key).read_bytes()
        if Range is not None:  # 'bytes=first-last', both inclusive, as S3 takes it
            first, last = Range.removeprefix('bytes=').split('-')
            data = data[int(first):int(last) + 1]
        return {'Body': io.BytesIO(data)}

    def list_objects_v2(self, Bucket, Prefix='', Delimiter=None, ContinuationToken=None):
        keys = sorted(p.relative_to(self.root).as_posix() for p in self.root.rglob('*') if p.is_file())
        keys = [k for k in keys if k.startswith(Prefix)]
        if Delimiter:
            prefixes = sorted({Prefix + k[len(Prefix):].split(Delimiter)[0] + Delimiter
                               for k in keys if Delimiter in k[len(Prefix):]})
            return {'CommonPrefixes': [{'Prefix': p} for p in prefixes], 'IsTruncated': False}
        return {'Contents': [{'Key': k, 'Size': self._path(k).stat().st_size} for k in keys], 'IsTruncated': False}

    def delete_objects(self, Bucket, Delete):
        for o in Delete['Objects']:
            p = self._path(o['Key'])
            p.unlink(missing_ok=True)
            for parent in p.parents:
                if parent == self.root or any(parent.iterdir()):
                    break
                parent.rmdir()
