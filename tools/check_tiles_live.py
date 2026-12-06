"""Fail unless the tile bucket serves a complete latest.json, so the site is never deployed
before its tiles exist (the deploy workflow runs this first).

    python tools/check_tiles_live.py https://tiles.siterkep.hu
"""
import json
import sys
import urllib.request

# The keys the site cannot start without; keep in step with REQUIRED in frontend/src/map/manifest.ts.
REQUIRED = ('version', 'tracks', 'descents', 'glyphs', 'sprite')


def _fetch(url: str) -> bytes:
    with urllib.request.urlopen(urllib.request.Request(url, headers={'Cache-Control': 'no-cache'}),
                                timeout=30) as r:
        return r.read()


def check(base: str, fetch=_fetch) -> str:
    url = f'{base.rstrip("/")}/latest.json'
    try:
        manifest = json.loads(fetch(url))
    except Exception as e:  # HTTP error, network error or not JSON
        sys.exit(f'{url}: {e}. Run the "Build and publish tiles" workflow first (docs/setup-r2.md).')
    missing = [k for k in REQUIRED if not isinstance(manifest, dict) or not manifest.get(k)]
    if missing:
        sys.exit(f'{url} lacks {", ".join(missing)}. Run the "Build and publish tiles" workflow first.')
    return manifest['version']


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    print(f'tiles live: {check(sys.argv[1])}')
