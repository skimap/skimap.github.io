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

The recordings are on the day server, not in this public repository. Put your own GPX files into `build/gpx` (git-ignored), then process them, generate tiles, and output the data for the frontend:

```bash
python3 merge.py --html-only     # write frontend/public/map_data.json (the resort list)
python3 -m tools.build_tiles --local /tmp/site --skip-basemap   # build every tile archive into a folder
```

**Published tiles are built by GitHub Actions** (`.github/workflows/tiles.yml`) on every push to `main` that changes `ski_renderer/` or `tools/`, and on demand. It builds the renderer, fetches lifts, then runs `python -m tools.build_tiles`, which:

- exports the classified descents from `ski_renderer` and packs them into vector tiles with tippecanoe (`tracks.pmtiles`, about 6 MB), with per-descent stats in `descents.json`
- packs the heat layer into `heat.pmtiles` (about 25 MB)
- fits a steepness surface per area from the phone tracks and publishes the wash (`surface.pmtiles`), contours, segment shapes and breaks (`segments.pmtiles`) and per-segment numbers (`segments.json`); official run grades come from `tools/fetch_runs.py`
- cuts a winter basemap from the Protomaps daily OpenStreetMap build (a low-zoom region plus full detail around the tracks) and terrarium hillshade tiles from Copernicus GLO-30, only when they changed
- adds the huts, bars and toilets beside the slopes of Europe from `tools/huts.tsv.gz`, a list made about once a season (`tools/huts.py` says how)
- uploads everything to Cloudflare R2 under a new version and switches `latest.json` last

Hosting setup and what the bucket holds: [docs/setup-r2.md](docs/setup-r2.md). Settings such as zooms and the Protomaps build are in `tools/tiles_config.json`; `pytest` runs the tile tooling tests (`pip install -r requirements-tiles.txt`).

The renderer only re-renders tiles whose tracks changed (cache in `tiles/<layer>/.manifest`). Run `ski_renderer/target/release/ski_renderer --help` for its options.

On first run `merge.py` downloads the lifts near your ski areas from OpenSkiData into `json/lifts/lifts.geojson` (see `json/lifts/README.md`); refresh with `python3 tools/fetch_lifts.py`.

`ski_renderer --layers none --export-geojson out.geojson` writes the classified pieces, the descents and per-descent stats with elevation profiles (about 1.5 s for the whole archive).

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
    - **MapLibre GL JS** draws one vector style: a self-hosted Protomaps winter basemap with Copernicus hillshading, the descents in piste colours (tap one for its numbers) or the heat map, and a you-are-here dot with compass heading (`src/map/style.ts`, `src/components/MapView.tsx`).
    - **React Select** for the searchable dropdown.
    - Hungarian and English UI (`src/i18n.tsx`), English when the browser is set to English, Hungarian otherwise, and switchable.
    - The view is kept in the address (`#zoom/lat/lon[/heat]`), so any view can be shared as a link.
    - Tiles are read from `latest.json` on the tile host (`VITE_TILES_BASE`, default `https://tiles.siterkep.hu`) through the pmtiles protocol. `npm test` runs the unit tests.

## Add your day

Signed-in visitors can add their own GPS day to the map: the app cleans the file on the phone, previews the descents, and a small Python server (`day/`) on the VM keeps the whole route with its times and the cleaned parts. The nightly tile build downloads only the cleaned parts (`tools/fetch_day.py`). It is switched off while `VITE_DAY_URL` is empty. Setup: `docs/setup-day.md`.

## Project Structure

- `frontend/`: React application source.
- `tiles/`: Locally rendered raster tiles (git-ignored). Published tiles live on R2, see `docs/setup-r2.md`.
- `ski_renderer/`: Rust tile renderer source.
- `tools/`: the tile build. `build_tiles.py` runs its stages (`build_vectors`, `build_surface` with `surface/`, `europe*`, `routes`, `build_sun`, `build_basemap`, `build_hillshade`, `resorts`, `offline_index`); `fetch_lifts`, `fetch_runs` and `fetch_day` bring the data in; `publish_check`, `upload_r2` and `undo_build` publish and take back.
- `live/`: the server for groups of friends and the shared forecast. `day/`: the server for added ski days, sign-in and the studio. Both are plain Python on one VM.
- `docs/`: start at [docs/HANDOFF.md](docs/HANDOFF.md); running the servers is in [docs/operations.md](docs/operations.md).
- `json/`: Ski area and lift databases.

## Licences

The code: [LICENSE](LICENSE). The data, which has other owners: [DATA-LICENSE.md](DATA-LICENSE.md).
