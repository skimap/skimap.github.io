"""Tell people their day is on the map: once per new map version, look for the waiting uploads' files in
the published descents.json. The map itself says whether a day is on it, not the time it was built."""
from __future__ import annotations

import re
import sys
import time

META = "day_watch"  # the last map version looked through
PART_FILE = re.compile(r"day-(.+)-\d+\.gpx")  # as tools/fetch_day.py names a visitor's parts


class DayWatch:
    """`manifest()` gives latest.json, `descents(path)` the file names in that map's descents.json (both
    None on failure), `push(endpoints)` sends."""

    def __init__(self, store, manifest, descents, push, clock=time.time):
        self.store, self.manifest, self.descents, self.push, self.clock = store, manifest, descents, push, clock

    def tick(self) -> int:
        """How many pushes it sent. Never raises; a failed read is tried again at the next tick."""
        try:
            waiting = set(self.store.waiting_uploads())
            if not waiting:
                return 0
            manifest = self.manifest() or {}
            version, path = manifest.get("version"), manifest.get("descents")
            if not isinstance(version, str) or not isinstance(path, str) or version == self.store.get_meta(META):
                return 0
            names = self.descents(path)
            if names is None:
                return 0
            found = {m[1] for m in (PART_FILE.fullmatch(n) for n in names if isinstance(n, str)) if m}
            endpoints = self.store.day_landed(sorted(found & waiting))
            self.store.set_meta(META, version)
            if endpoints:
                self.push(endpoints)
            return len(endpoints)
        except Exception as e:
            print("day watch", type(e).__name__, file=sys.stderr, flush=True)
            return 0
