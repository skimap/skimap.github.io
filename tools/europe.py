"""Every OpenSkiData downhill run in Europe, with a steepness estimate from the terrain model, as
europe.pmtiles: available everywhere, tracks or not. Phone tracks stay the measure wherever they exist;
this is the fallback, and the app marks it "≈".

    python -m tools.europe OUT_DIR

OpenSkiData's run coordinates carry heights taken from a terrain model (within about a metre of
Copernicus GLO-30 on a 38,000-point sample); where a run has none, the heights come from the terrain
model through the `dem` function build_europe is given (none without it). No tiles are fetched here
beyond what `dem` does. A run the terrain model cannot give heights for is left out. A run is cut
into pieces of about PIECE_M metres; a piece's grade is its height difference over its length.
Layers: eu_runs (one line per run: name, difficulty, ski area, avg/max %, length, drop) from
zoom 9, and eu_pieces (grade per piece) from zoom 12. Also writes areas.json, the ski areas
that have runs (name, centre, middle height, country), for weather and sun anywhere.
"""
import argparse
import csv
import json
import math
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

import numpy as np

try:
    from geojson_stream import iter_features
except ImportError:
    from tools.geojson_stream import iter_features

RUNS_URL = "https://tiles.openskimap.org/geojson/runs.geojson"
LIFTS_URL = "https://tiles.openskimap.org/geojson/lifts.geojson"
AREAS_URL = "https://tiles.openskimap.org/geojson/ski_areas.geojson"
AGENT = {"User-Agent": "skimap-fetch-runs/1.0"}
EUROPE = (-25.0, 34.0, 45.0, 72.0)  # west, south, east, north
PIECE_M = 100.0
M_PER_DEG = 111_320.0
COVER = 0.6  # share of a run's samples near a measured point for the run to be left out
COVER_RADIUS_M = 25.0
COVER_STEP_M = 20.0


def in_europe(lon, lat) -> bool:
    w, s, e, n = EUROPE
    return w < lon < e and s < lat < n


def keep_run(f):
    """The run to keep (id, name, ref, difficulty, ski area, coordinates with heights), or None."""
    g = f.get("geometry") or {}
    p = f.get("properties") or {}
    if g.get("type") != "LineString" or p.get("status") not in (None, "operating"):
        return None
    if "downhill" not in (p.get("uses") or []):
        return None
    c = g.get("coordinates") or []
    if len(c) < 2 or not in_europe(c[0][0], c[0][1]):
        return None
    areas = p.get("skiAreas") or []
    area = (areas[0].get("properties") or {}).get("id") if areas else None
    pts = [[round(x[0], 6), round(x[1], 6)] + ([round(x[2], 1)] if len(x) > 2 and x[2] is not None else [])
           for x in c]
    return {"id": p.get("id"), "name": p.get("name"), "ref": p.get("ref"), "diff": p.get("difficulty"),
            "area": area, "c": pts}


def keep_lift(f):
    """A lift to route on (id, name, type, ski area ids, [lon, lat] coordinates), or None: a European
    operating line that belongs to at least one ski area."""
    g = f.get("geometry") or {}
    p = f.get("properties") or {}
    if g.get("type") != "LineString" or p.get("status") not in (None, "operating"):
        return None
    c = g.get("coordinates") or []
    if len(c) < 2 or not in_europe(c[0][0], c[0][1]):
        return None
    areas = [a for a in ((s.get("properties") or {}).get("id") for s in p.get("skiAreas") or []) if a]
    if not areas:
        return None
    return {"id": p.get("id"), "name": p.get("name"), "type": p.get("liftType"), "areas": areas,
            "c": [[round(x[0], 6), round(x[1], 6)] for x in c]}


def write_route_inputs(runs, lifts, runs_path, lifts_path) -> tuple[int, int]:
    """JSON lines for tools.europe_routes: every kept run that has a ski area (with its heights) and every
    kept lift. Returns how many of each."""
    n_runs = n_lifts = 0
    with open(runs_path, "w", encoding="utf-8") as fr:
        for r in runs:
            if r["area"]:
                fr.write(json.dumps(r, ensure_ascii=False, separators=(",", ":")) + "\n")
                n_runs += 1
    with open(lifts_path, "w", encoding="utf-8") as fl:
        for lf in lifts:
            fl.write(json.dumps(lf, ensure_ascii=False, separators=(",", ":")) + "\n")
            n_lifts += 1
    return n_runs, n_lifts


