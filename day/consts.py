"""Constants and patterns shared by the store and its mixins (day.store re-exports them)."""
import re
import unicodedata

from .errors import StoreError

PRIORITY_MAX = 100
AREA_ID = re.compile(r"[A-Za-z0-9_-]{1,64}")
SEGMENT_TARGET = re.compile(r"[A-Za-z0-9_-]{1,64}")  # also what POST /day/admin/<id> accepts
# A track is a visitor's upload ("day-<upload id>") or an archive GPX file's name without ".gpx",
# which may hold spaces and accents ("Mátra 5") but no path or control characters.
TRACK_TARGET = re.compile(r"[^\x00-\x1f\x7f/\\]{1,120}")
SAFE_ORIG = re.compile(r"(?:a-)?[A-Za-z0-9_-]{1,64}")  # an upload id, or "a-" + an archive original's id


def clean_text(value):
    """A resort or skier: 1-120 characters without control characters once stripped, or None.
    Anything else is 400 bad_meta."""
    if value is None:
        return None
    if not isinstance(value, str):
        raise StoreError(400, "bad_meta")
    s = value.strip()
    if not 1 <= len(s) <= 120 or any(unicodedata.category(c) == "Cc" for c in s):
        raise StoreError(400, "bad_meta")
    return s
