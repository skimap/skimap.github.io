"""Build every tile archive and publish it: to R2, or with --local into a folder.

    python -m tools.build_tiles                      # build and publish to R2 (needs R2_* env vars)
    python -m tools.build_tiles --dry-run            # build only, upload nothing
    python -m tools.build_tiles --local DIR          # publish into DIR, laid out like the bucket
    python -m tools.build_tiles --skip-basemap ...   # never build the basemap or hillshade

The basemap and hillshade are built only when the bucket has no copy for the current
resorts, zooms and Protomaps build (see basemap_key).
"""
import argparse
import os
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

from tools.build_basemap import ASSETS_COMMIT, basemap_key, build_basemap, copy_fonts, project_bboxes
from tools.build_hillshade import build_hillshade
from tools.build_vectors import DEFAULT_RENDERER, build_vectors
from tools.tilemath import load_config
from tools.upload_r2 import LocalClient, _exists, prune, publish, r2_client

REPO = Path(__file__).resolve().parent.parent
MAX_BASEMAP_BYTES = 3 * 10 ** 9


def make_version(sha: str) -> str:
    return f'{datetime.now(timezone.utc):%Y%m%d-%H%M}-{sha}'


def git_sha() -> str:
    return subprocess.run(['git', 'rev-parse', '--short=7', 'HEAD'], cwd=REPO, check=True,
                          capture_output=True, text=True).stdout.strip()


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--skip-basemap', action='store_true', help='never build the basemap or hillshade')
    ap.add_argument('--dry-run', action='store_true', help='build only, upload nothing')
    ap.add_argument('--local', type=Path, metavar='DIR', help='publish into DIR instead of R2')
    ap.add_argument('--work', type=Path, default=REPO / 'build' / 'tiles', help='working folder')
    ap.add_argument('--renderer', type=Path, default=DEFAULT_RENDERER)
    ap.add_argument('--input', type=Path, help='GPX folder (default: the renderer default)')
    args = ap.parse_args(argv)

    cfg = load_config()
    if args.local:
        client, bucket = LocalClient(args.local), 'local'
    elif args.dry_run:
        client, bucket = None, None
    else:
        client, bucket = r2_client(), os.environ['R2_BUCKET']

    work = args.work
    files = build_vectors(work / 'tracks', args.renderer, input_dir=args.input)

    bboxes = project_bboxes(cfg)
    key = basemap_key(bboxes, cfg)
    base_files: dict[str, Path | None] = {'basemap': None, 'hillshade': None}
    have_base = client is not None and _exists(client, bucket, f'base/{key}/basemap.pmtiles')
    if not args.skip_basemap and not have_base:
        base_dir = work / 'base' / key
        base_dir.mkdir(parents=True, exist_ok=True)
        base_files['basemap'] = build_basemap(bboxes, cfg, base_dir / 'basemap.pmtiles')
        size = base_files['basemap'].stat().st_size
        if size > MAX_BASEMAP_BYTES:
            sys.exit(f'basemap is {size / 1e9:.2f} GB, over the {MAX_BASEMAP_BYTES / 1e9:.0f} GB limit: '
                     f'lower resort_max_zoom in tools/tiles_config.json. Nothing was published.')
        base_files['hillshade'] = build_hillshade(bboxes, cfg, base_dir / 'hillshade.pmtiles')

    assets = copy_fonts(work)
    for name, path in {**files, **base_files}.items():
        if path is not None:
            print(f'{name}: {path.stat().st_size / 1e6:.1f} MB')
    if client is None:
        print('dry run: nothing uploaded')
        return None

    version = make_version(git_sha())
    manifest = publish(client, bucket, version, files, key, base_files, assets_dir=assets,
                       assets_id=ASSETS_COMMIT[:12])
    deleted = prune(client, bucket, cfg['keep_track_builds'], keep_base=key if 'basemap' in manifest else None)
    print(f'published {version}; removed {deleted or "nothing"}')
    return manifest


if __name__ == '__main__':
    main()
