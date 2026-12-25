#!/usr/bin/env python3
# -*- coding: utf-8 -*-

import os
import gpxpy
import json
import math
from collections import defaultdict
from tqdm import tqdm
import numpy as np
import time
import multiprocessing as mp
from concurrent.futures import ProcessPoolExecutor, as_completed
from functools import lru_cache
import numba
import argparse
import shapely.geometry as geom
from shapely.errors import GEOSException
from geopy.distance import distance as geo_distance
import subprocess
import sys
import shutil

# --- Load Environment Variables ---
try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass

try:
    import color as c
except ImportError:
    pass

# -----------------------------------------------------------------------------
# CONFIGURATION
# -----------------------------------------------------------------------------
MERGE_DIRECTORY = os.environ.get("SKIMAP_GPX_DIR", "tracks/raw/all")
OUTPUT_GEOJSON_DIR = "tracks_geojson"
TILES_OUTPUT_DIR = "tiles"
SKI_AREAS_FILE = "json/ski_areas/ski_areas.geojson"
LIFTS_FILE = "json/lifts/lifts_e.json"

EARTH_RADIUS = 6371000
DEG_TO_RAD = math.pi / 180.0

# -----------------------------------------------------------------------------
# HELPERS & PROCESSING
# -----------------------------------------------------------------------------

@lru_cache(maxsize=1)
def load_lift_data():
    try:
        with open(LIFTS_FILE) as f: return [(x[1], x[0]) for x in json.load(f)]
    except FileNotFoundError: return []

@lru_cache(maxsize=1)
def load_ski_areas_data():
    try:
        with open(SKI_AREAS_FILE, encoding="utf-8") as f: return json.load(f)
    except FileNotFoundError: return {"features": []}

lift_end_coordinate_tuples = load_lift_data()
ski_areas_data = load_ski_areas_data()

@numba.jit(nopython=True)
def haversine_distance_vectorized(lat1, lon1, lat2, lon2):
    dlat = (lat2 - lat1) * DEG_TO_RAD
    dlon = (lon2 - lon1) * DEG_TO_RAD
    a = np.sin(dlat / 2.0)**2 + np.cos(lat1 * DEG_TO_RAD) * np.cos(lat2 * DEG_TO_RAD) * np.sin(dlon / 2.0)**2
    c = 2.0 * np.arctan2(np.sqrt(a), np.sqrt(1.0 - a))
    return EARTH_RADIUS * c

