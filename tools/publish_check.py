"""Compare a new build with the live map and stop one that loses slopes or a whole feature.

build_tiles runs check() after the stages, before anything of the build is published. A resort is what
the segment's studio.json entry says; segments without one are grouped by place. What the studio decided
is not a loss: hidden segments count on both sides, and tracks taken off the map (the day export's
`removed`) are taken out of the live side first.
"""
from __future__ import annotations

import json
import os
import sys
from dataclasses import dataclass
from pathlib import Path

from tools.upload_r2 import NOT_FILES, _get_json, bucket_errors

PLACE_DEG = 0.2          # segments without a resort are grouped by places this far apart
MIN_LOSS_M = 300         # a resort losing less than this is never a reason: segments change names at borders
MAX_LENGTH_FALL = 20     # per cent of a resort's slope length
MAX_DESCENT_FALL = 10    # per cent of all descents


@dataclass(frozen=True)
class Summary:
    resorts: dict[str, tuple[int, int]]  # name -> (segments, metres)
    descents: int


def _place(lonlat) -> str:
    lon, lat = (round(v / PLACE_DEG) * PLACE_DEG for v in lonlat)
    return f'near {lat:.1f}, {lon:.1f}'


def summarise(segstats: dict, studio: dict | None, descents: list,
              removed: frozenset[str] = frozenset()) -> Summary:
    """One build's segments per resort and its descents, without the `removed` tracks (files without .gpx)."""
    entries = (studio or {}).get('segments') or {}
    gone = {d['id'] for d in descents if str(d.get('file', '')).removesuffix('.gpx') in removed}
    hidden = {sid: e['stats'] for sid, e in entries.items() if e.get('hidden') and e.get('stats')}
    resorts: dict[str, tuple[int, int]] = {}
    for sid, st in {**hidden, **segstats}.items():
        if st.get('d') and gone.issuperset(st['d']):
            continue
        name = entries.get(sid, {}).get('resort') or _place(st['c'])
        n, metres = resorts.get(name, (0, 0))
        resorts[name] = (n + 1, metres + st['len'])
    return Summary(resorts, sum(1 for d in descents if d.get('id') not in gone))


def compare(live: Summary, new: Summary) -> list[str]:
    """One sentence per broken rule; empty when the new build may be published."""
    reasons = []
    for name, (n, metres) in sorted(live.resorts.items()):
        new_n, new_metres = new.resorts.get(name, (0, 0))
        lost = metres - new_metres
        if lost < MIN_LOSS_M:
            continue
        if not new_n:
            reasons.append(f'{name} had {n} segments ({metres / 1000:.1f} km) and now has none.')
        elif lost * 100 > metres * MAX_LENGTH_FALL:
            reasons.append(f'{name} lost over {MAX_LENGTH_FALL}% of its slope length: '
                           f'{metres / 1000:.1f} km before, {new_metres / 1000:.1f} km now.')
    if (live.descents - new.descents) * 100 > live.descents * MAX_DESCENT_FALL:
        reasons.append(f'Descents fell by over {MAX_DESCENT_FALL}%: {live.descents} before, {new.descents} now.')
    return reasons


def report(live: Summary, new: Summary, set_aside: int = 0) -> str:
    """A table of every resort, live and new; `set_aside`: live descents the studio took off the map."""
    def row(name, a, b):
        return f'| {name} | {a[0]} | {b[0]} | {a[1] / 1000:.1f} | {b[1] / 1000:.1f} | {(b[1] - a[1]) / 1000:+.1f} |'

    def total(s):
        return sum(n for n, _ in s.resorts.values()), sum(m for _, m in s.resorts.values())

    lines = [f'Descents: {live.descents} live, {new.descents} new',
             f'Live descents set aside (hidden, binned or deleted): {set_aside}', '',
             '| Resort | Segments live | new | km live | new | change |', '|---|--:|--:|--:|--:|--:|']
    lines += [row(k, live.resorts.get(k, (0, 0)), new.resorts.get(k, (0, 0)))
              for k in sorted(live.resorts.keys() | new.resorts.keys())]
    lines.append(row('Total', total(live), total(new)))
    return '\n'.join(lines)


def read_removed(path: Path | None) -> frozenset[str]:
    """The tracks the day export says are off the map (tools.fetch_day writes the file), empty without one."""
    if path is None or not Path(path).exists():
        return frozenset()
    return frozenset(json.loads(Path(path).read_text(encoding='utf-8')))


def _load(path: Path | None):
    return None if path is None else json.loads(Path(path).read_text(encoding='utf-8'))


def _live_files(client, bucket: str, manifest: dict) -> dict | None:
    """The live build's segstats, studio and descents (those its manifest names), None when one is gone."""
    out = {}
    for name in ('segstats', 'studio', 'descents'):
        if name in manifest:
            out[name] = _get_json(client, bucket, manifest[name])
            if out[name] is None:
                print(f'::warning::not compared with the live map: {manifest[name]} cannot be read', flush=True)
                return None
    return out


def _say(text: str):
    """Into the log, and into the run's summary page on GitHub."""
    print(text, flush=True)
    summary = os.environ.get('GITHUB_STEP_SUMMARY')
    if summary:
        with open(summary, 'a', encoding='utf-8') as f:
            f.write(text + '\n\n')


def check_features(live: dict | None, names, accept: str | None):
    """Exit when the live map has something (its manifest's keys) that this build has not: a stage failed. The map
    then stays as it is until the next build, with its new days a night late. The basemap has its own rules."""
    lost = sorted(k for k in live or {} if k not in NOT_FILES + ('basemap', 'basemaplow', 'hillshade') and k not in names)
    if not lost:
        return
    print(f'::warning::this build has no {", ".join(lost)}, the live map has; see the warnings above', flush=True)
    if (accept or '').strip():
        return
    sys.exit(f'Not published: the build lacks {", ".join(lost)}, the live map is as it was. Start "Build and publish '
             'tiles" again; if that is meant, give the reason in accept_changes.')


def check(client, bucket: str, live: dict | None, files: dict[str, Path], removed: frozenset[str],
          accept: str | None):
    """Report the new build beside the live one (`live`: its manifest, None before the first publish) and
    exit when it loses slopes, unless `accept` gives the reason why it is meant to."""
    with bucket_errors('Not published: could not read the live build from the bucket'):
        old = (_live_files(client, bucket, live) if live else None) or {}  # nothing to compare with: all is new
    stats = [old.get('segstats') or {}, _load(files.get('segstats')) or {}]
    studios = [old.get('studio'), _load(files.get('studio'))]
    if all(stats) and None in studios:
        studios = [None, None]  # resort names on one side only would match nothing on the other
    before = summarise(stats[0], studios[0], old.get('descents') or [], removed)
    after = summarise(stats[1], studios[1], _load(files['descents']))
    _say(report(before, after, len(old.get('descents') or []) - before.descents))
    reasons = compare(before, after)
    if not reasons:
        return
    listed = '\n'.join(f'- {r}' for r in reasons)
    accept = ' '.join((accept or '').split())  # one line: it must not start a workflow command in the log
    if accept:
        _say(f'{listed}\nPublished anyway, the reason given: {accept}')
        return
    _say(listed)
    sys.exit('Not published: this build loses slopes, the live map is as it was.\n' + listed +
             '\nIf that is meant, start "Build and publish tiles" by hand and give the reason in accept_changes.')
