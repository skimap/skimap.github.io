"""The picture of every European ski area for its page (tools/area_pages.py): which ones to make, and their upload.

    python3 tools/area_pictures.py todo https://tiles.siterkep.hu TODO [I/N]   # what the live map shows differently now
    node frontend/e2e/area-pictures.mjs TODO DIR                               # makes them from the live map
    python3 -m tools.area_pictures upload TODO DIR                             # into the bucket: t/<address>.jpg, t/en/<address>.jpg
    python3 -m tools.area_pictures list                                        # names them in t/pictures.json

.github/workflows/pictures.yml runs them after a map build is live, so the map never waits for them. When there are many,
jobs beside each other make a share each (I/N): an area is always in the same one of N. Each leaves a list of what it made
under t/made/, and the last job puts those into t/pictures.json. The address of a picture stays the same, so a page needs
no new deploy when only its picture changes.
"""
from __future__ import annotations

import hashlib
import json
import math
import os
import sys
import zlib
from pathlib import Path

try:
    from tools.area_pages import (PICTURES, addresses, known_runs, live_pictures, live_places, live_resorts, recorded,
                                  short_name, shown_name)
except ImportError:  # run as a file
    from area_pages import (PICTURES, addresses, known_runs, live_pictures, live_places, live_resorts, recorded,
                            short_name, shown_name)

LOOK = 2                          # raise it when area-pictures.mjs draws them differently: all are made again
CACHE = 'public, max-age=86400'
MADE = 't/made/'                  # in the bucket: what each job made, until it is in the list
SHARE, JOBS = 300, 10             # pictures for one job (four seconds each), and at most so many jobs
# what the picture shows of a run; not where its card points, whose name changes with every new outline
SHOWN = ('name', 'signed', 'len', 'avg', 'max', 'sections', 'rec')


def made_from(area: dict) -> str:
    """The same as long as the area's picture would be."""
    if recorded(area):
        what = [LOOK, area['name'], area['box'], known_runs(area), [[r.get(k) for k in SHOWN] for r in area['runs']]]
    else:
        what = [LOOK, shown_name(area), area['card']]
    return hashlib.sha256(json.dumps(what, sort_keys=True).encode()).hexdigest()[:16]


def _row(area: dict, tiles: str) -> dict:
    if recorded(area):
        shows = {'name': short_name(area['name']), 'box': area['box']}
    else:  # its box is in its card
        shows = {'name': shown_name(area), 'name_en': shown_name(area, 'en'), 'card': f'{tiles.rstrip("/")}/cards/eu/{area["card"]}.json'}
    return {'address': addresses(area)[0], 'runs': known_runs(area), **shows, 'from': made_from(area)}


def todo(areas: list[dict], pictures: dict, tiles: str = '') -> list[dict]:
    """The areas whose picture is missing or out of date."""
    rows = [_row(a, tiles) for a in areas]
    return [row for row in rows if pictures.get(row['address']) != row['from']]


def share(rows: list[dict], part: int, parts: int) -> list[dict]:
    """The rows for one of `parts` jobs. By the address: the jobs each read the live map, which may change between them."""
    return [r for r in rows if zlib.crc32(r['address'].encode()) % parts == part]


def jobs(n: int) -> list[str]:
    """The shares that n pictures are made in."""
    parts = min(JOBS, math.ceil(n / SHARE))
    return [f'{i}/{parts}' for i in range(parts)]


def upload(client, bucket: str, rows: list[dict], folder: Path, job: str) -> int:
    """Uploads the pictures that were made, then the list of them. An area counts when it has both, the Hungarian and the
    English one."""
    from tools.upload_r2 import _upload, write_manifest
    done = {}
    for row in rows:
        names = [row['address'], f'en/{row["address"]}']
        if all((folder / f'{n}.jpg').is_file() for n in names):
            for n in names:
                _upload(client, bucket, folder / f'{n}.jpg', f't/{n}.jpg', CACHE, quiet=True)
                done[n] = row['from']
    if done:
        write_manifest(client, bucket, f'{MADE}{job}.json', done)
    return len(done) // 2


def put_into_list(client, bucket: str) -> int:
    """Names the pictures of every job in the list; also of a run whose last job failed."""
    from tools.upload_r2 import _delete_keys, _get_json, _list, write_manifest
    keys = sorted(_list(client, bucket, MADE))
    done = {}
    for key in keys:
        done |= _get_json(client, bucket, key) or {}
    if done:
        write_manifest(client, bucket, PICTURES, {**(_get_json(client, bucket, PICTURES) or {}), **done})
        _delete_keys(client, bucket, keys)
    return sum(not k.startswith('en/') for k in done)


def main(argv: list[str]) -> None:
    what = argv[0] if argv else ''
    if len(argv) not in {'todo': (3, 4), 'upload': (3,), 'list': (1,)}.get(what, ()):
        sys.exit(__doc__)
    if what == 'todo':
        recorded_ones = live_resorts(argv[1])
        rows = todo(recorded_ones + live_places(argv[1], recorded_ones), live_pictures(argv[1]), argv[1])
        if len(argv) == 4:
            rows = share(rows, *map(int, argv[3].split('/')))
        Path(argv[2]).write_text(json.dumps(rows, ensure_ascii=False), encoding='utf-8')
        print(f'{len(rows)} pictures to make')
        if os.environ.get('GITHUB_OUTPUT'):
            with open(os.environ['GITHUB_OUTPUT'], 'a', encoding='utf-8') as f:
                f.write(f'count={len(rows)}\njobs={json.dumps(jobs(len(rows)))}\n')
        return
    from tools.upload_r2 import bucket_errors, r2_client
    with bucket_errors('The pictures were not uploaded'):
        if what == 'list':
            print(f'{put_into_list(r2_client(), os.environ["R2_BUCKET"])} new pictures in the list')
            return
        rows = json.loads(Path(argv[1]).read_text(encoding='utf-8'))
        job = f'{os.environ.get("GITHUB_RUN_ID", "local")}-{os.environ.get("JOB", "0").replace("/", "-")}'
        print(f'{upload(r2_client(), os.environ["R2_BUCKET"], rows, Path(argv[2]), job)} of {len(rows)} pictures uploaded')


if __name__ == '__main__':
    main(sys.argv[1:])
