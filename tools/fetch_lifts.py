#!/usr/bin/env python3
"""Download lifts near the map's ski areas from OpenSkiData into json/lifts/lifts.geojson.

The renderer uses this file to tell lift rides from skiing (see LiftDatabase in
ski_renderer/src/main.rs); without it, lifts are only guessed from climbing.

Data: OpenSkiData (https://openskidata.org), built from OpenStreetMap.
(c) OpenStreetMap contributors, Open Database License (ODbL 1.0). The output file is a
derived database under the same licence; keep json/lifts/README.md next to it.

Lifts of the tracked areas listed in build/tracked_areas.json (written by fetch_runs.py --gpx) are
kept too, so run fetch_runs.py first. A lift counts for its smallest ski area only.

With SKIMAP_OSM_DIR set, the file is kept in that folder and downloaded only when it changed
(tools/osm_files.py).

    python tools/fetch_lifts.py [--km 12]
"""
import argparse
import json
import math
import os
import sys

try:  # run as a script (tools/ is on the path) or imported as tools.fetch_*
    from lift_runs import links_back
    from osm_files import env_folder, features
    from tracked_areas import AREAS_FILE, wanted
except ImportError:
    from tools.lift_runs import links_back
    from tools.osm_files import env_folder, features
    from tools.tracked_areas import AREAS_FILE, wanted

URL = "https://tiles.openskimap.org/geojson/lifts.geojson"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--km", type=float, default=12, help="keep lifts within this distance of a ski area [12]")
    ap.add_argument("--out", default=os.path.join(ROOT, "json", "lifts", "lifts.geojson"))
    ap.add_argument("--url", default=URL, help="OpenSkiData lifts.geojson (file:// for a downloaded copy)")
    ap.add_argument("--areas", help="tracked areas from fetch_runs.py --gpx [build/tracked_areas.json]")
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

    areas_file = args.areas or os.path.join(ROOT, str(AREAS_FILE))
    tracked = {"areas": {}, "runs": {}}
    if os.path.exists(areas_file):
        with open(areas_file, encoding="utf-8") as fi:
            tracked = json.load(fi)

    kept, scanned = [], 0
    for f in features(args.url, env_folder(), {"User-Agent": "skimap-fetch-lifts/1.0"}):
        scanned += 1
        g = f.get("geometry") or {}
        p = f.get("properties") or {}
        if g.get("type") != "LineString" or p.get("status") not in (None, "operating"):
            continue
        c = g.get("coordinates") or []
        if len(c) < 2 or not (near(*c[0][:2]) or near(*c[-1][:2]) or (tracked["areas"] and wanted(p, c, tracked["areas"], tracked["runs"]))):
            continue
        kept.append({"type": "Feature",
                     "properties": {"name": p.get("name"), "liftType": p.get("liftType"), "id": p.get("id"),
                                    **({"back": True} if links_back(f) else {})},
                     "geometry": {"type": "LineString", "coordinates": [[round(x, 6), round(y, 6)] for x, y, *_ in c]}})
    if scanned == 0 or not kept:
        sys.exit(f"Aborting: scanned {scanned} lifts, kept {len(kept)} (upstream format or filter mismatch)")
    kept.sort(key=lambda f: f["properties"]["id"] or "")
    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as fo:
        fo.write('{"type":"FeatureCollection","features":[\n')
        fo.write(",\n".join(json.dumps(f, ensure_ascii=False, separators=(",", ":")) for f in kept))
        fo.write("\n]}\n")
    print(f"Scanned {scanned} lifts, kept {len(kept)}: within {args.km:g} km of the {len(centres)} listed ski areas"
          + (f", or in one of the {len(tracked['areas'])} tracked ones" if tracked["areas"] else "") + f" -> {args.out}")


if __name__ == "__main__":
    main()
