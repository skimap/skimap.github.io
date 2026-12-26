"""The picture of every recorded ski area for its page (tools/area_pages.py): which ones to make, and their upload.

    python3 tools/area_pictures.py todo https://tiles.siterkep.hu TODO     # what the live map shows differently now
    node frontend/e2e/area-pictures.mjs TODO DIR                           # makes them from the live map
    python3 -m tools.area_pictures upload TODO DIR                         # into the bucket: t/<address>.jpg, t/pictures.json

.github/workflows/pictures.yml runs them after a map build is live, so the map never waits for them. The address of a
picture stays the same, so a page needs no new deploy when only its picture changes.
"""
from __future__ import annotations

import hashlib
import json
import os
import sys
from pathlib import Path

try:
    from tools.area_pages import PICTURES, addresses, known_runs, live_pictures, live_resorts, short_name
except ImportError:  # run as a file
    from area_pages import PICTURES, addresses, known_runs, live_pictures, live_resorts, short_name

LOOK = 1                          # raise it when area-pictures.mjs draws them differently: all are made again
CACHE = 'public, max-age=86400'
# what the picture shows of a run; not where its card points, whose name changes with every new outline
SHOWN = ('name', 'signed', 'len', 'avg', 'max', 'sections', 'rec')


def made_from(resort: dict) -> str:
    """The same as long as the area's picture would be."""
    what = [LOOK, resort['name'], resort['box'], known_runs(resort), [[r.get(k) for k in SHOWN] for r in resort['runs']]]
    return hashlib.sha256(json.dumps(what, sort_keys=True).encode()).hexdigest()[:16]


def todo(resorts: list[dict], pictures: dict) -> list[dict]:
    """The areas whose picture is missing or out of date."""
    rows = [{'address': addresses(r)[0], 'name': short_name(r['name']), 'runs': known_runs(r), 'box': r['box'],
             'from': made_from(r)} for r in resorts]
    return [row for row in rows if pictures.get(row['address']) != row['from']]


def upload(client, bucket: str, rows: list[dict], folder: Path) -> int:
    """Uploads the pictures that were made; the list names them only once they are there."""
    from tools.upload_r2 import _get_json, _upload, write_manifest
    done = {}
    for row in rows:
        picture = folder / f'{row["address"]}.jpg'
        if picture.is_file():
            _upload(client, bucket, picture, f't/{picture.name}', CACHE, quiet=True)
            done[row['address']] = row['from']
    if done:
        write_manifest(client, bucket, PICTURES, {**(_get_json(client, bucket, PICTURES) or {}), **done})
    return len(done)


def main(argv: list[str]) -> None:
    if len(argv) != 3 or argv[0] not in ('todo', 'upload'):
        sys.exit(__doc__)
    if argv[0] == 'todo':
        rows = todo(live_resorts(argv[1]), live_pictures(argv[1]))
        Path(argv[2]).write_text(json.dumps(rows, ensure_ascii=False), encoding='utf-8')
        print(f'{len(rows)} pictures to make')
        if os.environ.get('GITHUB_OUTPUT'):
            with open(os.environ['GITHUB_OUTPUT'], 'a', encoding='utf-8') as f:
                f.write(f'count={len(rows)}\n')
        return
    from tools.upload_r2 import bucket_errors, r2_client
    rows = json.loads(Path(argv[1]).read_text(encoding='utf-8'))
    with bucket_errors('The pictures were not uploaded'):
        print(f'{upload(r2_client(), os.environ["R2_BUCKET"], rows, Path(argv[2]))} of {len(rows)} pictures uploaded')


if __name__ == '__main__':
    main(sys.argv[1:])
