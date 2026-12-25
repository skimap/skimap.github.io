"""Warn the owners when the published map is old, was made from an old copy of the tracks, or the last build
failed: one push per incident, and one when the map updates again."""
from __future__ import annotations

import sys
import time
from datetime import datetime, timezone

from .builds import BuildError

META = "map_incident"  # empty, or the kind that opened the incident
# 26 and not 24: a nightly that takes a few minutes longer than the night before must not warn.
OLD_H = 26
TRACKS_OLD_H = 50  # one night without the day server is nothing, two are


def _time(manifest: dict | None, key: str) -> float | None:
    try:
        at = datetime.strptime(manifest[key], "%Y-%m-%dT%H:%M:%SZ")
    except (KeyError, TypeError, ValueError):
        return None
    return at.replace(tzinfo=timezone.utc).timestamp()


class MapWatch:
    """The open incident is kept in the store, so a restart does not warn again."""

    def __init__(self, store, builds, manifest, notify, clock=time.time, old_h=OLD_H):
        self.store, self.builds, self.manifest, self.notify, self.clock = store, builds, manifest, notify, clock
        self.old_s = old_h * 3600

    def tick(self) -> str | None:
        """The kind it sent, or None. Never raises."""
        try:
            manifest = self.manifest()
            built = _time(manifest, "built")
            if built is None:
                return None  # unreadable: the network may be down, say nothing
            old = self.clock() - built > self.old_s
            exported = _time(manifest, "exported")
            tracks_old = exported is not None and built - exported > TRACKS_OLD_H * 3600
            try:
                # a failure counts since the publish, or since a later undo put this map back
                health = self.builds.health(max(built, _time(manifest, "paused") or built))
            except BuildError:
                health = None  # judge by age only
            incident = self.store.get_meta(META) or ""
            if not incident:
                kind = "map_failed" if health == "failed" else "map_old" if old else "map_tracks" if tracks_old else None
                if kind is None:
                    return None
                state = kind
            else:
                # a failure is only over once GitHub can say none is newer than the map
                # and putting an older map back (`paused`) is not the map updating again
                if old or tracks_old or health == "failed" or (
                        incident == "map_failed" and (health != "ok" or manifest.get("paused"))):
                    return None
                kind, state = "map_ok", ""
            self.store.set_meta(META, state)
            self.notify(kind)
            return kind
        except Exception as e:
            print("map watch", type(e).__name__, file=sys.stderr, flush=True)
            return None
