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


def fetch_manifest(url: str, opener=urllib.request.urlopen) -> dict | None:
    """The published latest.json, or None on any failure."""
    try:
        req = urllib.request.Request(url, headers={"Cache-Control": "no-cache", "User-Agent": USER_AGENT})
        with opener(req, timeout=30) as r:
            manifest = json.loads(r.read())
    except Exception:
        return None
    return manifest if isinstance(manifest, dict) else None


class Nightly:
    """Starts one nightly build per night, inside `window_h` hours from `at` (UTC). The night it last
    started is kept in the store, so a restart does not start it again."""

    def __init__(self, store, builds, manifest, clock=time.time, at=AT, window_h=4):
        self.store, self.builds, self.manifest, self.clock = store, builds, manifest, clock
        self.hour, self.minute = map(int, at.split(":"))
        self.window = timedelta(hours=window_h)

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
        except BuildError:
            return False  # no token, or try again at the next tick
        except Exception as e:
            print("nightly", type(e).__name__, file=sys.stderr, flush=True)
            return False
