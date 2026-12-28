"""The lifts and slopes that LiftRadar reports on, with what is needed to find them on the map.

status_names.tsv.gz beside this file is made by hand, once or twice a winter (a build only reads it):

    python -m tools.status_names KEEP_DIR     # about 2 minutes; KEEP_DIR keeps the downloads, so a second run asks for none

LiftRadar (liftradar.eu/api, CC BY 4.0) measures each lift and slope on OpenSkiMap's map: its length and its two end
heights are what tools/status_match.py finds it by. The hours of the lifts in and around South Tyrol are from the Open
Data Hub (opendatahub.com, CC0). A line begins with its kind:

    R  country/id, name, latitude, longitude, website
    L  name, length, lower end, upper end (m; empty where unknown), first day, last day, opens, closes (empty where unknown)
    S  name, length, lower end, upper end

The L and S lines belong to the R line above them. Only what can be found, or has hours, is listed.
"""
from __future__ import annotations

import argparse
import gzip
import json
import math
import time
import unicodedata
import urllib.request
from collections import defaultdict
from collections.abc import Iterable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path
from typing import NamedTuple

NAMES_FILE = Path(__file__).with_name('status_names.tsv.gz')
RADAR = 'https://liftradar.eu/'
HUB = 'https://tourism.api.opendatahub.com/v1/ODHActivityPoi?pagesize=200&odhtagfilter=aufstiegsanlagen&removenullvalues=true' \
      '&fields=Id,Detail,GpsPoints,OperationSchedule&pagenumber='
AGENT = {'User-Agent': 'status-names/1.0'}
HOURS_KM = 25  # a lift of the Open Data Hub is the resort's when it has its name and stands this near


class Hours(NamedTuple):
    first: str  # 2026-12-05
    last: str
    opens: str  # 08:30
    closes: str


class Thing(NamedTuple):
    """A lift or slope as LiftRadar names it. `measure`: length, lower and upper end, in metres."""
    name: str
    measure: tuple[int, int, int] | None = None
    hours: Hours | None = None


@dataclass
class Resort:
    key: str  # at/hintertux
    name: str
    lat: float
    lon: float
    site: str = ''
    lifts: list[Thing] = field(default_factory=list)
    slopes: list[Thing] = field(default_factory=list)


def one_line(text: str | None) -> str:
    """As live/status.py writes the names: the app joins the two by them."""
    return ' '.join((text or '').split())


def fold(text: str) -> str:
    return ''.join(c for c in unicodedata.normalize('NFKD', text.lower().replace('ß', 'ss')) if c.isalnum())


def _thing_line(kind: str, t: Thing) -> list[str]:
    cells = [kind, t.name, *([str(v) for v in t.measure] if t.measure else ['', '', ''])]
    return cells + list(t.hours or ('', '', '', '')) if kind == 'L' else cells


def save_names(resorts: Iterable[Resort], path: Path = NAMES_FILE) -> None:
    lines = []
    for r in sorted(resorts, key=lambda r: r.key):
        lines.append(['R', r.key, r.name, f'{r.lat:.4f}', f'{r.lon:.4f}', r.site])
        lines += [_thing_line('L', t) for t in r.lifts] + [_thing_line('S', t) for t in r.slopes]
    path.write_bytes(gzip.compress(''.join('\t'.join(c) + '\n' for c in lines).encode(), 9, mtime=0))


def load_names(path: Path = NAMES_FILE) -> list[Resort]:
    out: list[Resort] = []
    with gzip.open(path, 'rt', encoding='utf-8') as f:
        for line in f:
            kind, *c = line.rstrip('\n').split('\t')
            if kind == 'R':
                out.append(Resort(c[0], c[1], float(c[2]), float(c[3]), c[4]))
                continue
            measure = (int(c[1]), int(c[2]), int(c[3])) if c[1] else None
            if kind == 'L':
                out[-1].lifts.append(Thing(c[0], measure, Hours(*c[4:8]) if c[4] else None))
            else:
                out[-1].slopes.append(Thing(c[0], measure))
    return out


def _measure(x: dict) -> tuple[int, int, int] | None:
    m = x.get('map_length_m'), x.get('map_bottom_m'), x.get('map_top_m')
    return None if None in m else tuple(round(v) for v in m)


