"""Every OpenSkiData downhill run in Europe, with a steepness estimate from the terrain model, as
europe.pmtiles: dashed wherever the phone tracks give no drawn segment. The tracks stay the measure
wherever they exist; this is the fallback, and the app marks it "≈".

    python -m tools.europe OUT_DIR [DRAWN_SEGMENTS]

With SKIMAP_OSM_DIR set, OpenSkiData's files are kept in that folder and downloaded only when they
changed (tools/osm_files.py).

DRAWN_SEGMENTS is build_surface's drawn_segments.geojsonl; without it every run is kept whole.

OpenSkiData's run coordinates carry heights taken from a terrain model (within about a metre of
Copernicus GLO-30 on a 38,000-point sample); where a run has none, the heights come from the terrain
model through the `dem` function build_europe is given (none without it). No tiles are fetched here
beyond what `dem` does. A run the terrain model cannot give heights for is left out (of the estimate;
it still gets its name). A run is cut into pieces of about PIECE_M metres; a piece's grade is its
height difference over its length.

The layers of europe.pmtiles (the offline plan and build speed S9 rely on this):

    layer       zooms     one feature is                              properties
    eu_runs     9 to 14   one untracked stretch of an official run    the whole run's id, name, diff,
                                                                      area, avg, max, len, drop
    eu_pieces   12 to 14  about 100 m of an untracked stretch         id, g
    eu_covered  12 to 14  about 100 m of a stretch a drawn segment    the whole run's properties, g,
                          covers; not drawn                           seg (the segment's id)
    names       runs 14,  a named run or lift, tracked or not;        kind (run or lift), name (name,
                lifts 13  touching pieces with the same kind, name,   else number; the first of
                to 14     difficulty and area are one line            several joined by , or ;),
                                                                      diff (runs), id (the first
                                                                      piece's)

What counts as covered is tools/clip_runs.py. An untracked stretch reaches 15 m into the segment it
meets; eu_covered keeps the exact stretch, to be drawn when its segment is hidden.

Also writes areas.json, the ski areas that have runs (name, centre, middle height, country), for
weather and sun anywhere, and eu_all_runs.geojsonl, every run whole, tracked or not, for the European
sun and terrain shading.
"""
import argparse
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
from tools import osm_files
from tools.clip_runs import Cover, line_between
from tools.europe_names import name_features
from tools.lift_runs import LiftPoints, links_back
from tools.tracked_areas import ungroomed

RUNS_URL = "https://tiles.openskimap.org/geojson/runs.geojson"
LIFTS_URL = "https://tiles.openskimap.org/geojson/lifts.geojson"
AREAS_URL = "https://tiles.openskimap.org/geojson/ski_areas.geojson"
AGENT = {"User-Agent": "skimap-fetch-runs/1.0"}
EUROPE = (-25.0, 34.0, 45.0, 72.0)  # west, south, east, north
PIECE_M = 100.0
PIECE_MINZOOM = 12  # eu_pieces and eu_covered
M_PER_DEG = 111_320.0


def in_europe(lon, lat) -> bool:
    w, s, e, n = EUROPE
    return w < lon < e and s < lat < n


def keep_run(f):
    """The run to keep (id, name, ref, difficulty, ski area, `wild` if ungroomed, coordinates with heights), or None."""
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
            "area": area, **({"wild": True} if ungroomed(p) else {}), "c": pts}


def lift_line(f):
    """A European operating lift line (id, name, ref, type, ski area ids, [lon, lat] coordinates), or None."""
    g = f.get("geometry") or {}
    p = f.get("properties") or {}
    if g.get("type") != "LineString" or p.get("status") not in (None, "operating"):
        return None
    c = g.get("coordinates") or []
    if len(c) < 2 or not in_europe(c[0][0], c[0][1]):
        return None
    areas = [a for a in ((s.get("properties") or {}).get("id") for s in p.get("skiAreas") or []) if a]
    return {"id": p.get("id"), "name": p.get("name"), "ref": p.get("ref"), "type": p.get("liftType"),
            "areas": areas, "c": [[round(x[0], 6), round(x[1], 6)] for x in c], **({"back": True} if links_back(f) else {})}


def length_3d(coords) -> float:
    """Metres along [lon, lat, height] points, the climb included, as LiftRadar measures a lift or a run."""
    total = 0.0
    for a, b in zip(coords, coords[1:]):
        flat = math.hypot((a[0] - b[0]) * math.cos(math.radians(a[1])), a[1] - b[1]) * 111_195
        total += math.hypot(flat, b[2] - a[2]) if len(a) > 2 and len(b) > 2 and None not in (a[2], b[2]) else flat
    return total


