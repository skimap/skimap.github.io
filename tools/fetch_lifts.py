#!/usr/bin/env python3
"""Download lifts near the map's ski areas from OpenSkiData into json/lifts/lifts.geojson.

The renderer uses this file to tell lift rides from skiing (see LiftDatabase in
ski_renderer/src/main.rs); without it, lifts are only guessed from climbing.

Data: OpenSkiData (https://openskidata.org), built from OpenStreetMap.
(c) OpenStreetMap contributors, Open Database License (ODbL 1.0). The output file is a
derived database under the same licence; keep json/lifts/README.md next to it.

    python tools/fetch_lifts.py [--km 12]
"""
import argparse
import codecs
import json
import math
import os
import re
import sys
import urllib.request

URL = "https://tiles.openskimap.org/geojson/lifts.geojson"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def iter_features(stream, chunk_size=65536):
    """Yield GeoJSON Feature dicts from a FeatureCollection stream regardless of whitespace/newlines."""
    utf8 = codecs.getincrementaldecoder("utf-8")()
    decoder = json.JSONDecoder()
    buf = ""
    in_features = False

    while True:
        raw = stream.read(chunk_size)
        buf += utf8.decode(raw, final=not raw)

        if not in_features:
            m = re.search(r'"features"\s*:\s*\[', buf)
            if m:
                buf = buf[m.end():]
                in_features = True
            elif len(buf) > 1024:
                buf = buf[-64:]

        if in_features:
            while True:
                buf = buf.lstrip(" \t\r\n,")
                if not buf:
                    break
                if buf[0] == "]":
                    return
                try:
                    feat, idx = decoder.raw_decode(buf)
                except json.JSONDecodeError:
                    break
                buf = buf[idx:]
                yield feat

        if not raw:
            if not in_features:
                raise ValueError("GeoJSON stream missing 'features' array")
            return


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--km", type=float, default=12, help="keep lifts within this distance of a ski area [12]")
    ap.add_argument("--out", default=os.path.join(ROOT, "json", "lifts", "lifts.geojson"))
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
    req = urllib.request.Request(URL, headers={"User-Agent": "skimap-fetch-lifts/1.0"})
    with urllib.request.urlopen(req) as r:
        for f in iter_features(r):
            scanned += 1
            g = f.get("geometry") or {}
            p = f.get("properties") or {}
            if g.get("type") != "LineString" or p.get("status") not in (None, "operating"):
                continue
            c = g.get("coordinates") or []
            if len(c) < 2 or not (near(*c[0][:2]) or near(*c[-1][:2])):
                continue
            kept.append({"type": "Feature",
                         "properties": {"name": p.get("name"), "liftType": p.get("liftType"), "id": p.get("id")},
                         "geometry": {"type": "LineString", "coordinates": [[round(x, 6), round(y, 6)] for x, y, *_ in c]}})
    if scanned == 0 or not kept:
        sys.exit(f"Aborting: scanned {scanned} lifts, kept {len(kept)} (upstream format or filter mismatch)")
    kept.sort(key=lambda f: f["properties"]["id"] or "")
    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as fo:
        fo.write('{"type":"FeatureCollection","features":[\n')
        fo.write(",\n".join(json.dumps(f, ensure_ascii=False, separators=(",", ":")) for f in kept))
        fo.write("\n]}\n")
    print(f"Scanned {scanned} lifts, kept {len(kept)} near {len(centres)} ski areas -> {args.out}")


if __name__ == "__main__":
    main()
