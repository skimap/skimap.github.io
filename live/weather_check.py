"""Compares our own copy of Open-Meteo with the public one, place by place. Standard library only.

    python3 -m live.weather_check http://127.0.0.1:8789

Asks each of them once for every place. Ends with 0 when they agree, and with 1 when they do not.
"""
from __future__ import annotations

import sys
import time

from live.forecast import COLUMNS, FREE, _hourly, _url, ask

# Ski areas from the Alps to Sweden and Bulgaria: every weather model that Europe's ski areas get.
PLACES = {
    "Saalbach": ("47.3700", "12.6500", 1800), "Murau": ("47.0800", "14.1000", 1700), "Stuhleck": ("47.5700", "15.7900", 1400),
    "Alta Badia": ("46.5500", "11.8800", 2000), "Livigno": ("46.5400", "10.1300", 2300), "Les 3 Vallées": ("45.3300", "6.5800", 2200),
    "Zermatt": ("45.9800", "7.7200", 2600), "Chopok": ("48.9500", "19.5900", 1600), "Baqueira": ("42.7000", "0.9500", 2100),
    "Åre": ("63.4000", "13.0800", 900), "Bansko": ("41.7900", "23.4600", 2000), "Cairngorm": ("57.1300", "-3.6700", 900),
}
ENOUGH = 0.95  # a new run of a weather model reaches one of the two some minutes earlier


def agree(a: dict[str, list], b: dict[str, list]) -> float:
    """The share of the hourly values that are the same; 0 when the hours themselves differ."""
    if a["time"] != b["time"]:
        return 0.0
    pairs = [p for k in COLUMNS[1:] for p in zip(a[k], b[k])]
    return sum(x == y and x is not None for x, y in pairs) / len(pairs)


def check(own: str, fetch=ask, out=print) -> bool:
    good = 0
    for name, place in PLACES.items():
        got = []
        for who, base, wait in (("our copy", own, 60), ("the public service", FREE, 20)):
            started = time.monotonic()
            try:
                got.append((_hourly(fetch(_url(place, base), wait)), time.monotonic() - started))
            except (OSError, ValueError) as e:
                out(f"  {name:14} no answer from {who}: {e}")
                break
        else:
            (mine, took), (public, _) = got
            share = agree(mine, public)
            good += share >= ENOUGH
            out(f"  {name:14} {share:6.1%} the same, answered in {took:.1f} s")
    out(f"{good} of {len(PLACES)} places agree.")
    return good == len(PLACES)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    sys.exit(0 if check(sys.argv[1].rstrip("/")) else 1)
