"""What the homeserver says about its backups, for the owner's Backup row.

The VM only makes the nightly snapshot; whether a copy was fetched and passed its checks is known on the
homeserver alone. After each good copy its pull script sends the names of the copies it holds
(day/deploy/backup/skimap-backup-pull.sh), so a report that got lost is made good by the next one.
"""
import json
import re
from datetime import datetime, timezone

META = "backup_copies"
MAX_COPIES = 400
AHEAD_S = 3600  # a copy dated later than this is from a wrong clock and would look new for ever
STAMP_RE = re.compile(r"\d{4}-\d\d-\d\dT\d{4}Z", re.ASCII)


class BadReport(Exception):
    pass


def _time(stamp: str) -> datetime:
    return datetime.strptime(stamp, "%Y-%m-%dT%H%MZ").replace(tzinfo=timezone.utc)


def save_report(store, body: dict, now: float) -> None:
    """Keep the reported copies in place of the ones before. Raises BadReport, and then changes nothing."""
    stamps = body.get("copies")
    if not isinstance(stamps, list) or not stamps or len(stamps) > MAX_COPIES:
        raise BadReport
    times = set()
    for s in stamps:
        if not isinstance(s, str) or not STAMP_RE.fullmatch(s):
            raise BadReport
        try:
            times.add(_time(s))
        except ValueError:  # month 13
            raise BadReport from None
    good = sorted(t for t in times if t.timestamp() <= now + AHEAD_S)
    if not good:
        raise BadReport
    store.set_meta(META, json.dumps([t.strftime("%Y-%m-%dT%H:%M:%SZ") for t in good]))


def copies(store) -> list[str]:
    """ISO times (UTC) of the copies in the last report, the newest last."""
    return json.loads(store.get_meta(META) or "[]")
