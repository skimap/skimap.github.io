"""Put the previous map back: write the build before the live one into latest.json again.

    python -m tools.undo_build --from VERSION              # VERSION: the live one (needs R2_* env vars)
    python -m tools.undo_build --from VERSION --local DIR  # a folder laid out like the bucket

Refuses, changing nothing, when the live version is not VERSION, when there is no earlier build or when a
file of that build is gone. The build taken back is marked, so it is never gone back to, and the manifest
written back says `paused`, which stops automatic builds until a build is started by hand.
"""
import argparse
import os
import sys
from pathlib import Path

from tools.upload_r2 import (LocalClient, _exists, bucket_errors, kept_manifests, own_key, r2_client, read_manifest,
                             undo_target, utc_now, write_manifest)

# Manifest entries that are not one file in the bucket. Templates (with "{") are not either.
NOT_FILES = ('version', 'built', 'previous', 'paused', 'undone', 'glyphs', 'sprite')


def _missing(client, bucket: str, manifest: dict) -> list[str]:
    return [v for k, v in manifest.items()
            if k not in NOT_FILES and '{' not in v and not _exists(client, bucket, v)]


def undo(client, bucket: str, version: str) -> str:
    """Returns the version that is live afterwards."""
    live = read_manifest(client, bucket)
    now_live = live['version'] if live else 'nothing'
    if now_live != version:
        sys.exit(f'Not put back: the live map is {now_live}, not {version}.')
    manifests = kept_manifests(client, bucket)
    target = undo_target(manifests, version)
    if target is None:
        sys.exit(f'Not put back: there is no earlier build than {version} to go back to.')
    manifest = {k: v for k, v in manifests[target].items() if k not in ('previous', 'paused')}
    if missing := _missing(client, bucket, manifest):
        sys.exit(f'Not put back: {target} is no longer complete, missing {", ".join(missing)}.')
    if read_manifest(client, bucket) != live:  # a build may have published while we looked
        sys.exit('Not put back: the live map has just changed. Look at it and try again.')

    now = utc_now()
    own = manifests.get(version, live)
    write_manifest(client, bucket, own_key(version), {**own, 'undone': now})
    manifest['paused'] = now
    if back := undo_target(manifests, target):
        manifest['previous'] = back
    write_manifest(client, bucket, 'latest.json', manifest)
    return target


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--from', dest='version', required=True, metavar='VERSION', help='the live version to take back')
    ap.add_argument('--local', type=Path, metavar='DIR', help='work on DIR instead of R2')
    args = ap.parse_args(argv)
    with bucket_errors('Not put back: could not work with the bucket'):
        if args.local:
            client, bucket = LocalClient(args.local), 'local'
        else:
            client, bucket = r2_client(), os.environ['R2_BUCKET']
        target = undo(client, bucket, args.version)
    print(f'{target} is the live map again ({args.version} taken back). Automatic builds are paused.')


if __name__ == '__main__':
    main()
