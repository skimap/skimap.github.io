"""Pulls visitors' cleaned ski parts from the day server and writes them as GPX for the renderer.

    DAY_URL=https://live.siterkep.hu/day DAY_EXPORT_TOKEN=... python -m tools.fetch_day

The export is untrusted input: size capped, every number checked, bad parts skipped.
Times are synthetic (1 February of the season's second year, 10:00 UTC, plus t seconds).
"""
import base64
import binascii
import gzip
import json
import math
import os
import re
import shutil
import sys
import time
import unicodedata
import urllib.request
import zlib
from datetime import datetime, timedelta, timezone
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
OUT_DIR = Path('build/gpx')
LEGACY_DIR = REPO / 'tracks' / 'raw' / 'all'  # a copy that has the recordings itself; this repository no longer does
DECISIONS = Path('build/day/decisions.json')
CACHE_PATH = Path('build/day-export-cache.json.gz')
EXPORTED_FILE = REPO / 'build' / 'day-exported.json'  # {"exported": epoch seconds, "source": "live"|"cached"}
MAX_BYTES = 200 * 1024 * 1024
NEAR_MAX = 0.7  # say so when the export has grown to this share of MAX_BYTES
MAX_AGE_DAYS = 7  # a cached export older than this is not drawn any more
TRIES, PAUSE_S = 3, 20
MAX_GPX_BYTES = 20 * 1024 * 1024
MAX_T = 2 * 86400
TIMEOUT = 60
ID_RE = re.compile(r'^day-[A-Za-z0-9_-]{1,64}$')
PRIORITY_FILE = REPO / 'build' / 'priority.json'
PRIORITY_MAX = 100
NAME_MAX = 80  # NAME_MAX in day/names.py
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


def clean_names(raw):
    """The well-formed {"area", "name", "lat", "lon"} of an untrusted list, the first of each area."""
    out = {}
    for v in raw if isinstance(raw, list) else []:
        try:
            area, name, lat, lon = v['area'], v['name'], _num(v['lat']), _num(v['lon'])
        except (TypeError, KeyError, ValueError):
            continue
        if (isinstance(area, str) and AREA_RE.fullmatch(area) and isinstance(name, str) and name.strip()
                and len(name) <= NAME_MAX and name.isprintable() and abs(lat) <= 90 and abs(lon) <= 180):
            out.setdefault(area, {'area': area, 'name': name.strip(), 'lat': lat, 'lon': lon})
    return list(out.values())


def fetch_raw(url, token, opener):
    """The export's bytes (size capped); a response above MAX_BYTES is an error."""
    req = urllib.request.Request(url.rstrip('/') + '/export', headers={'Authorization': f'Bearer {token}'})
    with opener(req, timeout=TIMEOUT) as resp:
        raw = resp.read(MAX_BYTES + 1)
    if len(raw) > MAX_BYTES:
        raise ValueError('response too large')
    return raw


def _fetch_tries(url, token, opener):
    for left in range(TRIES - 1, -1, -1):
        try:
            return fetch_raw(url, token, opener)
        except OSError as e:  # HTTP errors too; a refused token (401, 403) will not get better
            if not left or getattr(e, 'code', 0) in (401, 403):
                raise
            time.sleep(PAUSE_S)


def _checked(export):
    if not isinstance(export, dict):
        raise ValueError('bad export')
    out = {'priority': export.get('priority', []), 'parts': export.get('parts', []),
           'archive': export.get('archive', []), 'decisions': export.get('decisions', []),
           'imported': export.get('imported', False), 'missing': export.get('missing', []),
           'off_map': export.get('off_map', 0), 'removed': export.get('removed', []),
           'names': export.get('names', [])}
    for k in ('parts', 'archive', 'decisions'):
        if not isinstance(out[k], list):
            raise ValueError('bad export')
    if not isinstance(out['imported'], bool):
        raise ValueError('bad export')
    for k in ('missing', 'removed'):
        if not isinstance(out[k], list) or not all(isinstance(m, str) for m in out[k]):
            raise ValueError('bad export')
    if type(out['off_map']) is not int or out['off_map'] < 0:
        raise ValueError('bad export')
    return out


def parse_export(raw):
    """The export as a dict {"priority", "parts", "archive", "decisions", "imported", "missing",
    "off_map", "removed", "names"} (missing keys default to []/False/0). ValueError when it is not valid; a truncated
    stream is invalid JSON."""
    try:
        return _checked(json.loads(raw))
    except RecursionError:
        raise ValueError('bad export') from None


class RefusedExport(ValueError):
    """A live export that parses but looks degraded (an imported archive that is missing or shrank)."""


class NoArchive(Exception):
    """The archive cannot be drawn: no export, no cached one that is fresh enough, and no repository archive."""


