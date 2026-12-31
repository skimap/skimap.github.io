#!/usr/bin/env python3
"""Download the official ski runs near the map's ski areas from OpenSkiData into json/runs/runs.geojson.

The surface stage matches measured segments to these runs to name them and to compare the
measured grade with the signed one.

Data: OpenSkiData (https://openskidata.org), built from OpenStreetMap.
(c) OpenStreetMap contributors, Open Database License (ODbL 1.0). The output file is a
derived database under the same licence; keep json/runs/README.md next to it.

With --gpx, every ski area that has a recorded descent in those files is kept as well, wherever it
is, and listed in build/tracked_areas.json for fetch_lifts.py. A run counts for its smallest ski area
only (tools/tracked_areas.py). The lifts of a circuit such as the Sellaronda, which OpenSkiData gives as
runs too, are left out (tools/lift_runs.py).

With SKIMAP_OSM_DIR set, the file is kept in that folder and downloaded only when it changed
(tools/osm_files.py).

    python tools/fetch_runs.py [--km 12] [--gpx build/gpx]
"""
import argparse
import json
import math
import os
import sys
import tempfile

try:  # run as a script (tools/ is on the path) or imported as tools.fetch_*
    from fetch_lifts import URL as LIFTS_URL
    from lift_runs import LiftPoints
    from osm_files import env_folder, features
    from tracked_areas import AREAS_FILE, AreaTracker, descent_points, operating_downhill, ski_area_ids, smallest, ungroomed, wanted
except ImportError:
    from tools.fetch_lifts import URL as LIFTS_URL
    from tools.lift_runs import LiftPoints
    from tools.osm_files import env_folder, features
    from tools.tracked_areas import AREAS_FILE, AreaTracker, descent_points, operating_downhill, ski_area_ids, smallest, ungroomed, wanted

URL = "https://tiles.openskimap.org/geojson/runs.geojson"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def keep_feature(f, near, tracked=(), runs=()):
    """The feature to keep (id, name, ref, difficulty, area, `wild` if ungroomed, line) or None if it is not an operating downhill
    run near a ski area or of a tracked one. `area` is its first ski area; for a run kept only because of a
    tracked area it is that area, the smallest of its own (`runs`: run count per area)."""
    if not operating_downhill(f):
        return None
    p = f.get("properties") or {}
    c = f["geometry"].get("coordinates") or []
    close = any(near(x, y) for x, y, *_ in c)
    if not (close or (tracked and wanted(p, c, tracked, runs))):
        return None
    ids = ski_area_ids(p)
    area = (ids[0] if close else smallest(ids, runs)) if ids else None
    return {"type": "Feature",
            "properties": {"id": p.get("id"), "name": p.get("name"), "ref": p.get("ref"),
                           "difficulty": p.get("difficulty"), "area": area, **({"wild": True} if ungroomed(p) else {})},
            "geometry": {"type": "LineString", "coordinates": [[round(x, 6), round(y, 6)] for x, y, *_ in c]}}


def slim(f):
    """What keep_feature reads of a run, to set it aside on disk."""
    p = f["properties"]
    return {"properties": {**{k: p.get(k) for k in ("id", "name", "ref", "difficulty", "grooming", "status", "uses")},
                           "skiAreas": [{"properties": {"id": i}} for i in ski_area_ids(p)]},
            "geometry": {"type": "LineString", "coordinates": [c[:2] for c in f["geometry"].get("coordinates") or []]}}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--km", type=float, default=12, help="keep runs within this distance of a ski area [12]")
    ap.add_argument("--out", default=os.path.join(ROOT, "json", "runs", "runs.geojson"))
    ap.add_argument("--gpx", help="folder of GPX tracks: also keep every ski area with a recorded descent")
    ap.add_argument("--url", default=URL, help="OpenSkiData runs.geojson (file:// for a downloaded copy)")
    ap.add_argument("--lifts-url", default=LIFTS_URL, help="OpenSkiData lifts.geojson")
    ap.add_argument("--areas", help="where --gpx lists the tracked areas [build/tracked_areas.json]")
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
    points = descent_points(args.gpx) if args.gpx else []
    tracker = AreaTracker(points) if len(points) else None
    tracked, counts, own = {}, {}, {}  # own: the smallest ski area of every kept run

    lifts = LiftPoints(features(args.lifts_url, env_folder()))
    kept, scanned, rides = [], 0, 0
    # Which areas are tracked is known only after the last run, and a tracked area's runs can come anywhere
    # before that: with tracks, the runs are set aside on disk (not in memory) and chosen afterwards.
    with tempfile.TemporaryFile("w+", encoding="utf-8") as aside:
        for f in features(args.url, env_folder()):
            scanned += 1
            if operating_downhill(f) and lifts.ride(f):
                rides += 1
                continue
            if tracker is None:
                k = keep_feature(f, near)
                if k:
                    kept.append(k)
            elif operating_downhill(f):
                tracker.add(f)
                aside.write(json.dumps(slim(f), separators=(",", ":")) + "\n")
        if tracker is not None:
            tracked, counts = tracker.areas(), tracker.run_counts()
            aside.seek(0)
            for line in aside:
                f = json.loads(line)
                k = keep_feature(f, near, tracked, counts)
                if k:
                    kept.append(k)
                    ids = ski_area_ids(f["properties"])
                    if ids and f["properties"].get("id"):
                        own[f["properties"]["id"]] = smallest(ids, counts)
    if scanned == 0 or not kept:
        sys.exit(f"Aborting: scanned {scanned} runs, kept {len(kept)} (upstream format or filter mismatch)")
    kept.sort(key=lambda f: f["properties"]["id"] or "")
    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as fo:
        fo.write('{"type":"FeatureCollection","features":[\n')
        fo.write(",\n".join(json.dumps(f, ensure_ascii=False, separators=(",", ":")) for f in kept))
        fo.write("\n]}\n")
    if args.gpx:
        os.makedirs(os.path.dirname(areas_file), exist_ok=True)
        with open(areas_file, "w", encoding="utf-8") as fo:
            json.dump({"areas": tracked, "runs": counts, "own": dict(sorted(own.items()))}, fo, ensure_ascii=False)
        print(f"Tracked: {len(tracked)} ski areas with a recorded descent -> {areas_file}")
    elif os.path.exists(areas_file):
        os.remove(areas_file)  # an earlier run's list must not reach fetch_lifts
    print(f"Scanned {scanned} runs, left out {rides} lifts of circuits, kept {len(kept)}: within {args.km:g} km of the {len(centres)} listed ski areas"
          + (f", or in one of the {len(tracked)} tracked ones" if args.gpx else "") + f" -> {args.out}")


if __name__ == "__main__":
    main()
