"""Pulls visitors' cleaned ski parts from the day server and writes them as GPX for the renderer.

    DAY_URL=https://live.siterkep.hu/day DAY_EXPORT_TOKEN=... python -m tools.fetch_day

The export is untrusted input: size capped, every number checked, bad parts skipped.
Times are synthetic (1 February of the season's second year, 10:00 UTC, plus t seconds).
"""
import json
import math
import os
import re
import sys
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
OUT_DIR = Path('tracks/raw/all')
MAX_BYTES = 200 * 1024 * 1024
MAX_T = 2 * 86400
TIMEOUT = 60
ID_RE = re.compile(r'^day-[A-Za-z0-9_-]{1,64}$')
PRIORITY_FILE = REPO / 'build' / 'priority.json'
PRIORITY_MAX = 100
AREA_RE = re.compile(r'[A-Za-z0-9_-]{1,64}')
SEASON_RE = re.compile(r'^\d{4}-\d{2}$')


def _num(v):
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        raise ValueError('number')
    try:
        f = float(v)  # a 400-digit integer overflows here
    except OverflowError:
        raise ValueError('number') from None
    if not math.isfinite(f):
        raise ValueError('number')
    return f


def anchor(season):
    y = int(season[:4])
    if int(season[5:]) != (y + 1) % 100 or not 1990 <= y <= 2200:
        raise ValueError('season')
    return datetime(y + 1, 2, 1, 10, 0, 0, tzinfo=timezone.utc)


def to_gpx(part):
    """GPX text for one export part; raises ValueError (or TypeError/KeyError) when it is not valid."""
    if not isinstance(part['id'], str) or not ID_RE.match(part['id']):
        raise ValueError('id')
    if not isinstance(part['season'], str) or not SEASON_RE.match(part['season']):
        raise ValueError('season')
    base = anchor(part['season'])
    pieces = part['pieces'] if 'pieces' in part else [part['points']]  # a cut day: one trkseg per piece
    if not isinstance(pieces, list) or not pieces:
        raise ValueError('points')
    segs = []
    for pts in pieces:
        if not isinstance(pts, list) or len(pts) < 2:
            raise ValueError('points')
        rows = []
        for p in pts:
            if not isinstance(p, list) or len(p) != 4:
                raise ValueError('point')
            lat, lon, t = _num(p[0]), _num(p[1]), _num(p[3])
            ele = None if p[2] is None else _num(p[2])
            if not (-90 <= lat <= 90 and -180 <= lon <= 180 and 0 <= t <= MAX_T) or (ele is not None and abs(ele) > 20000):
                raise ValueError('range')
            when = (base + timedelta(seconds=int(round(t)))).strftime('%Y-%m-%dT%H:%M:%SZ')
            e = '' if ele is None else f'<ele>{ele:.1f}</ele>'
            rows.append(f'<trkpt lat="{lat:.6f}" lon="{lon:.6f}">{e}<time>{when}</time></trkpt>')
        segs.append('<trkseg>' + ''.join(rows) + '</trkseg>')
    return ('<?xml version="1.0" encoding="UTF-8"?>\n'
            '<gpx version="1.1" creator="siterkep" xmlns="http://www.topografix.com/GPX/1/1">'
            '<trk>' + ''.join(segs) + '</trk></gpx>\n')


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """A redirect is an error: the export token must only ever go to the configured https host."""

    def redirect_request(self, *args, **kwargs):
        return None


def no_redirect_open(req, timeout=None):
    return urllib.request.build_opener(_NoRedirect).open(req, timeout=timeout)


def clean_priority(raw):
    """The valid, deduplicated, capped area ids of an untrusted priority value ([] when malformed)."""
    if not isinstance(raw, list):
        return []
    out = []
    for v in raw:
        if isinstance(v, str) and AREA_RE.fullmatch(v) and v not in out:
            out.append(v)
            if len(out) == PRIORITY_MAX:
                break
    return out


def fetch(url, token, out_dir, opener=urllib.request.urlopen, priority_path=None):
    """Download the export and write one <id>.gpx per valid part; returns how many were written.
    With priority_path, also writes the owner's priority list there as a JSON list."""
    req = urllib.request.Request(url.rstrip('/') + '/export', headers={'Authorization': f'Bearer {token}'})
    with opener(req, timeout=TIMEOUT) as resp:
        raw = resp.read(MAX_BYTES + 1)
    if len(raw) > MAX_BYTES:
        raise ValueError('response too large')
    export = json.loads(raw)
    parts = export['parts']
    if not isinstance(parts, list):
        raise ValueError('bad export')
    ready = []
    for part in parts:
        try:
            ready.append((part['id'], to_gpx(part)))
        except (ValueError, TypeError, KeyError):
            continue
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    for pid, text in ready:
        (out_dir / f'{pid}.gpx').write_text(text, encoding='utf-8')
    fresh = {f'{pid}.gpx' for pid, _ in ready}
    for old in out_dir.glob('day-*.gpx'):  # parts hidden since the last run disappear
        if old.name not in fresh:
            old.unlink()
    if priority_path is not None:
        priority_path = Path(priority_path)
        priority_path.parent.mkdir(parents=True, exist_ok=True)
        priority_path.write_text(json.dumps(clean_priority(export.get('priority'))), encoding='utf-8')
    return len(ready)


def drop_hidden_archive(names, archive_dir):
    """Delete the archive GPX files the owner hid after a report (names without ".gpx"; visitors'
    "day-" parts are already left out of the export). Meant for the CI checkout only: run with
    DAY_DROP_HIDDEN_ARCHIVE=1. Returns the names removed."""
    archive_dir = Path(archive_dir)
    gone = []
    for name in names:
        if not isinstance(name, str) or not name or name.startswith('day-') or Path(name).name != name \
                or name in ('.', '..'):
            continue
        f = archive_dir / f'{name}.gpx'
        if f.is_file():
            f.unlink()
            gone.append(name)
    return gone


def hidden_names(url, opener=urllib.request.urlopen):
    with opener(urllib.request.Request(url.rstrip('/') + '/hidden'), timeout=TIMEOUT) as resp:
        files = json.loads(resp.read(MAX_BYTES))['files']
    return files if isinstance(files, list) else []


def main():
    url, token = os.environ.get('DAY_URL', '').strip(), os.environ.get('DAY_EXPORT_TOKEN', '').strip()
    if not url or not token:
        print('day export: skipped (not configured)')
        return
    if not url.lower().startswith('https://'):  # the token must never travel in clear
        print('day export: skipped (DAY_URL must be https)')
        return
    try:
        n = fetch(url, token, OUT_DIR, no_redirect_open, priority_path=PRIORITY_FILE)
    except Exception as e:  # network, HTTP, size or JSON problems must never fail the build
        print(f'day export: skipped ({type(e).__name__}: {str(e)[:100]})')
        return
    print(f'day export: {n} parts')
    if os.environ.get('DAY_DROP_HIDDEN_ARCHIVE') == '1':
        try:
            gone = drop_hidden_archive(hidden_names(url, no_redirect_open), OUT_DIR)
        except Exception as e:  # never fails the build: the map then filters them in the browser only
            print(f'hidden archive tracks: skipped ({type(e).__name__}: {str(e)[:100]})')
            return
        print(f'hidden archive tracks left out: {len(gone)}')


if __name__ == '__main__':
    main()
    sys.exit(0)