def _centre(geom):
    t, c = geom.get("type"), geom.get("coordinates")
    if t == "Point":
        return c[0], c[1]
    ring = c[0] if t == "Polygon" else c[0][0] if t == "MultiPolygon" else None
    if not ring:
        return None
    return sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring)


def area_entry(f):
    """A downhill ski area in Europe as {id, name, lon, lat, elev, country}, or None."""
    p = f.get("properties") or {}
    if "downhill" not in (p.get("activities") or []) or p.get("status") not in (None, "operating"):
        return None
    hint = (p.get("viewportHint") or {}).get("center")
    centre = tuple(hint) if hint else _centre(f.get("geometry") or {})
    if not centre or not in_europe(*centre):
        return None
    st = p.get("statistics") or {}
    hi, lo = st.get("maxElevation"), st.get("minElevation")
    places = p.get("places") or []
    return {"id": p.get("id"), "name": p.get("name"), "lon": round(centre[0], 5), "lat": round(centre[1], 5),
            "elev": int(round((hi + lo) / 2)) if hi is not None and lo is not None else None,
            "country": places[0].get("iso3166_1Alpha2") if places else None}


def estimate(coords, piece_m=PIECE_M):
    """avg and max grade (%), length and drop (m), and the pieces as ([[lon, lat], ...], grade %),
    from a run's coordinates with heights; None when it has no heights or no length."""
    if len(coords) < 2 or any(len(p) < 3 or p[2] is None for p in coords):
        return None
    a = np.asarray(coords, float)
    kx = M_PER_DEG * math.cos(math.radians(a[0, 1]))
    step = np.hypot(np.diff(a[:, 0]) * kx, np.diff(a[:, 1]) * M_PER_DEG)
    cum = np.concatenate([[0.0], np.cumsum(step)])
    total = float(cum[-1])
    if total < 1.0:
        return None
    n = max(1, int(round(total / piece_m)))
    at = np.linspace(0.0, total, n + 1)
    z = np.interp(at, cum, a[:, 2])
    lon, lat = np.interp(at, cum, a[:, 0]), np.interp(at, cum, a[:, 1])
    grades = np.abs(np.diff(z)) / np.diff(at) * 100
    pieces = []
    for k in range(n):
        inside = [[round(float(a[i, 0]), 6), round(float(a[i, 1]), 6)]
                  for i in np.flatnonzero((cum > at[k]) & (cum < at[k + 1]))]
        line = [[round(float(lon[k]), 6), round(float(lat[k]), 6)], *inside,
                [round(float(lon[k + 1]), 6), round(float(lat[k + 1]), 6)]]
        pieces.append((line, round(float(grades[k]), 1)))
    return {"avg": round(float(grades.mean()), 1), "max": round(float(grades.max()), 1),
            "len": int(round(total)), "drop": int(round(float(a[:, 2].max() - a[:, 2].min()))), "pieces": pieces}


def write_layers(runs, runs_path, pieces_path) -> int:
    """GeoJSON lines for tippecanoe: one line per run with its numbers, one per piece with its grade.
    Returns how many runs had heights (the rest are left out)."""
    n = 0
    with open(runs_path, "w", encoding="utf-8") as fr, open(pieces_path, "w", encoding="utf-8") as fp:
        for r in runs:
            e = estimate(r["c"])
            if e is None:
                continue
            n += 1
            props = {"id": r["id"], "name": r["name"] or r.get("ref"), "diff": r["diff"], "area": r["area"],
                     "avg": e["avg"], "max": e["max"], "len": e["len"], "drop": e["drop"]}
            fr.write(json.dumps({"type": "Feature", "properties": props, "geometry": {
                "type": "LineString", "coordinates": [p[:2] for p in r["c"]]}}, ensure_ascii=False) + "\n")
            for line, g in e["pieces"]:
                fp.write(json.dumps({"type": "Feature", "properties": {"id": r["id"], "g": g},
                                     "geometry": {"type": "LineString", "coordinates": line}}) + "\n")
    return n


