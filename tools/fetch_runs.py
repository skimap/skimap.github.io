#!/usr/bin/env python3
"""Download the official ski runs near the map's ski areas from OpenSkiData into json/runs/runs.geojson.

The surface stage matches measured segments to these runs to name them and to compare the
measured grade with the signed one.

Data: OpenSkiData (https://openskidata.org), built from OpenStreetMap.
(c) OpenStreetMap contributors, Open Database License (ODbL 1.0). The output file is a
derived database under the same licence; keep json/runs/README.md next to it.

    python tools/fetch_runs.py [--km 12]
"""
import argparse
import json
import math
import os
import sys
import urllib.request

try:  # run as a script (tools/ is on the path) or imported as tools.fetch_*
    from geojson_stream import iter_features
except ImportError:
    from tools.geojson_stream import iter_features

URL = "https://tiles.openskimap.org/geojson/runs.geojson"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def keep_feature(f, near):
    """The feature to keep (id, name, ref, difficulty, area, line) or None if it is not an operating downhill run near a ski area."""
    g = f.get("geometry") or {}
    p = f.get("properties") or {}
    if g.get("type") != "LineString" or p.get("status") not in (None, "operating"):
        return None
    if "downhill" not in (p.get("uses") or []):
        return None
    c = g.get("coordinates") or []
    if not any(near(x, y) for x, y, *_ in c):
        return None
    areas = p.get("skiAreas") or []
    area = ((areas[0].get("properties") or {}).get("id")) if areas else None
    return {"type": "Feature",
            "properties": {"id": p.get("id"), "name": p.get("name"), "ref": p.get("ref"),
                           "difficulty": p.get("difficulty"), "area": area},
            "geometry": {"type": "LineString", "coordinates": [[round(x, 6), round(y, 6)] for x, y, *_ in c]}}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--km", type=float, default=12, help="keep runs within this distance of a ski area [12]")
    ap.add_argument("--out", default=os.path.join(ROOT, "json", "runs", "runs.geojson"))
    args = ap.parse_args()

    areas = json.load(open(os.path.join(ROOT, "frontend", "public", "map_data.json"), encoding="utf-8"))["ski_areas"]
    centres = list(areas.values())  # [lat, lon]
    if not centres:
        sys.exit("No ski areas in frontend/public/map_data.json")

    def near(lon, lat):
        for la, lo in centres:
            if abs(la - lat) < 0.2 and math.hypot(la - lat, (lo - lon) * math.cos(math.radians(lat))) * 111 < args.km:
                return True
        return False

    kept, scanned = [], 0
    req = urllib.request.Request(URL, headers={"User-Agent": "skimap-fetch-runs/1.0"})
    with urllib.request.urlopen(req) as r:
        for f in iter_features(r):
            scanned += 1
            k = keep_feature(f, near)
            if k:
                kept.append(k)
    if scanned == 0 or not kept:
        sys.exit(f"Aborting: scanned {scanned} runs, kept {len(kept)} (upstream format or filter mismatch)")
    kept.sort(key=lambda f: f["properties"]["id"] or "")
    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as fo:
        fo.write('{"type":"FeatureCollection","features":[\n')
        fo.write(",\n".join(json.dumps(f, ensure_ascii=False, separators=(",", ":")) for f in kept))
        fo.write("\n]}\n")
    print(f"Scanned {scanned} runs, kept {len(kept)} near {len(centres)} ski areas -> {args.out}")


if __name__ == "__main__":
    main()