def lift_mark(f):
    """What tools/status_match.py finds a lift by: id, name, ref, ski area ids, length, lowest and highest point (m) and
    where it begins; None for one that lift_line leaves out or that has no heights."""
    line = lift_line(f)
    c = (f.get("geometry") or {}).get("coordinates") or []
    z = [p[2] for p in c if len(p) > 2 and p[2] is not None]
    if not line or not z:
        return None
    return {"id": line["id"], "name": line["name"], "ref": line["ref"], "areas": line["areas"], "len": round(length_3d(c), 1),
            "lo": min(z), "hi": max(z), "at": line["c"][0]}


def keep_lift(line):
    """The lift_line to route on (id, name, type, areas, coordinates), or None: it must belong to at
    least one ski area."""
    if not line or not line["areas"]:
        return None
    return {k: line[k] for k in ("id", "name", "type", "areas", "c", "back") if k in line}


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
    """avg and max grade (%), length and drop (m), the pieces as ([[lon, lat], ...], grade %) and `at`,
    where along the run each piece starts and the last one ends (m), from a run's coordinates with heights;
    None when it has no heights or no length."""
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
            "len": int(round(total)), "drop": int(round(float(a[:, 2].max() - a[:, 2].min()))),
            "pieces": pieces, "at": [float(v) for v in at]}


def _line(coords, props, minzoom: int | None = None) -> str:
    f = {"type": "Feature", "properties": props, "geometry": {"type": "LineString", "coordinates": coords}}
    if minzoom:  # tippecanoe ignores a layer's zooms given with -L, so they go on the features
        f["tippecanoe"] = {"minzoom": minzoom}
    return json.dumps(f, ensure_ascii=False) + "\n"


def write_layers(runs, out_dir: Path, cover: Cover | None = None) -> int:
    """GeoJSON lines for tippecanoe: eu_runs, eu_pieces and eu_covered clipped by `cover` (see the module
    docstring), and eu_all_runs with every run whole. The numbers and the grades always come from the
    whole run. Returns how many runs had heights (the rest are left out)."""
    out_dir = Path(out_dir)
    cover = cover or Cover([])
    n = 0
    files = {k: open(out_dir / f"{k}.geojsonl", "w", encoding="utf-8")
             for k in ("eu_runs", "eu_pieces", "eu_covered", "eu_all_runs")}
    try:
        for r in runs:
            e = estimate(r["c"])
            if e is None:
                continue
            n += 1
            props = {"id": r["id"], "name": r["name"] or r.get("ref"), "diff": r["diff"], "area": r["area"],
                     "avg": e["avg"], "max": e["max"], "len": e["len"], "drop": e["drop"]}
            line = [p[:2] for p in r["c"]]
            files["eu_all_runs"].write(_line(line, props))
            stretches = cover.split(r["c"])
            for st in stretches:
                if st.seg is None:
                    files["eu_runs"].write(_line(st.coords, props))
                for (piece, g), a, b in zip(e["pieces"], e["at"], e["at"][1:]):
                    lo, hi = max(a, st.start), min(b, st.end)
                    if len(stretches) > 1:  # an uncut run keeps its pieces exactly
                        if hi - lo < 0.5:
                            continue
                        piece = line_between(r["c"], lo, hi)
                    if st.seg is None:
                        files["eu_pieces"].write(_line(piece, {"id": r["id"], "g": g}, PIECE_MINZOOM))
                    else:
                        files["eu_covered"].write(_line(piece, {**props, "g": g, "seg": st.seg},
                                                        PIECE_MINZOOM))
    finally:
        for f in files.values():
            f.close()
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


def _stream(url):
    return iter_features(urllib.request.urlopen(urllib.request.Request(url, headers=AGENT), timeout=120))


def kept_etags(osm_dir: Path) -> list[str | None]:
    """The ETags of the copies of build_europe's three files in `osm_dir`."""
    return [osm_files.etag(url, osm_dir) for url in (RUNS_URL, AREAS_URL, LIFTS_URL)]


def input_etags(osm_dir: Path) -> list[str | None]:
    """Bring build_europe's three files in `osm_dir` up to date and give their ETags; None for one that
    has none or could not be fetched (build_europe then says what that costs)."""
    out = []
    for url in (RUNS_URL, AREAS_URL, LIFTS_URL):
        try:
            osm_files.fetch(url, osm_dir)
            out.append(osm_files.etag(url, osm_dir))
        except Exception as e:
            print(f"warning: {url} not fetched: {type(e).__name__}: {e}", file=sys.stderr)
            out.append(None)
    return out


