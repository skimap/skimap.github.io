# Skimap.github.io

This project processes ski track data (GPX) and renders them onto a map using a modern React frontend and a Rust-based tile renderer.

## Prerequisites

- **Python 3.x**
- **Node.js & npm**
- **Rust** (for the tile renderer)

## Getting Started

### 1. Setup

Install Python dependencies:

Windows:
```bash
pip install -r requirements.txt
```
Mac / Linux:
```bash
pip3 install -r requirements.txt
```

Install Frontend dependencies:
```bash
cd frontend
npm install
cd ..
```

Build the Rust Renderer:
```bash
cd ski_renderer
cargo build --release
cd ..
```

### 2. Generate Data & Tiles

Run the pipeline to process GPX files, generate tiles, and output the data for the frontend:

```bash
python3 merge.py                 # rebuild the renderer, render tiles, write map_data.json
python3 merge.py --local-tiles   # same, but the dev server shows your local tiles (preview before upload)
python3 merge.py --update-tiles  # render, then upload changed tiles to B2 (needs B2_* in .env)
python3 merge.py --pmtiles --update-tiles  # pack each layer into one tiles/<layer>.pmtiles and upload just those
```
*Note: Use `--html-only` to skip tile generation if you only updated the logic or data extraction.*

The renderer only re-renders tiles whose tracks changed (cache in `tiles/<layer>/.manifest`) and only rewrites files whose bytes changed, so after the first run, adding a track takes seconds and the B2 sync uploads only the affected tiles. Run `ski_renderer/target/release/ski_renderer --help` for its options (`--force` re-renders everything).

With `--pmtiles` the frontend reads tiles out of one archive per layer with HTTP range requests (B2 supports them, and `merge.py` exposes the needed headers in its CORS rule). That is one upload of about 240 MB instead of about 42,000 files; `tools/pack_pmtiles.py` does the packing on its own too.

On first run `merge.py` downloads the lifts near your ski areas from OpenSkiData into `json/lifts/lifts.geojson` (see `json/lifts/README.md`); refresh with `python3 tools/fetch_lifts.py`.

For vector tiles or analysis, `ski_renderer --layers none --export-geojson out.geojson` writes the classified pieces, the descents and per-descent stats with elevation profiles (about 1.5 s for the whole archive); `tippecanoe -o tracks.pmtiles -L pieces:out.geojson -L descents:out.geojson.descents.geojson` turns them into vector PMTiles.

**Before deploying a frontend that uses new tile layers, upload them first** (`python3 merge.py --update-tiles`): the deployed site reads its tiles from B2.

### Basemap keys

CARTO basemaps need a free API key ([carto.com/basemaps/apikey](https://carto.com/basemaps/apikey)). Put it in `frontend/.env.local` as `VITE_CARTO_API_KEY=...` for local development and in the GitHub repository secret `CARTO_API_KEY` for the Pages build. Without a key the map falls back to OpenStreetMap tiles.

Optionally, `VITE_MAPTILER_API_KEY` (secret `MAPTILER_API_KEY`) switches the steepness view to MapTiler's Winter basemap, which draws pistes, lifts and hillshading ([free key](https://cloud.maptiler.com/account/keys/)). The heat view keeps CARTO Dark Matter.

### 3. Run the Application

**Development (Hot Reloading):**
Start the Vite dev server:
```bash
cd frontend
npm run dev
```
Open `http://localhost:5173` (or whatever port you are presented).

**Production Build:**
Build the static site:
```bash
cd frontend
npm run build
```
The output will be in `frontend/dist`. You can serve this folder with any static file server.

## Architecture

- **Data Processing (`merge.py`):** 
    - Merges GPX files.
    - Identifies ski areas.
    - outputs `frontend/public/map_data.json`.
- **Tile Rendering (`ski_renderer/`):** 
    - Rust application that renders GPX tracks into 512 px palette PNG tiles, two layers:
        - `tiles/piste/` (zoom 6-18): steepness in European piste colours (blue up to 25%, red 25-40%, black above, each in lighter and darker shades), white casing, dashed grey lifts and climbs.
        - `tiles/heat/` (zoom 6-16): how many tracks pass along each line.
    - Steepness is measured over a 60 m window and colour runs under 40 m are merged, so GPS noise does not produce flickering colours.
    - Lifts are detected from `json/lifts/lifts.geojson` (fetched from OpenSkiData, not in git), otherwise from climbing sections. A lift ridden downhill is recognised when the track follows the cable closely at a steady speed.
    - Gradients steeper than 100% (45°) are treated as elevation glitches and do not paint black.
- **Frontend (`frontend/`):**
    - **Vite + React + TypeScript** application.
    - **Tailwind CSS** for styling.
    - **React Leaflet** for the map.
    - **React Select** for the searchable dropdown.
    - Hungarian and English UI (`src/i18n.tsx`), chosen from the browser language and switchable.
    - The view is kept in the address (`#zoom/lat/lon[/heat]`), so any view can be shared as a link.
    - Track layers can be `{z}/{x}/{y}.png` folders or `.pmtiles` archives (`src/components/TrackLayer.tsx`).

## Project Structure

- `frontend/`: React application source.
- `tiles/`: Generated map tiles (git-ignored; served from B2, or linked into `frontend/public/tiles/` with `--local-tiles`).
- `ski_renderer/`: Rust tile renderer source.
- `tools/`: `pack_pmtiles.py` (tile folder to PMTiles), `fetch_lifts.py` (lifts from OpenSkiData).
- `tracks/`: Raw GPX data.
- `json/`: Ski area and lift databases.
