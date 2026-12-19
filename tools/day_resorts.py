"""Write day/resorts.json: one (name, lat, lon) per named ski area."""
import json
import math
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
SOURCE = REPO / "json/ski_areas/ski_areas.geojson"
TARGET = REPO / "day/resorts.json"


def _mean(ring):
    pts = ring[:-1] if len(ring) > 1 and ring[0] == ring[-1] else ring
    return (math.fsum(p[1] for p in pts) / len(pts), math.fsum(p[0] for p in pts) / len(pts))


def _where(geom):
    kind, co = geom.get("type"), geom.get("coordinates")
    if kind == "Point":
        return co[1], co[0]
    if kind == "Polygon":
        return _mean(co[0])
    if kind == "MultiPolygon":
        return _mean(max((poly[0] for poly in co), key=len))
    return None


def resort_points(geojson: dict) -> list[list]:
    seen = set()
    for f in geojson.get("features", []):
        name = (f.get("properties") or {}).get("name")
        if not name or not f.get("geometry"):
            continue
        try:
            at = _where(f["geometry"])
        except (TypeError, IndexError, ZeroDivisionError):
            continue
        if at:
            seen.add((name, round(at[0], 5), round(at[1], 5)))
    return [list(r) for r in sorted(seen)]


def main() -> int:
    rows = resort_points(json.loads(SOURCE.read_text(encoding="utf-8")))
    TARGET.write_text(json.dumps(rows, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"wrote {len(rows)} resorts to {TARGET}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
