"""Fail unless the tile bucket serves a complete latest.json, so the site is never deployed
before its tiles exist (the deploy workflow runs this first). With OUT it also writes the map's own list of ski
areas there and says so to the workflow (ski_areas=true); older maps have none.

    python tools/check_tiles_live.py https://tiles.siterkep.hu [OUT]
"""
import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path

# The keys the site cannot start without; keep in step with REQUIRED in frontend/src/map/manifest.ts.
REQUIRED = ('version', 'tracks', 'descents', 'glyphs', 'sprite')


# Cloudflare's bot check refuses Python's default User-Agent (403, error code 1010).
USER_AGENT = 'siterkep-deploy-check/1 (+https://github.com/skimap/skimap.github.io)'


def _fetch(url: str, opener=urllib.request.urlopen) -> bytes:
    req = urllib.request.Request(url, headers={'Cache-Control': 'no-cache', 'User-Agent': USER_AGENT})
    with opener(req, timeout=30) as r:
        return r.read()


def check(base: str, fetch=_fetch) -> str:
    url = f'{base.rstrip("/")}/latest.json'
    try:
        manifest = json.loads(fetch(url))
    except Exception as e:  # HTTP error, network error or not JSON
        said = ''
        if isinstance(e, urllib.error.HTTPError) and e.fp is not None:
            said = f' ({e.read()[:200].decode("utf-8", "replace").strip()})'
        sys.exit(f'{url}: {e}{said}. Run the "Build and publish tiles" workflow first (docs/setup-r2.md).')
    missing = [k for k in REQUIRED if not isinstance(manifest, dict) or not manifest.get(k)]
    if missing:
        sys.exit(f'{url} lacks {", ".join(missing)}. Run the "Build and publish tiles" workflow first.')
    return manifest['version']


def write_ski_areas(base: str, out: Path, fetch=_fetch) -> bool:
    """The live map's list of ski areas into `out`; False when there is none, or none that can be used."""
    try:
        key = json.loads(fetch(f'{base.rstrip("/")}/latest.json')).get('skiareas')
        areas = json.loads(fetch(f'{base.rstrip("/")}/{key}'))['ski_areas'] if key else {}
    except Exception as e:
        print(f'no list of ski areas from the map ({type(e).__name__})')
        return False
    if not areas or not all(isinstance(at, list) and len(at) == 2 for at in areas.values()):
        return False
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({'ski_areas': areas}, indent=2), encoding='utf-8')
    return True


if __name__ == '__main__':
    if len(sys.argv) not in (2, 3):
        sys.exit(__doc__)
    print(f'tiles live: {check(sys.argv[1])}')
    if len(sys.argv) == 3 and write_ski_areas(sys.argv[1], Path(sys.argv[2])):
        print('ski areas taken from the map')
        if os.environ.get('GITHUB_OUTPUT'):
            with open(os.environ['GITHUB_OUTPUT'], 'a', encoding='utf-8') as f:
                f.write('ski_areas=true\n')
