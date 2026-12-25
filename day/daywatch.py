"""Which waiting days the map holds: once per new map version, look for the waiting uploads' files in the published
descents.json. The map itself says whether a day is on it, not the time it was built. The list of a person's days follows
at once, at any hour; the push that tells them waits for the daytime."""
from __future__ import annotations

import re
import sys
import time
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

META = "day_watch"  # the last map version looked through
PUSH_FROM_HOUR, PUSH_UNTIL_HOUR = 8, 21  # Hungarian time: nobody is woken by a night build
PART_FILE = re.compile(r"day-(.+)-\d+\.gpx")  # as tools/fetch_day.py names a visitor's parts


def hungarian_time():
    """Europe/Budapest, or plain UTC+1 where the machine has no time zone data."""
    try:
        return ZoneInfo("Europe/Budapest")
    except Exception:
        return timezone(timedelta(hours=1))


ZONE = hungarian_time()


class DayWatch:
    """`manifest()` gives latest.json, `descents(path)` the file names in that map's descents.json (both
    None on failure), `push(endpoints)` sends; None: there is no push key, so the days wait to be told."""

    def __init__(self, store, manifest, descents, push, clock=time.time):
        self.store, self.manifest, self.descents, self.push, self.clock = store, manifest, descents, push, clock
        self.unread = None  # the map version whose descents.json was already logged as unreadable

    def tick(self) -> int:
        """How many pushes it sent. Never raises; a failed read is tried again at the next tick."""
        try:
            waiting = set(self.store.waiting_uploads())
            if not waiting:
                return 0
            self.look(waiting)
            return self.tell()
        except Exception as e:
            print("day watch", type(e).__name__, file=sys.stderr, flush=True)
            return 0

    def look(self, waiting) -> None:
        """Note which of `waiting` a new map holds; the same map is read once."""
        manifest = self.manifest() or {}
        version, path = manifest.get("version"), manifest.get("descents")
        if not isinstance(version, str) or not isinstance(path, str) or version == self.store.get_meta(META):
            return
        names = self.descents(path)
        if names is None:
            if version != self.unread:  # once a map, not at every tick
                self.unread = version
                print("day watch: descents.json is too big or cannot be read", file=sys.stderr, flush=True)
            return
        found = {m[1] for m in (PART_FILE.fullmatch(n) for n in names if isinstance(n, str)) if m}
        self.store.set_on_map(sorted(found & waiting))
        self.store.set_meta(META, version)

    def tell(self) -> int:
        """Push for the days the map holds, in the daytime only: at night they wait for the morning."""
        if self.push is None or not PUSH_FROM_HOUR <= datetime.fromtimestamp(self.clock(), ZONE).hour < PUSH_UNTIL_HOUR:
            return 0
        endpoints = self.store.day_landed(self.store.untold_uploads())
        if endpoints:
            self.push(endpoints)
        return len(endpoints)
