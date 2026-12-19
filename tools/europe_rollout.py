"""The order the European stages work in, and the per-area status they leave behind.

The owner's priority list (build/priority.json, a JSON list of area ids written by tools/fetch_day.py) only
changes the order of the sun and terrain-shading work; the time budgets stay as they are. A missing, empty or
malformed list changes nothing. write_status publishes which areas are done, so the owner UI can show it.
"""
import json
import re
from datetime import datetime, timezone
from pathlib import Path

AREA_RE = re.compile(r"[A-Za-z0-9_-]{1,64}")
PRIORITY_MAX = 100


def load_priority(path: Path) -> list[str]:
    """The area ids in the priority file: well-formed strings only, deduplicated; [] when the file is
    missing, unreadable or not a list."""
    try:
        raw = json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []
    if not isinstance(raw, list):
        return []
    out: list[str] = []
    for v in raw:
        if isinstance(v, str) and AREA_RE.fullmatch(v) and v not in out:
            out.append(v)
            if len(out) == PRIORITY_MAX:
                break
    return out


def prioritised(items: list, key, priority) -> list:
    """The items whose key is in `priority` first, in priority order, then the rest in their original order."""
    rank = {p: i for i, p in enumerate(dict.fromkeys(priority))}  # the first mention of an id counts
    first = [[] for _ in rank]
    rest = []
    for it in items:
        r = rank.get(key(it))
        (rest if r is None else first[r]).append(it)
    return [it for group in first for it in group] + rest


def write_status(path: Path, progress: dict) -> Path:
    """Write the per-area status as compact JSON; an area in neither list is waiting."""
    sun = progress.get("sun") or {}
    status = {
        "built": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "sun": {"done": sorted(a for a, s in sun.items() if s == "done"),
                "failed": sorted(a for a, s in sun.items() if s == "failed")},
        "shade": sorted(progress.get("shade") or []),
    }
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(status, separators=(",", ":")), encoding="utf-8")
    return path