def read_cover(segments: Path | None) -> Cover:
    """The drawn segments of a line-delimited GeoJSON file; no file, no cover."""
    if segments is None or not Path(segments).exists():
        return Cover([])
    with open(segments, encoding="utf-8") as f:
        return Cover([json.loads(line) for line in f if line.strip()])


def build_europe(out_dir: Path, segments: Path | None = None, dem=None,
                 osm_dir: Path | None = None) -> dict[str, Path]:
    """Fetch, estimate and tile; returns {"europe": europe.pmtiles, "areas": areas.json}. Stretches that
    the drawn segments in `segments` cover are not dashed; missing heights are filled from `dem`, if given.
    With `osm_dir` the files are read through that folder."""
    stream = _stream if osm_dir is None else lambda url: osm_files.open_features(osm_files.fetch(url, osm_dir))
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    lifts, marks, points, failed = [], [], LiftPoints(), None
    try:  # for the names, the route files (both optional) and to know a circuit's lifts from its slopes
        for f in stream(LIFTS_URL):
            points.add(f)
            if k := lift_line(f):
                lifts.append(k)
            if m := lift_mark(f):
                marks.append(m)
    except Exception as e:
        failed = e
    runs = [k for f in stream(RUNS_URL) if (k := keep_run(f)) and not points.ride(f)]
    if not runs:
        raise RuntimeError("no European runs in OpenSkiData's file")
    filled, unplaced = fill_heights(runs, dem) if dem is not None else (0, sum(not has_heights(r) for r in runs))
    with_runs = {r["area"] for r in runs if r["area"] and has_heights(r)}
    areas = [a for a in map(area_entry, stream(AREAS_URL)) if a and a["id"] in with_runs]
    areas.sort(key=lambda a: a["id"])
    try:
        if failed:
            raise failed
        with open(out_dir / "eu_lift_marks.jsonl", "w", encoding="utf-8") as fm:
            fm.writelines(json.dumps(m, ensure_ascii=False, separators=(",", ":")) + "\n" for m in marks)
        n_runs, n_lifts = write_route_inputs(runs, [k for k in map(keep_lift, lifts) if k],
                                             out_dir / "eu_route_runs.jsonl", out_dir / "eu_lifts.jsonl")
        print(f"europe routes: {n_runs} runs and {n_lifts} lifts for the area route files")
    except Exception as e:
        for name in ("eu_route_runs.jsonl", "eu_lifts.jsonl", "eu_lift_marks.jsonl"):
            (out_dir / name).unlink(missing_ok=True)
        missing = "" if lifts else ", and lift names are missing from the map"
        print(f"warning: europe route inputs not written{missing}: {type(e).__name__}: {e}", file=sys.stderr)
    (out_dir / "areas.json").write_text(json.dumps({"areas": areas}, ensure_ascii=False, separators=(",", ":")))
    start = time.monotonic()
    cover = read_cover(segments)
    n = write_layers(runs, out_dir, cover)
    print(f"europe: {len(runs)} runs ({n} with heights, {filled} filled from the terrain model, "
          f"{unplaced} left out), {len(areas)} ski areas, clipped against {len(cover.ids)} segments "
          f"in {time.monotonic() - start:.1f}s")
    names = name_features(runs, lifts)
    with open(out_dir / "names.geojsonl", "w", encoding="utf-8") as f:
        for ft in names:
            f.write(json.dumps(ft, ensure_ascii=False, separators=(",", ":")) + "\n")
    pm = out_dir / "europe.pmtiles"
    args = [a for layer in ("eu_runs", "eu_pieces", "eu_covered", "names")
            for a in ("-L", json.dumps({"file": f"{layer}.geojsonl", "layer": layer}))]
    # relative names: the command line goes into the archive, and the folder must not change its bytes
    subprocess.run(["tippecanoe", "-o", pm.name, "--force", "--read-parallel", "-q", *args,
                    "--minimum-zoom=9", "--maximum-zoom=14", "--no-tile-size-limit", "--no-feature-limit",
                    "--attribution=OpenSkiData © OpenStreetMap contributors, ODbL 1.0"], cwd=out_dir, check=True)
    return {"europe": pm, "areas": out_dir / "areas.json"}


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("out_dir", type=Path)
    ap.add_argument("segments", type=Path, nargs="?")
    args = ap.parse_args(argv)
    for k, p in build_europe(args.out_dir, segments=args.segments, osm_dir=osm_files.env_folder()).items():
        print(f"{k}: {p} {p.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    sys.exit(main())