def assign_ski_area(points, max_km=2):
    """The ski area the recording's middle lies in or near. An error here is a broken tool, not a track without
    a ski area, so it is not swallowed: process_gpx_file_optimized counts it."""
    if not points or not ski_areas_data.get("features"): return "Unknown"
    step = max(1, len(points) // 50)
    sample_points = points[::step]
    if len(sample_points) < 2: sample_points = [points[0], points[-1]]
    centroid = geom.LineString([(lon, lat) for lat, lon, _ in sample_points]).centroid
    for feature in ski_areas_data["features"]:
        props = feature.get("properties", {})
        if not props or not props.get("name"): continue
        try: geometry = geom.shape(feature["geometry"])
        except (KeyError, TypeError, ValueError, AttributeError, GEOSException): continue  # one bad outline
        if geometry.is_empty: continue
        if geometry.contains(centroid): return props.get("name")
        feature_center = geometry.centroid
        dist = geo_distance((centroid.y, centroid.x), (feature_center.y, feature_center.x)).km
        if dist < max_km: return props.get("name")
    return "Unknown"

def process_gpx_file_optimized(filename):
    """(points, 0, ski area, centre, failed)"""
    filepath = os.path.join(MERGE_DIRECTORY, filename)
    try:
        with open(filepath, 'r', encoding="utf-8") as f: gpx = gpxpy.parse(f)
        points = []
        for t in gpx.tracks:
            for s in t.segments:
                for p in s.points: points.append((p.latitude, p.longitude, p.elevation))
        if len(points) < 2: return ([], 0, "Unknown", None, False)
        area_name = assign_ski_area(points)
        avg_lat = sum(p[0] for p in points) / len(points)
        avg_lon = sum(p[1] for p in points) / len(points)
        return (points, 0, area_name, (avg_lat, avg_lon), False)
    except Exception as e:
        print(f"::warning::a track could not be read for the resort list ({type(e).__name__})")
        return ([], 0, "Unknown", None, True)

def deploy_frontend():
    print("\n--- Deploying Frontend ---")
    
    # 1. Build React App
    print("Building React App...")
    try:
        if os.name == "nt":
            subprocess.run("cd frontend && npm run build", shell=True, check=True)
        else:
            subprocess.run(["npm", "run", "build"], cwd="frontend", check=True)
    except subprocess.CalledProcessError:
        print("Error: Frontend build failed.")
        return

    # 2. Move Artifacts to Root
    print("Moving artifacts to root...")
    dist_dir = os.path.join("frontend", "dist")
    
    # Move index.html
    shutil.copy(os.path.join(dist_dir, "index.html"), "index.html")
    
    # Move assets folder (delete old one first)
    if os.path.exists("assets"):
        shutil.rmtree("assets")
    shutil.copytree(os.path.join(dist_dir, "assets"), "assets")
    
    # Move vite.svg if it exists
    if os.path.exists(os.path.join(dist_dir, "vite.svg")):
        shutil.copy(os.path.join(dist_dir, "vite.svg"), "vite.svg")
        
    print("✅ Deployment ready! The root directory now contains the built site.")

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--html-only', action='store_true', help="Skip tile generation")
    parser.add_argument('--deploy', action='store_true', help="Build frontend and move to root for GitHub Pages")
    args = parser.parse_args()

    # 2. GENERATE TILES (Run Rust Renderer)
    if not args.html_only:
        print("Step 1: Generating Tiles...")
        # Lifts let the renderer tell lift rides from skiing; fetch them once from OpenSkiData.
        if not os.path.exists(os.path.join("json", "lifts", "lifts.geojson")):
            print("No json/lifts/lifts.geojson: fetching lifts from OpenSkiData...")
            try:
                subprocess.run([sys.executable, os.path.join("tools", "fetch_lifts.py")], check=True)
            except Exception as e:
                print(f"Could not fetch lifts ({e}); lifts will be guessed from climbing only.")
        
        binary_name = "ski_renderer.exe" if os.name == "nt" else "ski_renderer"
        target_dir = os.environ.get("CARGO_TARGET_DIR", os.path.join("ski_renderer", "target"))
        # Rebuild first when cargo is available, so a stale binary never renders old-style tiles.
        if shutil.which("cargo"):
            print("Building renderer (cargo build --release)...")
            subprocess.run(["cargo", "build", "--release"], cwd="ski_renderer", check=True)
            possible_paths = [os.path.join(target_dir, "release", binary_name)]
        else:
            # Possible locations for a prebuilt binary
            possible_paths = [
                binary_name, # Current directory
                os.path.join("ski_renderer", binary_name), # Inside project folder
                os.path.join(target_dir, "release", binary_name), # Standard Cargo release path
            ]
        
        renderer_path = None
        for path in possible_paths:
            if os.path.isfile(path): # CRITICAL: check it's a file, not a directory
                renderer_path = path
                break
        
        if renderer_path:
            try: 
                if os.name != "nt":
                    subprocess.run(["chmod", "+x", renderer_path], check=False)
                subprocess.run([renderer_path, "--output", TILES_OUTPUT_DIR], check=True)
            except Exception as e: sys.exit(f"Error: Rust renderer failed: {e}")
        else: 
            print(f"Warning: Rust renderer binary ({binary_name}) missing.")
            print("Please build it first: cd ski_renderer && cargo build --release")

    # 4. GENERATE DATA FOR FRONTEND
    print("Step 2: Indexing Resorts...")
    with ProcessPoolExecutor(max_workers=mp.cpu_count()) as ex:
        files = [f for f in os.listdir(MERGE_DIRECTORY) if f.endswith('.gpx') and not f.startswith('day-')]  # visitors' days never name a resort
        resorts = defaultdict(list)
        failed = 0
        for fut in tqdm(as_completed([ex.submit(process_gpx_file_optimized, f) for f in files]), total=len(files)):
            _, _, name, center, bad = fut.result()
            failed += bad
            if name != "Unknown" and center: resorts[name].append(center)
    
    final_map = {k: [sum(x[0] for x in v)/len(v), sum(x[1] for x in v)/len(v)] for k, v in resorts.items()}
    print(f"Listed ski areas (named by the archive's recordings): {len(final_map)}.")
    
    # An empty or half list would take the resorts out of the search without anybody noticing.
    if files and (not final_map or failed > len(files) / 10):
        sys.exit(f"Error: no usable resort list ({len(final_map)} ski areas, {failed} of {len(files)} tracks failed).")

    # Tiles come from R2 (see tools/build_tiles.py); the frontend only needs the resort list.
    data_output = {"ski_areas": final_map}

    output_path = os.path.join("frontend", "public", "map_data.json")
    os.makedirs(os.path.dirname(output_path), exist_ok=True)
    
    with open(output_path, "w", encoding="utf-8") as f:
        json.dump(data_output, f, indent=2)
        
    print(f"Done! Data written to {output_path}")

    if args.deploy:
        deploy_frontend()

if __name__ == "__main__":
    mp.freeze_support()
    main()