"""Which slope section decisions would come loose if the new segments went live. Reads files only.

    python -m tools.surface.loose DECISIONS_JSON OLD_SEGMENTS NEW_SEGMENTS
    python -m tools.surface.loose --pretend N OLD_SEGMENTS NEW_SEGMENTS   (a decision on every N-th old one)

DECISIONS_JSON is build/day/decisions.json, written by tools.fetch_day. A segments file is studio.json,
segments.pmtiles or drawn_segments.geojsonl. Give a new build made without --decisions, so that no
segment is left out as hidden. Run names come from the segments.json beside OLD_SEGMENTS, or --stats.

A decision comes loose when the build would match it to a segment of the old file and to none of the new.
"""
from __future__ import annotations

import argparse
import json
import subprocess
from pathlib import Path

import shapely
from shapely.geometry import shape

from day.resorts import guess_resort, load_resorts
from tools.surface.decisions import Decision, load_decisions, match_decisions
from tools.tilemath import load_config

COLOURS = ('blue', 'red', 'black')


def _decode_tiles(path: Path) -> dict:
    """Every `segments` tile of the archive's largest zoom, as tippecanoe-decode prints it."""
    from pmtiles.tile import deserialize_header
    with open(path, 'rb') as f:
        z = str(deserialize_header(f.read(127))['max_zoom'])
    out = subprocess.run(['tippecanoe-decode', '-l', 'segments', '-Z', z, '-z', z, str(path)],
                         check=True, capture_output=True).stdout
    return json.loads(out)


def _features(node: dict):
    if node.get('type') == 'Feature':
        yield node
    for child in node.get('features', []):
        yield from _features(child)


def load_segments(path: Path) -> tuple[dict, dict]:
    """(id -> shape, id -> run name where the file itself says it)."""
    path = Path(path)
    runs = {}
    if path.suffix == '.json':  # studio.json
        entries = json.loads(path.read_text(encoding='utf-8'))['segments']
        runs = {k: e['stats'].get('run') for k, e in entries.items() if 'stats' in e}
        return {k: shape(e['shape']) for k, e in entries.items()}, runs
    if path.suffix == '.pmtiles':
        found = _features(_decode_tiles(path))
    else:
        found = (json.loads(line) for line in path.read_text(encoding='utf-8').splitlines() if line)
    pieces: dict[str, list] = {}  # a tile holds only its part of a segment
    for f in found:
        pieces.setdefault(f['properties']['id'], []).append(shapely.make_valid(shape(f['geometry'])))
    return {k: shapely.union_all(v) if len(v) > 1 else v[0] for k, v in pieces.items()}, runs


def pretend(segs: dict, every: int, cfg: dict) -> list[Decision]:
    """An accept on every N-th segment, with the shape the studio would have stored."""
    return [Decision(f'pretend-{sid}', segs[sid].simplify(cfg['studio_simplify_deg'], preserve_topology=True),
                     True, False, None, None, None) for sid in sorted(segs)[::every]]


def _says(d: Decision) -> str:
    out = [w for w, on in (('accept', d.accept), ('hide', d.hide)) if on]
    if d.run is not None:
        out.append(f'run {d.run}')
    if d.signed is not None:
        out.append(f'signed {COLOURS[d.signed] if 0 <= d.signed < 3 else d.signed}')
    if d.grade is not None:
        out.append(f'steepness {COLOURS[d.grade] if 0 <= d.grade < 3 else d.grade}')
    return ', '.join(out)


def report(decisions: list[Decision], old: dict, new: dict, names: dict, cfg: dict) -> list[str]:
    was = match_decisions(decisions, old, cfg).status
    now = match_decisions(decisions, new, cfg).status
    resorts = load_resorts()
    areas: dict[str, dict] = {}
    for d in decisions:
        p = d.shape.representative_point()
        a = areas.setdefault(guess_resort([(p.y, p.x)], resorts) or 'elsewhere',
                             {'match': 0, 'partly': 0, 'loose': [], 'already': 0})
        if now[d.id]['status'] != 'lost':
            a['match'] += 1
            a['partly'] += now[d.id]['status'] == 'drift'
        elif was[d.id]['status'] == 'lost':
            a['already'] += 1
        else:
            a['loose'].append(['  loose: ' + (d.run or names.get(was[d.id]['seg']) or 'no run name'),
                               f'    says: {_says(d)}',
                               f'    best overlap: {round(100 * now[d.id]["score"])}%',
                               f'    https://siterkep.hu/#17/{p.y:.5f}/{p.x:.5f}'])
    lines = []
    for name in sorted(areas):
        a = areas[name]
        lines.append(f'{name}: {a["match"]} match, {len(a["loose"])} loose')
        lines += [line for block in a['loose'] for line in block]
    total = {k: sum(a[k] for a in areas.values()) for k in ('match', 'partly', 'already')}
    loose = sum(len(a['loose']) for a in areas.values())
    lines.append(f'total: {len(decisions)} decisions, {total["match"]} match'
                 + (f' ({total["partly"]} only partly)' if total['partly'] else '')
                 + f', {loose} come loose' + (f', {total["already"]} already loose' if total['already'] else ''))
    return lines


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('files', nargs='+', type=Path, metavar='FILE',
                    help='DECISIONS_JSON OLD_SEGMENTS NEW_SEGMENTS (no DECISIONS_JSON with --pretend)')
    ap.add_argument('--pretend', type=int, metavar='N', help='make up a decision for every N-th old segment')
    ap.add_argument('--stats', type=Path, help='segments.json of the old build, for run names')
    args = ap.parse_args(argv)
    want = 2 if args.pretend is not None else 3
    if len(args.files) != want or (args.pretend is not None and args.pretend < 1):
        ap.error('give DECISIONS_JSON OLD_SEGMENTS NEW_SEGMENTS, or --pretend N (1 or more) OLD_SEGMENTS NEW_SEGMENTS')
    missing = [str(p) for p in args.files if not p.is_file()]
    if missing:
        ap.error('no such file: ' + ', '.join(missing))
    cfg = load_config()['surface']
    old_path, new_path = args.files[-2:]
    old, names = load_segments(old_path)
    new, _ = load_segments(new_path)
    stats = args.stats or old_path.parent / 'segments.json'
    if args.stats or stats.is_file():
        names = {**{k: s.get('run') for k, s in json.loads(stats.read_text(encoding='utf-8')).items()}, **names}
    decisions = pretend(old, args.pretend, cfg) if args.pretend is not None else load_decisions(args.files[0])
    print('\n'.join(report(decisions, old, new, names, cfg)))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
