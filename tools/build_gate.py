"""Decide whether a run of the tiles workflow builds, whether it builds new European sun, and whether it
compares the build cache with fresh results.

The workflow's `gate` job runs `python -m tools.build_gate`. GitHub's own schedule starts hours late,
so the day server starts the nightly (the `nightly` input); the schedule stays as a fallback.
"""
import json
import os
from datetime import datetime, timedelta, timezone

from tools.check_tiles_live import _fetch

MANIFEST_URL = 'https://tiles.siterkep.hu/latest.json'
FRESH = timedelta(hours=12)


def is_automatic(event: str, nightly: bool, accepted: bool = False) -> bool:
    """Anything but an owner's manual start; the day server's nightly is a dispatch, but automatic.
    Only an owner gives a reason to accept changes, so such a run is theirs even with `nightly` ticked.
    An automatic run never publishes over a pause."""
    return event != 'workflow_dispatch' or (nightly and not accepted)


def decide(event: str, nightly: bool, manifest: dict | None, now: datetime,
           accepted: bool = False) -> tuple[bool, bool, str]:
    """(go, eu, reason). A manifest that is missing or unreadable never stops a build."""
    eu = event == 'schedule' or nightly
    manifest = manifest if isinstance(manifest, dict) else {}
    if manifest.get('paused') and is_automatic(event, nightly, accepted):
        return False, eu, 'Not building: the map was put back and automatic builds are paused.'
    if event == 'schedule':
        try:
            built = datetime.strptime(manifest['built'], '%Y-%m-%dT%H:%M:%SZ').replace(tzinfo=timezone.utc)
        except (KeyError, TypeError, ValueError):
            built = None
        if built and now - built < FRESH:
            return False, eu, 'Not building: the map was built less than 12 hours ago.'
    return True, eu, 'Building, with new European sun.' if eu else 'Building, without new European sun.'


def is_compare(automatic: bool, now: datetime) -> bool:
    """Automatic builds on a Sunday (UTC) use nothing from the build cache and fail where it held something
    else: how a cache key that misses something is found."""
    return automatic and now.astimezone(timezone.utc).weekday() == 6


def main(fetch=_fetch, now: datetime | None = None) -> None:
    try:
        manifest = json.loads(fetch(MANIFEST_URL))
    except Exception:  # HTTP error, network error or not JSON
        manifest = None
    event, nightly = os.environ.get('GITHUB_EVENT_NAME', ''), os.environ.get('NIGHTLY') == 'true'
    accepted = bool(os.environ.get('ACCEPT_CHANGES', '').strip())
    now = now or datetime.now(timezone.utc)
    go, eu, reason = decide(event, nightly, manifest, now, accepted)
    automatic = is_automatic(event, nightly, accepted)
    print(reason)
    with open(os.environ['GITHUB_OUTPUT'], 'a', encoding='utf-8') as out:
        out.write(f'go={str(go).lower()}\neu={str(eu).lower()}\n'
                  f'automatic={str(automatic).lower()}\ncompare={str(is_compare(automatic, now)).lower()}\n')


if __name__ == '__main__':
    main()
