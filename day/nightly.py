"""Start the nightly map build from the server's clock: GitHub's own schedule starts hours late."""
from __future__ import annotations

import json
import re
import sys
import time
import urllib.request
from datetime import datetime, timedelta, timezone

from .builds import BuildError

AT = "02:17"  # UTC
META = "nightly_started"
# Cloudflare's bot check refuses Python's default User-Agent.
USER_AGENT = "siterkep-day-server/1 (+https://github.com/skimap/skimap.github.io)"
MAX_DESCENTS = 40 * 1024 * 1024  # bytes of descents.json


def parse_at(value: str) -> str | None:
    """DAY_NIGHTLY as `HH:MM`, None for `off`; empty or bad gives the default (bad says so)."""
    value = value.strip()
    if value.lower() == "off":
        return None
    m = re.fullmatch(r"(\d{1,2}):(\d{2})", value)
    if m and int(m[1]) < 24 and int(m[2]) < 60:
        return f"{int(m[1]):02d}:{m[2]}"
    if value:
        print(f"DAY_NIGHTLY is not HH:MM or off, using {AT}", file=sys.stderr, flush=True)
    return AT


def fetch_json(url: str, opener=urllib.request.urlopen, limit: int | None = None, **parse):
    """The parsed JSON at `url`, or None on any failure (or a body over `limit` bytes)."""
    try:
        req = urllib.request.Request(url, headers={"Cache-Control": "no-cache", "User-Agent": USER_AGENT})
        with opener(req, timeout=30) as r:
            data = r.read() if limit is None else r.read(limit + 1)
        if limit is not None and len(data) > limit:
            return None
        return json.loads(data, **parse)
    except Exception:
        return None


def fetch_manifest(url: str, opener=urllib.request.urlopen) -> dict | None:
    """The published latest.json, or None on any failure."""
    manifest = fetch_json(url, opener)
    return manifest if isinstance(manifest, dict) else None


def fetch_descents(url: str, opener=urllib.request.urlopen) -> list | None:
    """The `file` of every record of a published descents.json, or None on any failure. Each record is
    reduced to that name as it is parsed, so the profiles are never held together."""
    names = fetch_json(url, opener, MAX_DESCENTS, object_hook=lambda o: o.get("file"))
    return names if isinstance(names, list) else None


class Nightly:
    """Starts one nightly build per night, inside `window_h` hours from `at` (UTC). The night it last
    started is kept in the store, so a restart does not start it again."""

    def __init__(self, store, builds, manifest, clock=time.time, at=AT, window_h=4):
        self.store, self.builds, self.manifest, self.clock = store, builds, manifest, clock
        self.hour, self.minute = map(int, at.split(":"))
        self.window = timedelta(hours=window_h)
        self.told = None

    def tick(self) -> bool:
        """True when this call started a build. Never raises."""
        try:
            now = datetime.fromtimestamp(self.clock(), timezone.utc)
            start = now.replace(hour=self.hour, minute=self.minute, second=0, microsecond=0)
            if start > now:
                start -= timedelta(days=1)  # the window may run over midnight
            night = start.date().isoformat()
            if now - start >= self.window or self.store.get_meta(META) == night:
                return False
            if (self.manifest() or {}).get("paused"):
                return False
            self.builds.start(nightly=True)
            self.store.set_meta(META, night)
            return True
        except BuildError as e:  # no token, or try again at the next tick; said once a night
            if self.told != night:
                self.told = night
                print("nightly: the build did not start:", e.code, file=sys.stderr, flush=True)
            return False
        except Exception as e:
            print("nightly", type(e).__name__, file=sys.stderr, flush=True)
            return False