def has_heights(run) -> bool:
    """Whether every point of the run has a height."""
    return all(len(p) > 2 and p[2] is not None for p in run["c"])


def fill_heights(runs, dem) -> tuple[int, int]:
    """Give the points lacking a height one from `dem(lon, lat)` (arrays in, array out, NaN where
    unknown), asked once per 1-degree cell; heights already there stay. A cell that fails leaves its
    points as they were and the other cells keep theirs. Mutates the runs and returns (filled,
    unplaced): runs that now have heights, runs that still lack them (the terrain model could not say,
    it raised, or there is none)."""
    missing = [r for r in runs if not has_heights(r)]
    if not missing:
        return 0, 0
    if dem is not None:
        cells: dict[tuple[int, int], list] = {}
        for r in missing:
            for i, p in enumerate(r["c"]):
                if len(p) < 3 or p[2] is None:
                    cells.setdefault((math.floor(p[1]), math.floor(p[0])), []).append((r, i))
        failed, start = 0, time.monotonic()
        for (cell_lat, cell_lon), where in cells.items():
            try:
                lon = np.array([r["c"][i][0] for r, i in where], float)
                lat = np.array([r["c"][i][1] for r, i in where], float)
                z = np.asarray(dem(lon, lat), float)
                if z.shape != lon.shape:
                    raise ValueError(f"terrain model returned {z.shape}, wanted {lon.shape}")
            except Exception as e:
                failed += 1
                print(f"warning: europe heights not filled for cell {cell_lat},{cell_lon}: "
                      f"{type(e).__name__}: {e}", file=sys.stderr)
                continue
            for (r, i), h in zip(where, z):
                if math.isfinite(h):
                    r["c"][i] = r["c"][i][:2] + [round(float(h), 1)]
        print(f"europe heights: {len(cells)} cells, {failed} failed, {time.monotonic() - start:.1f}s")
    filled = sum(has_heights(r) for r in missing)
    return filled, len(missing) - filled


def _cos(lat) -> float:
    return max(math.cos(math.radians(lat)), 0.01)


class _PointGrid:
    """Descent points in a grid of about `radius_m` cells, to ask whether any lies within radius_m."""

    def __init__(self, points_csv: Path, radius_m: float):
        self.r = radius_m
        self.dlat = radius_m / M_PER_DEG
        self.cells: dict[tuple[int, int, int], list] = {}
        with open(points_csv, newline="") as f:
            rows = csv.reader(f)
            head = next(rows, None)
            if head is None:
                return
            i_lon, i_lat = head.index("lon"), head.index("lat")
            for row in rows:
                lon, lat = float(row[i_lon]), float(row[i_lat])
                self.cells.setdefault(self._key(lon, lat), []).append((lon, lat))

    def _key(self, lon, lat, band=None):
        band = math.floor(lat) if band is None else band
        dlon = self.r / (M_PER_DEG * _cos(band + 0.5))  # one cell width per 1-degree latitude band
        return band, math.floor(lat / self.dlat), math.floor(lon / dlon)

    def __bool__(self):
        return bool(self.cells)

    def near(self, lon, lat) -> bool:
        kx = M_PER_DEG * _cos(lat)
        for band in {math.floor(lat - self.dlat), math.floor(lat), math.floor(lat + self.dlat)}:
            _, ilat, ilon = self._key(lon, lat, band)
            for i in (ilat - 1, ilat, ilat + 1):
                for j in (ilon - 1, ilon, ilon + 1):
                    for plon, plat in self.cells.get((band, i, j), ()):
                        if math.hypot((plon - lon) * kx, (plat - lat) * M_PER_DEG) <= self.r:
                            return True
        return False


def _samples(coords, step_m):
    """Points along the run's line every step_m metres, its start and end included."""
    kx = M_PER_DEG * _cos(coords[0][1])
    out = [(coords[0][0], coords[0][1])]
    carry = 0.0  # distance walked since the last sample
    for (x0, y0, *_), (x1, y1, *_) in zip(coords, coords[1:]):
        seg = math.hypot((x1 - x0) * kx, (y1 - y0) * M_PER_DEG)
        d = step_m - carry
        while d <= seg and seg > 0:
            t = d / seg
            out.append((x0 + (x1 - x0) * t, y0 + (y1 - y0) * t))
            d += step_m
        carry = (carry + seg) % step_m if seg > 0 else carry
    out.append((coords[-1][0], coords[-1][1]))
    return out


