"""A page of its own for every recorded ski area, /t/<slug>/, so that a shared link shows that area in a chat and a
search engine finds it. Chat apps run no scripts, so each page is a copy of the app's index.html with the area's own
title, text and picture; the script at its top turns the address into /?terep=<slug>, which the app opens.

    python3 tools/area_pages.py https://tiles.siterkep.hu DIST     # adds t/, sitemap.xml and robots.txt to the built site

The deploy runs it (.github/workflows/deploy.yml), and it needs only the standard library. The pictures are made after a
map build (tools/area_pictures.py); an area without one keeps the general picture. A link to an area that has no page
yet still works: 404.html sends it to the app.
"""
from __future__ import annotations

import html
import json
import re
import sys
from pathlib import Path

try:
    from tools.check_tiles_live import _fetch
except ImportError:  # run as a file
    from check_tiles_live import _fetch

SITE = 'https://siterkep.hu'
PICTURES = 't/pictures.json'   # in the bucket: {address: what the picture was made from}


def short_name(name: str) -> str:
    """"Val Gardena, Gröden, Gherdëina" is one place in three languages."""
    return name.split(',')[0].strip()


def addresses(resort: dict) -> list[str]:
    """The names in the address, the one to share first."""
    return [resort['short'], resort['slug']] if resort.get('short') else [resort['slug']]


def known_runs(resort: dict) -> int:
    """How many of its runs somebody has recorded: the number the app shows (knownRuns in frontend/src/resort/resorts.ts).
    More than its `runs`, where a run was recorded under the name of the one beside it."""
    return resort['marked'] - len(resort['missing']) if 'missing' in resort else len(resort['runs'])


def texts(resort: dict) -> tuple[str, str]:
    """The title and the description."""
    return (f'{short_name(resort["name"])}: milyen meredek valójában?',
            f'{known_runs(resort)} pálya mért meredeksége térképen, síelők felvett síelős napjaiból.')


def _set(page: str, pattern: str, value: str) -> str:
    """`page` with the one place that `pattern` finds (its first group is kept) set to value."""
    out, n = re.subn(pattern, lambda m: m[1] + html.escape(value) + m[2], page)
    if n != 1:
        raise ValueError(f'index.html: {n} places for {pattern}')
    return out


def _meta(page: str, name: str, value: str) -> str:
    return _set(page, rf'(<meta (?:name|property)="{re.escape(name)}" content=")[^"]*(")', value)


def area_page(index: str, resort: dict, picture: str | None) -> str:
    """The page of one area, from the site's index.html."""
    title, description = texts(resort)
    url = f'{SITE}/t/{addresses(resort)[0]}/'
    page = _set(index, r'(<title>)[^<]*(</title>)', title)
    for name, value in (('description', description), ('og:title', title), ('og:description', description), ('og:url', url)):
        page = _meta(page, name, value)
    if picture:
        page = _meta(page, 'og:image', picture)
        page = _meta(page, 'og:image:alt', f'{short_name(resort["name"])}: a pályák térképe, a valódi meredekségük szerint színezve')
    # two folders down, for whatever reads the page without running its first script
    page = re.sub(r'((?:href|src)=")\./', r'\1/', page)
    return page.replace('</title>', f'</title>\n    <link rel="canonical" href="{html.escape(url)}" />', 1)


def write_pages(dist: Path, resorts: list[dict], pictures: dict, tiles: str) -> int:
    """Every area's page under dist/t, and the list of them for search engines."""
    index = (dist / 'index.html').read_text(encoding='utf-8')
    urls = [f'{SITE}/']
    for r in resorts:
        if not all(re.fullmatch(r'[a-z0-9-]{1,80}', a) for a in addresses(r)):
            continue
        first = addresses(r)[0]
        page = area_page(index, r, f'{tiles.rstrip("/")}/t/{first}.jpg' if first in pictures else None)
        for address in addresses(r):
            at = dist / 't' / address / 'index.html'
            at.parent.mkdir(parents=True, exist_ok=True)
            at.write_text(page, encoding='utf-8')
        urls.append(f'{SITE}/t/{first}/')
    (dist / 'sitemap.xml').write_text('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
                                      + ''.join(f'<url><loc>{u}</loc></url>\n' for u in urls) + '</urlset>\n', encoding='utf-8')
    (dist / 'robots.txt').write_text(f'User-agent: *\nAllow: /\n\nSitemap: {SITE}/sitemap.xml\n', encoding='utf-8')
    return len(urls) - 1


def live_resorts(tiles: str, fetch=_fetch) -> list[dict]:
    """The areas of the live map; none where the map has no such list."""
    base = tiles.rstrip('/')
    key = json.loads(fetch(f'{base}/latest.json')).get('resorts')
    return json.loads(fetch(f'{base}/{key}'))['resorts'] if key else []


def live_pictures(tiles: str, fetch=_fetch) -> dict:
    """The areas that have a picture; none before the first were made."""
    try:
        return json.loads(fetch(f'{tiles.rstrip("/")}/{PICTURES}'))
    except Exception as e:
        print(f'no list of pictures ({type(e).__name__})')
        return {}


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    print(f'{write_pages(Path(sys.argv[2]), live_resorts(sys.argv[1]), live_pictures(sys.argv[1]), sys.argv[1])} ski area pages')