def _gunzip_capped(data, limit):
    d = zlib.decompressobj(31)
    out, pos = [], 0
    size = 0
    while pos < len(data):
        chunk = d.decompress(data[pos:pos + 65536], limit + 1 - size)
        size += len(chunk)
        out.append(chunk)
        if size > limit or d.unconsumed_tail:
            raise ValueError('too large')
        pos += 65536
    out.append(d.flush())
    if size + len(out[-1]) > limit:
        raise ValueError('too large')
    if not d.eof:
        raise ValueError('truncated gzip')
    return b''.join(out)


def archive_gpx(item):
    """(file stem, GPX bytes) of one export archive entry; ValueError when it is not safe or valid."""
    if not isinstance(item, dict):
        raise ValueError('item')
    name, blob = item.get('name'), item.get('gpx_gz')
    if not isinstance(name, str) or not 1 <= len(name) <= 120 or name in ('.', '..') or name.startswith('day-') \
            or '/' in name or '\\' in name or any(unicodedata.category(c)[0] == 'C' or unicodedata.category(c) in ('Zl', 'Zp') for c in name) \
            or len(name.encode('utf-8')) > 240:
        raise ValueError('name')
    if not isinstance(blob, str):
        raise ValueError('gpx_gz')
    try:
        gz = base64.b64decode(blob, validate=True)
    except (ValueError, binascii.Error):
        raise ValueError('gpx_gz') from None
    try:
        data = _gunzip_capped(gz, MAX_GPX_BYTES)
    except zlib.error:
        raise ValueError('gzip') from None
    if not data:
        raise ValueError('empty')
    return name, data