def uncovered_runs(runs, points_csv: Path | None, cover: float = COVER, radius_m: float = COVER_RADIUS_M,
                   step_m: float = COVER_STEP_M) -> list:
    """The runs that measured descent points do not cover. A run is left out only when at least `cover`
    of its samples, taken every `step_m`, have a point of `points_csv` within `radius_m`: there the phone
    tracks are the measure, and an estimate beside them would only contradict them. Every other run is
    kept, even inside a resort with tracks. Without points every run is kept."""
    if points_csv is None:
        return list(runs)
    grid = _PointGrid(Path(points_csv), radius_m)
    if not grid:
        return list(runs)
    kept = []
    for r in runs:
        s = _samples(r["c"], step_m)
        if sum(grid.near(lon, lat) for lon, lat in s) < cover * len(s):
            kept.append(r)
    return kept


def _stream(url):
    return iter_features(urllib.request.urlopen(urllib.request.Request(url, headers=AGENT), timeout=120))


def build_europe(out_dir: Path, points_csv: Path | None = None, dem=None) -> dict[str, Path]:
    """Fetch, estimate and tile; returns {"europe": europe.pmtiles, "areas": areas.json}. Runs that the
    descent points in `points_csv` cover are left out; missing heights are filled from `dem`, if given."""
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    every_run = [k for k in map(keep_run, _stream(RUNS_URL)) if k]
    runs = uncovered_runs(every_run, points_csv)
    if not runs:
        raise RuntimeError("no European runs in OpenSkiData's file")
    filled, unplaced = fill_heights(runs, dem) if dem is not None else (0, sum(not has_heights(r) for r in runs))
    with_runs = {r["area"] for r in runs if r["area"] and has_heights(r)}
    areas = [a for a in map(area_entry, _stream(AREAS_URL)) if a and a["id"] in with_runs]
    areas.sort(key=lambda a: a["id"])
    try:  # the route files' input (optional): every run, also those the tracks cover, and the lifts
        lifts = [k for k in map(keep_lift, _stream(LIFTS_URL)) if k]
        n_runs, n_lifts = write_route_inputs(every_run, lifts, out_dir / "eu_route_runs.jsonl",
                                             out_dir / "eu_lifts.jsonl")
        print(f"europe routes: {n_runs} runs and {n_lifts} lifts for the area route files")
    except Exception as e:
        for name in ("eu_route_runs.jsonl", "eu_lifts.jsonl"):
            (out_dir / name).unlink(missing_ok=True)
        print(f"warning: europe route inputs not written: {type(e).__name__}: {e}", file=sys.stderr)
    (out_dir / "areas.json").write_text(json.dumps({"areas": areas}, ensure_ascii=False, separators=(",", ":")))
    n = write_layers(runs, out_dir / "eu_runs.geojsonl", out_dir / "eu_pieces.geojsonl")
    print(f"europe: {len(runs)} runs ({n} with heights, {filled} filled from the terrain model, "
          f"{unplaced} left out), {len(areas)} ski areas")
    pm = out_dir / "europe.pmtiles"
    subprocess.run(["tippecanoe", "-o", str(pm), "--force", "--read-parallel", "-q",
                    "-L", json.dumps({"file": str(out_dir / "eu_runs.geojsonl"), "layer": "eu_runs",
                                      "minzoom": 9, "maxzoom": 14}),
                    "-L", json.dumps({"file": str(out_dir / "eu_pieces.geojsonl"), "layer": "eu_pieces",
                                      "minzoom": 12, "maxzoom": 14}),
                    "--minimum-zoom=9", "--maximum-zoom=14", "--no-tile-size-limit", "--no-feature-limit",
                    "--attribution=OpenSkiData © OpenStreetMap contributors"], check=True)
    return {"europe": pm, "areas": out_dir / "areas.json"}


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("out_dir", type=Path)
    args = ap.parse_args(argv)
    for k, p in build_europe(args.out_dir).items():
        print(f"{k}: {p} {p.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    sys.exit(main())
