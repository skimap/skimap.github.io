"""Fail unless the tile bucket serves a complete latest.json, so the site is never deployed
before its tiles exist (the deploy workflow runs this first).

    python tools/check_tiles_live.py https://tiles.siterkep.hu
"""
import json
import sys
import urllib.error
import urllib.request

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


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    print(f'tiles live: {check(sys.argv[1])}')