def save_cache(path, raw, exported):
    """Keep the last good export (gzip of {"exported", "export"}) at path, replaced atomically."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    body = b'{"exported":' + json.dumps(exported).encode() + b',"export":' + raw + b'}'
    tmp = path.with_name(path.name + '.tmp')
    tmp.write_bytes(gzip.compress(body, mtime=0))
    os.replace(tmp, path)


def load_cache(path):
    """(export dict, exported epoch) from the cache file, or None when it is missing or unreadable."""
    try:
        data = _gunzip_capped(Path(path).read_bytes(), MAX_BYTES + 1024)
        env = json.loads(data)
        exported = _num(env['exported'])
        return _checked(env['export']), exported
    except (OSError, ValueError, KeyError, TypeError, EOFError, zlib.error, RecursionError):
        return None


def _swap_in(tmp, out_dir):
    old = out_dir.with_name(out_dir.name + '.old')
    shutil.rmtree(old, ignore_errors=True)
    if out_dir.exists():
        os.replace(out_dir, old)
    os.replace(tmp, out_dir)
    shutil.rmtree(old, ignore_errors=True)


def write_tracks(export, out_dir, legacy_dir, hidden):
    """Write every track as GPX into a temp folder beside out_dir, then swap it in; out_dir is never left
    empty or partial. With an imported export the archive comes from it; otherwise from legacy_dir (minus
    the hidden names; NoArchive when it is missing). Returns {"mode_archive", "archive", "parts"}."""
    out_dir, legacy_dir = Path(out_dir), Path(legacy_dir)
    imported = bool(export and export['imported'])
    if not imported and not legacy_dir.is_dir():
        raise NoArchive('no repository archive folder (tracks/raw/all) and no usable export')
    out_dir.parent.mkdir(parents=True, exist_ok=True)
    tmp = out_dir.with_name(out_dir.name + '.new')
    shutil.rmtree(tmp, ignore_errors=True)
    tmp.mkdir()
    try:
        archive = parts = skipped = 0
        if imported:
            for item in export['archive']:
                try:
                    name, data = archive_gpx(item)
                except ValueError:
                    skipped += 1
                    continue
                (tmp / f'{name}.gpx').write_bytes(data)
                archive += 1
        else:
            skip = {h for h in hidden if isinstance(h, str)}
            for f in sorted(legacy_dir.glob('*.gpx')):
                if f.stem not in skip and f.is_file():
                    shutil.copyfile(f, tmp / f.name)
                    archive += 1
        for part in (export['parts'] if export else []):
            try:
                pid, text = part['id'], to_gpx(part)
            except (ValueError, TypeError, KeyError):
                continue
            (tmp / f'{pid}.gpx').write_text(text, encoding='utf-8')
            parts += 1
        if archive + parts == 0:
            raise ValueError('no tracks to draw')  # never publish an empty map
        _swap_in(tmp, out_dir)
    except BaseException:
        shutil.rmtree(tmp, ignore_errors=True)
        raise
    return {'mode_archive': 'export' if imported else 'repository', 'archive': archive, 'parts': parts,
            'skipped': skipped}


def hidden_names(url, opener=urllib.request.urlopen):
    with opener(urllib.request.Request(url.rstrip('/') + '/hidden'), timeout=TIMEOUT) as resp:
        files = json.loads(resp.read(MAX_BYTES))['files']
    return files if isinstance(files, list) else []


def _write_json(path, value):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value), encoding='utf-8')


def _usable(item):
    try:
        archive_gpx(item)
        return True
    except ValueError:
        return False


def run(url, token, cache_path=CACHE_PATH, opener=urllib.request.urlopen, out_dir=OUT_DIR, legacy_dir=LEGACY_DIR,
        decisions_path=DECISIONS, priority_path=PRIORITY_FILE, exported_path=EXPORTED_FILE):
    """Fetch the export (live), else use the cached one, else the repository's archive; write the tracks,
    the priority list, the decisions, the removed tracks, the approved names of ski areas and when the export was obtained. Returns "live",
    "cached" or "none". A failed fetch is quiet; anything failing after data was obtained raises. NoArchive when nothing is left."""
    export = exported = None
    mode = 'none'
    raw = b''
    refused = None
    cached = load_cache(cache_path) if url else None
    if url:
        try:
            raw = _fetch_tries(url, token, opener)
            if len(raw) > NEAR_MAX * MAX_BYTES:
                print(f'::warning::day export: {len(raw) // 2**20} MB of at most {MAX_BYTES // 2**20}; raise the limit or page it')
            export = parse_export(raw)
            if export['imported']:  # a degraded export (originals unreadable on the server) must not replace a good one
                usable = sum(1 for item in export['archive'] if _usable(item))
                if usable == 0:
                    raise RefusedExport('imported but no usable archive file')
                # tracks staff took off the map since the cached export count as kept (a deliberate clean-out);
                # ones off the map already then must not hide originals lost since
                if cached and usable + max(0, export['off_map'] - cached[0]['off_map']) < len(cached[0]['archive']) / 2:
                    raise RefusedExport(f"archive shrank from {len(cached[0]['archive'])} to {usable} files")
            exported, mode = int(time.time()), 'live'
        except Exception as e:  # network, HTTP, size, JSON, a truncated stream or a degraded export: use the cache
            export = None
            if isinstance(e, RefusedExport):
                refused = str(e)
                print(f'day export: live export refused, no usable archive ({refused})')
            else:
                print(f'day export: live fetch failed ({type(e).__name__}: {str(e)[:100]})')
    if export is None:
        hit = cached if url else load_cache(cache_path)
        if hit:
            (export, exported), mode = hit, 'cached'
            days = (time.time() - exported) / 86400
            print(f'::warning::day export: drawing a copy that is {days:.1f} days old, newer days are missing')
            if days > MAX_AGE_DAYS:
                raise NoArchive(f'the day server has not answered and the cached export is {days:.0f} days old')
    hidden = []
    if url and mode == 'live' and not export['imported']:
        try:
            hidden = hidden_names(url, opener)
        except Exception as e:
            print(f'hidden archive tracks: skipped ({type(e).__name__}: {str(e)[:100]})')
    if export is None and refused:  # the server says the archive was imported: the repository's copy is not it
        raise NoArchive(f'the live export was refused ({refused}) and no export is cached')
    stats = write_tracks(export, out_dir, legacy_dir, hidden)
    if export and export['missing']:
        print(f"::warning::day export: {len(export['missing'])} archive tracks have no readable original: "
              + ', '.join(export['missing'][:5]))
    if stats['skipped']:
        print(f"day export: {stats['skipped']} archive items skipped (unsafe name or unreadable file)")
    _write_json(priority_path, clean_priority(export['priority']) if export else [])
    _write_json(decisions_path, export['decisions'] if export else [])
    removed_path = Path(decisions_path).with_name('removed.json')
    names_path = Path(decisions_path).with_name('area_names.json')
    if export:
        _write_json(removed_path, export['removed'])
        _write_json(names_path, clean_names(export['names']))
        _write_json(exported_path, {'exported': exported, 'source': mode})
    else:
        removed_path.unlink(missing_ok=True)
        names_path.unlink(missing_ok=True)
        Path(exported_path).unlink(missing_ok=True)
    if mode == 'live':
        try:
            save_cache(cache_path, raw, exported)
        except OSError as e:
            print(f'day export: cache not saved ({type(e).__name__})')
    where = mode if stats['mode_archive'] == 'export' else 'repository'
    print(f"day export: {stats['parts']} parts, {stats['archive']} archive files ({where})")
    return mode


def main():
    url, token = os.environ.get('DAY_URL', '').strip(), os.environ.get('DAY_EXPORT_TOKEN', '').strip()
    if not url or not token:
        print('day export: skipped (not configured)')
        url = ''
    elif not url.lower().startswith('https://'):  # the token must never travel in clear
        print('day export: skipped (DAY_URL must be https)')
        url = ''
    try:
        mode = run(url, token, CACHE_PATH, no_redirect_open, OUT_DIR, LEGACY_DIR, DECISIONS, PRIORITY_FILE, EXPORTED_FILE)
    except NoArchive as e:
        print(f'no archive: {e}')
        sys.exit(1)
    except Exception as e:  # data was obtained but could not be written: never publish a partial map
        print(f'day export failed: {type(e).__name__}: {str(e)[:100]}')
        sys.exit(1)
    out = os.environ.get('GITHUB_OUTPUT')
    if out:
        with open(out, 'a', encoding='utf-8') as f:
            f.write(f'source={mode}\n')


if __name__ == '__main__':
    main()
    sys.exit(0)