def winter_hours(schedules: list[dict], today: date) -> Hours | None:
    """The hours of the winter that is on or comes next; None when they differ by the day of the week."""
    found = []
    for s in schedules or []:
        times = {(t['Start'][:5], t['End'][:5]) for t in s.get('OperationScheduleTime') or [] if t.get('Start') and t.get('End')}
        first, last = s['Start'][:10], s['Stop'][:10]
        winter = (s.get('OperationscheduleName') or {}).get('en') == 'winterseason'
        if winter and len(times) == 1 and first <= last and last >= today.isoformat():
            found.append(Hours(first, last, *times.pop()))
    return min(found, default=None)


def hub_hours(items: list[dict], today: date) -> dict[str, list[tuple[float, float, Hours]]]:
    """{folded name: [(lat, lon, hours)]}, by every language's name."""
    out = defaultdict(list)
    for x in items:
        hours, at = winter_hours(x.get('OperationSchedule'), today), (x.get('GpsPoints') or {}).get('position')
        if hours and at:
            for name in {fold(d.get('Title') or '') for d in (x.get('Detail') or {}).values()} - {''}:
                out[name].append((at['Latitude'], at['Longitude'], hours))
    return out


def _km(a: tuple[float, float], b: tuple[float, float]) -> float:
    return math.hypot(a[0] - b[0], (a[1] - b[1]) * math.cos(math.radians(a[0]))) * 111.2


def resort_of(row: dict, details: dict, site: str, hours: dict) -> Resort | None:
    """One resort from LiftRadar's index row and its file of lifts and slopes; None when that lists none."""
    if details.get('lifts_from_map') or not details.get('lifts'):
        return None
    at = row['location']['lat'], row['location']['lon']
    out = Resort(f"{row['country']}/{row['id']}", one_line(row['name']), *at, one_line(site))
    for x in details['lifts']:
        near = {h for lat, lon, h in hours.get(fold(x['name']), []) if _km(at, (lat, lon)) <= HOURS_KM}
        t = Thing(one_line(x['name']), _measure(x), near.pop() if len(near) == 1 else None)
        if t.name and (t.measure or t.hours):
            out.lifts.append(t)
    for x in details.get('slopes') or []:
        t = Thing(one_line(x['name'] or x.get('ref')), _measure(x))
        if t.name and t.measure:
            out.slopes.append(t)
    return out


def fetch(keep: Path, today: date) -> list[Resort]:
    def get(url: str, name: str) -> dict:
        path = keep / name
        if not path.exists():
            path.parent.mkdir(parents=True, exist_ok=True)
            with urllib.request.urlopen(urllib.request.Request(url, headers=AGENT), timeout=60) as r:
                path.write_bytes(r.read())
            time.sleep(0.1)
        return json.loads(path.read_text(encoding='utf-8'))

    items, page = [], 1
    while page:
        got = get(HUB + str(page), f'hub/{page}.json')
        items += got['Items']
        page = page + 1 if page < got['TotalPages'] else 0
    hours = hub_hours(items, today)
    rows = [r for r in get(RADAR + 'json/index.json', 'json/index.json')['resorts'] if r.get('details')]

    def one(r: dict) -> Resort | None:
        report = f"json/{r['country']}/{r['id']}.json"
        details = get(RADAR + r['details'], r['details'])
        if details.get('lifts_from_map') or not details.get('lifts'):
            return None
        return resort_of(r, details, get(RADAR + report, report).get('website') or '', hours)

    with ThreadPoolExecutor(4) as pool:
        return [r for r in pool.map(one, rows) if r]


def main() -> None:
    ap = argparse.ArgumentParser(description='Make tools/status_names.tsv.gz again.')
    ap.add_argument('keep', type=Path, help='folder for the downloads; empty it to ask again')
    resorts = fetch(ap.parse_args().keep, date.today())
    save_names(resorts)
    print(f'{len(resorts)} resorts, {sum(len(r.lifts) for r in resorts)} lifts, {sum(len(r.slopes) for r in resorts)} slopes, '
          f'{sum(t.hours is not None for r in resorts for t in r.lifts)} lifts with hours, {NAMES_FILE.stat().st_size} bytes')


if __name__ == '__main__':
    main()
