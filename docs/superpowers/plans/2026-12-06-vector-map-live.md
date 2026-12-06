# Vector Map Live Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move siterkep.hu from Leaflet raster tiles to a MapLibre vector map, add a "you are here" dot and a descent bottom sheet, and use a self-hosted winter basemap. Tiles are built in GitHub Actions and served from Cloudflare R2.

**Architecture:**
- **Tile build.** A Python orchestrator (`tools/build_tiles.py`) runs the Rust renderer's GeoJSON export and heat layer, then:
  - tippecanoe for the descent vectors
  - `pmtiles extract` for the Protomaps basemap
  - a terrarium hillshade step from Copernicus GLO-30
- **Upload.** Everything goes to R2 under a versioned prefix, then `latest.json` is switched.
- **Frontend.** The React app reads `latest.json`, builds one MapLibre style and draws it with the pmtiles protocol.

**Tech Stack:**
- Frontend: MapLibre GL JS 5.24.1, pmtiles ^4.4.1, @protomaps/basemaps (pin the exact current 5.x at install), React 18, Vite 7, Tailwind, Vitest.
- Tile build: Python 3.11 with boto3, rasterio, numpy, pmtiles (Python), pytest; tippecanoe ≥2.x (felt) and the go-pmtiles CLI.
- CI: GitHub Actions on ubuntu-latest.

**Spec:** `docs/superpowers/specs/2026-12-06-vector-map-live-design.md`. Project 2's segment design is `docs/superpowers/specs/2026-12-06-segment-surfaces-design.md`. It is not built here, but don't block it.

## Global Constraints

- Works at 375 px wide; touch targets ≥ 44 px; text ≥ 13 px.
- Every user-facing string goes in `frontend/src/i18n.tsx` in both `hu` and `en`.
- Piste colours stay as in `frontend/src/legend.ts`:
  - limits 10/18/25/30/35/40/50%
  - colours `#74b9f0 #2f86e0 #0d4fb0 #ef6f6c #d7262b #8e0f14 #4b4b4b #000000`
  - lifts `#6b7280`
- Attribution on the map: © OpenStreetMap contributors (Protomaps basemap, ODbL), OpenSkiData (ODbL), Copernicus DEM GLO-30.
- R2 free tier: 10 GB storage and 10 M reads a month. Keep at most two track builds plus one basemap build in the bucket.
- Public tile base URL is `https://tiles.siterkep.hu`, overridable with `VITE_TILES_BASE`.
- R2 secrets: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`. No key is ever in the frontend bundle.
- Old share links `#zoom/lat/lon` and `#zoom/lat/lon/heat` keep working.
- No Carto or MapTiler code or secrets remain.

## Review Focus

1. **A malformed or old hash** (`#99/1/2`, `#13/47.2/12.7/piste`, an empty hash) must give the default view or the parsed view. It must never throw. Tests are in Task 6.
2. **Location denied, unavailable or timed out, or the iPhone compass permission refused.** The user should see a short translated message and the dot without the heading cone. Nothing should break. Tests are in Task 9.
3. **`latest.json` unreachable (R2 down, CORS, offline).** The app should show a translated "tiles unavailable" message with a retry button, not a blank page. Tests are in Task 7.
4. **Taps.**
   - A tap on overlapping descents opens the sheet for the topmost one.
   - A tap on empty map closes the sheet.
   - A tap while the stats file is still loading shows the sheet with a loading line, then fills it in.

   Tests are in Task 8.
5. **A failed or partial tiles build must never switch `latest.json`.** The manifest is written last and only after every file uploaded. Tests are in Task 4.

---

### Task 1: Python tile tooling base and test setup

**Files:**
- Create: `requirements-tiles.txt`, `tools/tiles_config.json`, `tools/tilemath.py`, `tests/test_tilemath.py`, `pytest.ini`
- Modify: `tools/pack_pmtiles.py` (import `tile_lon` and `tile_lat` from `tools.tilemath` and delete its copies)

**Interfaces:**
- Produces:
  - `tile_lon(x: int, z: int) -> float`
  - `tile_lat(y: int, z: int) -> float`
  - `tiles_for_bbox(bbox: tuple[float, float, float, float], z: int) -> Iterator[tuple[int, int]]`, where bbox is (min_lon, min_lat, max_lon, max_lat)
  - `resort_bboxes(ski_areas: dict[str, list[float]], pad_km: float) -> dict[str, tuple]`, where `ski_areas` maps name to `[lat, lon]` as in `map_data.json`
  - `load_config() -> dict`, reading `tools/tiles_config.json`

- [ ] **Step 1: Write the setup files.**
  - `requirements-tiles.txt`: `pmtiles`, `boto3`, `numpy`, `rasterio`, `gpxpy`, `pytest`.
  - `pytest.ini`: `testpaths = tests`.
  - `tools/tiles_config.json`:
    ```json
    {"protomaps_build": "20261201", "resort_pad_km": 12, "region_max_zoom": 10, "resort_max_zoom": 15, "hillshade_zooms": [8, 13], "keep_track_builds": 2}
    ```
- [ ] **Step 2: Write failing tests in `tests/test_tilemath.py`.**
  - `test_tile_corners`: `tile_lon(0,0) == -180`, `tile_lon(1,0) == 180`, and `abs(tile_lat(0,0) - 85.0511) < 1e-3`.
  - `test_tiles_for_bbox_kaprun`: bbox `(12.60, 47.15, 12.80, 47.28)` at z=10 yields exactly the tiles whose x is in 547–548 and y is in 360–361. Compute the expected values with the formula in the test.
  - `test_resort_bboxes_pad`: `{"Kaprun": [47.2, 12.7]}` with pad 12 km gives a bbox 24 km ± 0.5 km wide, measured in km at that latitude.
- [ ] **Step 3: Run the tests and see them fail.** Run `pytest tests/test_tilemath.py -v`. Expected: FAIL, ImportError.
- [ ] **Step 4: Implement `tools/tilemath.py`.** Use web-mercator math only, with no new dependency. Point `pack_pmtiles.py` at it.
- [ ] **Step 5: Run the tests and see them pass.** Run `pytest -v`. Expected: PASS.
- [ ] **Step 6: Commit.** Message: `tiles: shared tile math, config and pytest setup`.

### Task 2: Descent vectors, heat and stats

**Files:**
- Create: `tools/build_vectors.py`, `tests/test_build_vectors.py`

**Interfaces:**
- Consumes: the `ski_renderer --export-geojson F --layers heat` outputs `F`, `F.descents.geojson` and `F.descents.json`, plus `tiles/heat/` (see README).
- Produces:
  - `tippecanoe_cmd(pieces: Path, descents: Path, out: Path) -> list[str]`
  - `build_vectors(out_dir: Path, renderer: Path) -> dict[str, Path]` with keys `tracks`, `descents`, `heat`. These are `tracks.pmtiles`, `descents.json` and `heat.pmtiles`.

- [ ] **Step 1: Write failing tests.**
  - `test_tippecanoe_cmd`: the command contains `-Z6`, `-z15`, `-L` `pieces:<pieces>`, `-L` `descents:<descents>`, `--simplification=4`, `--no-tile-size-limit`, `-B` `6`, `-o` `<out>` and `--force`, in that order of flags. These are the demo's settings.
  - `test_build_vectors_smoke`: marked `skipif` unless `tippecanoe` and the renderer binary exist. It runs on 3 GPX files copied from `tracks/raw/all` into a temp dir. It asserts that the three outputs exist, that `descents.json` parses and has keys `id`, `len`, `drop`, `avg`, `max`, `date`, and that `tracks.pmtiles` has max zoom 15 (read it with `pmtiles.reader`).
- [ ] **Step 2: Run the tests and see them fail.** Run `pytest tests/test_build_vectors.py -v`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Run the renderer with `--input <dir> --output <tmp>/tiles --layers heat --export-geojson <tmp>/pieces.geojson`.
  - Pack `<tmp>/tiles/heat` with `tools.pack_pmtiles.pack`.
  - Run `tippecanoe_cmd`.
  - Copy `pieces.geojson.descents.json` to `descents.json`.
- [ ] **Step 4: Run the tests and see them pass.** Run `pytest tests/test_build_vectors.py -v`. Expected: PASS, with the smoke test passing locally once tippecanoe is installed.
- [ ] **Step 5: Commit.** Message: `tiles: descent vectors, heat archive and stats file`.

### Task 3: Basemap and hillshade extracts

**Files:**
- Create: `tools/build_basemap.py`, `tools/build_hillshade.py`, `tests/test_basemap.py`, `tests/test_hillshade.py`

**Interfaces:**
- Consumes: `tilemath.resort_bboxes`, `tilemath.tiles_for_bbox`, `load_config()`, and `frontend/public/map_data.json` (`ski_areas`).
- Produces:
  - `basemap_key(bboxes: dict, cfg: dict) -> str`: a 12-hex sha256 of the sorted bboxes rounded to 4 decimals, the Protomaps build, and the zooms.
  - `extract_cmds(bboxes, cfg, tmp: Path) -> list[list[str]]`: one region extract `pmtiles extract https://build.protomaps.com/<build>.pmtiles <tmp>/region.pmtiles --bbox=<union> --maxzoom=<region_max_zoom>`, plus one per resort with `--minzoom=<region_max_zoom+1> --maxzoom=<resort_max_zoom>`.
  - `merge_archives(parts: list[Path], out: Path) -> int`: returns the tile count. It writes one PMTiles file in MVT format with gzip compression, keeps the first copy of any tile id, and takes metadata from the region part.
  - `build_basemap(bboxes, cfg, out: Path) -> Path`
  - `terrarium_encode(elev: np.ndarray) -> np.ndarray`, returning uint8 RGB with `v = elev + 32768; R = v // 256; G = v % 256; B = (v - floor(v)) * 256`
  - `build_hillshade(bboxes, cfg, out: Path) -> Path`: 256 px terrarium PNG tiles over the configured zooms, sampled bilinearly from the Copernicus COGs `https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N{lat:02d}_00_E{lon:03d}_00_DEM/...tif` through rasterio. Packed with `pmtiles.writer` as tile type PNG.
  - `copy_fonts(out_dir: Path) -> Path`: downloads the Noto Sans glyph ranges and the v4 `light` sprite from the `protomaps/basemaps-assets` GitHub repo into `out_dir/assets/`, so the style never needs a third-party host.

- [ ] **Step 1: Write failing tests.**
  - `test_basemap_key_stable`: the same inputs give the same key, and changing `protomaps_build` changes it.
  - `test_extract_cmds`: there are N+1 commands for N resorts. The first has `--maxzoom=10`, the rest `--minzoom=11 --maxzoom=15`, and each bbox string has 6 decimals.
  - `test_merge_archives_dedup`: two tiny archives written in the test with overlapping tile id 5 merge to a count equal to the union, and id 5 holds the first archive's bytes.
  - `test_terrarium_roundtrip`: elevations `[-10.5, 0, 1234.25, 3798]` encode and decode back within 1/256 m.
- [ ] **Step 2: Run the tests and see them fail.** Run `pytest tests/test_basemap.py tests/test_hillshade.py -v`. Expected: FAIL.
- [ ] **Step 3: Implement both modules.** Shell out to the `pmtiles` CLI for extracts. Do the merging and hillshade writing in Python.
- [ ] **Step 4: Run the tests and see them pass.** Run `pytest -v`. Expected: PASS.
- [ ] **Step 5: Measure the extract size.** This answers the spec's open size question. It needs network access to build.protomaps.com, which the design session's cloud environment blocked, so either allow that host or run this step in the first `workflow_dispatch` run. Run `python -m tools.build_basemap --dry-run`, which runs `pmtiles extract --dry-run` per command and prints the total MB. Record the number in the commit message. If the total is over 3 GB, lower `resort_max_zoom` to 14 in the config and measure again.
- [ ] **Step 6: Commit.** Message: `tiles: self-hosted basemap and hillshade extracts (<size> MB)`.

### Task 4: R2 upload and manifest

**Files:**
- Create: `tools/upload_r2.py`, `tools/build_tiles.py`, `tests/test_upload_r2.py`

**Interfaces:**
- Consumes: the outputs of Tasks 2 and 3, and `basemap_key`.
- Produces:
  - `Manifest` TypedDict with `version`, `tracks`, `descents`, `heat`, `basemap`, `hillshade`, `glyphs`, `sprite` and `built`. Paths are relative to the tile base. `glyphs` is `assets/fonts/{fontstack}/{range}.pbf`, `sprite` is `assets/sprites/v4/light`, and `built` is an ISO UTC string.
  - `publish(client, bucket: str, version: str, files: dict[str, Path], base_key: str, base_files: dict[str, Path]) -> Manifest`
  - `prune(client, bucket: str, keep: int) -> list[str]`
  - `configure_cors(client, bucket: str) -> None`
  - `build_tiles.main(argv)` with `--skip-basemap` and `--dry-run`

- [ ] **Step 1: Write failing tests** with an in-memory fake client class that records `put_object`, `upload_file`, `head_object`, `list_objects_v2`, `delete_objects` and `put_bucket_cors`.
  - `test_publish_order`: every `v/<version>/…` upload happens before the single `latest.json` put. `latest.json` has `CacheControl='public, max-age=60'`. Versioned files have `public, max-age=31536000, immutable` and `ContentType` `application/vnd.pmtiles` for `.pmtiles` or `application/json` for `.json`.
  - `test_publish_failure_keeps_manifest`: if the fake raises on the 2nd upload, `publish` raises and `latest.json` is never put.
  - `test_basemap_reused`: if `head_object` finds `base/<key>/basemap.pmtiles`, no basemap upload happens and the manifest points to that key.
  - `test_prune_keeps_two`: with versions `v/a`, `v/b`, `v/c` (by `built`), it deletes only `v/a` and never touches `base/` or `assets/`.
  - `test_cors_rules`: allowed origins are exactly `https://siterkep.hu`, `https://www.siterkep.hu`, `http://localhost:5173`; methods `GET` and `HEAD`; allowed headers include `Range`; exposed headers are `ETag`, `Content-Length`, `Content-Range`.
- [ ] **Step 2: Run the tests and see them fail.** Run `pytest tests/test_upload_r2.py -v`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The boto3 client uses `endpoint_url=f"https://{R2_ACCOUNT_ID}.r2.cloudflarestorage.com"` and `region_name="auto"`.
  - The version is `YYYYMMDD-HHMM-<short git sha>`.
  - `build_tiles.main` runs `build_vectors`, then `build_basemap` and `build_hillshade` only when the `base/<key>/` objects are missing. It then runs `copy_fonts`, `publish`, `prune` and `configure_cors`.
- [ ] **Step 4: Run the tests and see them pass.** Run `pytest -v`. Expected: PASS.
- [ ] **Step 5: Commit.** Message: `tiles: versioned R2 publish with manifest switched last`.

### Task 5: Tiles workflow in GitHub Actions

**Files:**
- Create: `.github/workflows/tiles.yml`, `docs/setup-r2.md`
- Modify: `README.md` (the tiles section points to the workflow and `docs/setup-r2.md`; remove the B2 instructions)

**Interfaces:**
- Consumes: `python -m tools.build_tiles` and the four R2 secrets.

- [ ] **Step 1: Write the workflow.**
  - Triggers:
    - `push` to `main` with `paths: [tracks/**, ski_renderer/**, tools/**, json/map_data*.json, .github/workflows/tiles.yml]`
    - `workflow_dispatch`
  - `concurrency: tiles`, so a newer run waits instead of racing the manifest.
  - Steps:
    1. checkout
    2. `dtolnay/rust-toolchain@stable` and `Swatinem/rust-cache@v2` (workspace `ski_renderer`)
    3. setup-python 3.11 with the pip cache on `requirements-tiles.txt`
    4. `pip install -r requirements-tiles.txt -r requirements.txt`
    5. tippecanoe: build felt/tippecanoe at a pinned tag, cached by tag
    6. go-pmtiles: download a pinned release binary
    7. `pytest -q`
    8. `python merge.py --html-only` (writes `frontend/public/map_data.json` for the resort list)
    9. `python -m tools.build_tiles` with the secrets in its environment
- [ ] **Step 2: Lint the workflow.** Run `actionlint .github/workflows/tiles.yml`, installing actionlint if needed. Expected: no errors.
- [ ] **Step 3: Write `docs/setup-r2.md`.** It is the owner's click-path:
  1. R2 → Create bucket `siterkep-tiles`
  2. Settings → Custom domains → `tiles.siterkep.hu`
  3. Manage R2 API tokens → Object Read & Write on that bucket
  4. GitHub → Settings → Secrets → the four names
  5. Actions → tiles → Run workflow
  6. Cloudflare → Caching → Cache Rules → a rule for hostname `tiles.siterkep.hu` that is eligible for cache and respects the origin's Cache-Control. By default Cloudflare does not cache `.pmtiles` or `.json`.
  7. Open `https://tiles.siterkep.hu/latest.json` and expect JSON with a `version`

  Mention that Cloudflare may ask for a card.
- [ ] **Step 4: Commit.** Message: `ci: tiles workflow builds and publishes to R2`.

### Task 6: Frontend groundwork (MapLibre, tests, hash)

**Files:**
- Modify: `frontend/package.json`. Add `maplibre-gl@5.24.1`, `@protomaps/basemaps` (exact version) and dev `vitest`. Add the script `"test": "vitest run"`.
- Create: `frontend/src/map/hash.ts`, `frontend/src/map/hash.test.ts`

**Interfaces:**
- Produces:
  - `interface HashView { zoom: number; center: [number, number]; layer?: LayerId }` (center is `[lat, lon]`)
  - `parseHash(hash: string): HashView | null`
  - `hashFor(zoom: number, lat: number, lon: number, layer: LayerId): string`, using 5 decimals at zoom ≥ 12 and 3 below, with the zoom rounded to an integer.

- [ ] **Step 1: Write failing tests.**
  - `'#13/47.20500/12.69000/heat'` gives `{zoom: 13, center: [47.205, 12.69], layer: 'heat'}`.
  - `'#13/47.2/12.7'` gives layer `undefined`.
  - `'#99/1/2'`, `'#13/91/0'`, `''` and `'#abc'` give `null`.
  - `hashFor(13.6, 47.2049, 12.69, 'piste') === '#14/47.20490/12.69000'`.
  - `hashFor(8, 47.2, 12.7, 'heat') === '#8/47.200/12.700/heat'`.
- [ ] **Step 2: Run the tests and see them fail.** Run `cd frontend && npx vitest run src/map/hash.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Move the regex and rules from `SkiMap.tsx` into this file as pure functions.
- [ ] **Step 4: Run the tests and see them pass.** Expected: PASS.
- [ ] **Step 5: Commit.** Message: `frontend: maplibre deps, vitest, pure hash helpers`.

### Task 7: Manifest loading and the map style

**Files:**
- Create: `frontend/src/map/manifest.ts`, `frontend/src/map/style.ts`, `frontend/src/map/style.test.ts`, `frontend/src/map/manifest.test.ts`
- Modify: `frontend/src/i18n.tsx` (add `tiles.error`, `tiles.retry`)

**Interfaces:**
- Consumes: `Manifest` (Task 4), `PISTE_LEGEND` and `LIFT_COLOR` from `legend.ts`.
- Produces:
  - `TILES_BASE: string`, which is `import.meta.env.VITE_TILES_BASE ?? 'https://tiles.siterkep.hu'`
  - `loadManifest(fetchFn = fetch): Promise<Manifest>`, which rejects on a non-200 response or a missing key
  - `tileUrl(m: Manifest, key: keyof Manifest): string`, returning `pmtiles://${TILES_BASE}/${path}` for `.pmtiles` and a plain URL otherwise
  - `buildStyle(m: Manifest, layer: LayerId, lang: Lang): StyleSpecification`
  - Layer IDs that later tasks use: `descents-hit` (an invisible 14 px wide line used for taps), `pieces-casing`, `pieces-lifts`, `pieces-piste`, `descent-selected`, `heat`, `hillshade`, `ski-areas-clusters`, `ski-areas-points`, `ski-areas-count`

- [ ] **Step 1: Write failing tests.**
  - `loadManifest` with a fake fetch returning 500 rejects. With JSON missing `tracks` it rejects. With a full JSON it resolves.
  - `buildStyle(m, 'piste', 'hu')`:
    - sources `basemap`, `hillshade`, `tracks` and `heat` use `pmtiles://` URLs
    - `glyphs` and `sprite` point to `TILES_BASE`
    - the `pieces-piste` line colour is a `match` on `['get','c']` mapping 0–7 to the 8 legend colours
    - `pieces-lifts` filters `['==',['get','c'],8]` and `pieces-piste` filters `['<',['get','c'],8]`
    - `heat` visibility is `none`
  - `buildStyle(m, 'heat', 'en')` makes `heat` visible, hides the piste layers, and uses a dark basemap flavour.
  - The basemap labels use the language: `hu` → `name:hu`, falling back to `name`.
- [ ] **Step 2: Run the tests and see them fail.** Run `npx vitest run src/map`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Basemap layers come from `layers('basemap', namedFlavor(layer === 'heat' ? 'dark' : 'light'), {lang})` in `@protomaps/basemaps`.
  - Winter tweak: in the light flavour, set `earth` and `landcover` fills to `#f6f8fb` and draw `natural=glacier` and `landuse=winter_sports` slightly bluer (`#eef3f9`).
  - Add a `hillshade` layer from the `raster-dem` source (`encoding: 'terrarium'`), exaggeration 0.35, shadow `#8a96a8`.
  - Line widths use the demo's scale: zoom/width stops `[6,1.1],[10,1.8],[13,3],[16,7],[18,11]`; the casing is 1.6× that, in white at 0.92 opacity; lifts are dashed `[2,2]`.
- [ ] **Step 4: Run the tests and see them pass.** Expected: PASS.
- [ ] **Step 5: Commit.** Message: `frontend: tile manifest and maplibre style`.

### Task 8: Map view, carried-over controls, descent sheet

**Files:**
- Create: `frontend/src/components/MapView.tsx`, `frontend/src/components/BottomSheet.tsx`, `frontend/src/components/DescentSheet.tsx`, `frontend/src/map/descents.ts`, `frontend/src/map/descents.test.ts`
- Modify:
  - `frontend/src/components/SkiMap.tsx`: becomes a thin shell that holds the layer state, info modal, controls row and sheet, and renders `MapView`
  - `frontend/src/main.tsx`: register `maplibregl.addProtocol('pmtiles', new Protocol().tile)` and import `maplibre-gl/dist/maplibre-gl.css`; drop the Leaflet CSS
  - `frontend/src/App.tsx`: load the manifest next to `map_data.json` and show the error and retry state
  - `frontend/src/i18n.tsx`: add `sheet.date`, `sheet.length`, `sheet.drop`, `sheet.avg`, `sheet.max`, `sheet.loading`, `sheet.close`
- Delete: `frontend/src/components/TrackLayer.tsx`, `frontend/src/basemap.ts`. Remove `leaflet`, `react-leaflet`, `react-leaflet-cluster`, `leaflet.markercluster` and the `@types` packages for them from `package.json`.

**Interfaces:**
- Consumes: `buildStyle`, `tileUrl`, `parseHash`, `hashFor`, `SkiAreaSelector` (unchanged: `onSelect(coords: [lat, lon])`).
- Produces:
  - `MapView` props: `{manifest: Manifest; skiAreas: Record<string, [number, number]>; layer: LayerId; onMap: (m: maplibregl.Map) => void; onDescent: (id: number | null) => void; selected: number | null}`
  - `loadDescentStats(url: string): Promise<Map<number, DescentStats>>`, memoised, where `DescentStats = {id: number; date: string; len: number; drop: number; avg: number; max: number}`
  - `BottomSheet` props: `{open: boolean; onClose: () => void; children}`. It is reused by project 2's segment sheet and Task 9's legend.

- [ ] **Step 1: Write failing tests** in `descents.test.ts`. Given a fake fetch returning `[{"id":3,"date":"2019-04-06","len":1234.5,"drop":310.2,"avg":21.4,"max":38.9,...}]`:
  - `loadDescentStats` returns a Map with `get(3).max === 38.9`
  - a second call does not fetch again
  - a fetch failure rejects, and the next call retries
  - `pickDescent(features: {properties: {d: number}}[]): number | null` (also in `descents.ts`) returns the first feature's `d`, which is the topmost one MapLibre returns, and returns null for an empty list
- [ ] **Step 2: Run the test and see it fail.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - **Ski areas:** a clustered GeoJSON source (`cluster: true, clusterRadius: 50`) built from `skiAreas`, with lon and lat swapped from `[lat, lon]`. A cluster tap zooms in by `getClusterExpansionZoom`; a point tap flies to zoom 13.
  - **Hash:** `moveend` writes `hashFor`, and `hashchange` moves the map.
  - **Descent taps:** a tap queries `descents-hit` and selects the first feature's `d`; a tap with no feature calls `onDescent(null)`. `descent-selected` filters on `['==',['get','d'],selected]`.
  - **DescentSheet** shows date, length (`Ski.km` style: m or km), drop in m, and average and steepest in % with their legend swatches. It shows `sheet.loading` until the stats resolve.
  - **Controls row:** layout and buttons stay as today (`top-2 right-2 left-14 sm:left-auto`), with `ShareControl` using `hashFor(map.getZoom(), …)`.
  - **Attribution:** MapLibre's compact attribution control.
- [ ] **Step 4: Run all checks and see them pass.** Run `npx vitest run && npm run build`. Expected: all tests pass and tsc and the build succeed with no Leaflet imports left. Check with `grep -r "leaflet" src`: no matches.
- [ ] **Step 5: Commit.** Message: `frontend: maplibre map with clustered resorts and descent sheet`.

### Task 9: You-are-here dot with heading

**Files:**
- Create: `frontend/src/map/locate.ts`, `frontend/src/map/locate.test.ts`, `frontend/src/components/LocateControl.tsx`
- Modify: `frontend/src/i18n.tsx` (add `locate.denied`, `locate.unavailable`, `locate.timeout`, `locate.compass`)

**Interfaces:**
- Produces:
  - `headingFrom(e: {webkitCompassHeading?: number; alpha: number | null; absolute?: boolean}): number | null`, in degrees clockwise from north. It uses `webkitCompassHeading` when present, otherwise `360 - alpha` when `absolute`, otherwise null.
  - `geoErrorKey(code: number): StringKey`, mapping 1→`locate.denied`, 2→`locate.unavailable`, 3→`locate.timeout`.
  - `LocateControl` props: `{map: maplibregl.Map | null}`

- [ ] **Step 1: Write failing tests.**
  - `headingFrom({webkitCompassHeading: 90, alpha: 10})` is 90.
  - `headingFrom({alpha: 30, absolute: true})` is 330.
  - `headingFrom({alpha: 30, absolute: false})` is null.
  - `geoErrorKey` maps 1, 2 and 3 as above.
- [ ] **Step 2: Run the tests and see them fail.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Use MapLibre `GeolocateControl` with `{positionOptions: {enableHighAccuracy: true, timeout: 15000}, trackUserLocation: true, showUserHeading: false}`. Hide its own button and trigger it from our 44 px button.
  - On the first tap, call `DeviceOrientationEvent.requestPermission?.()`, which is the iOS requirement. Then listen to `deviceorientationabsolute`, falling back to `deviceorientation`.
  - Draw a heading cone as a `maplibregl.Marker` with `rotationAlignment: 'map'` at the geolocate position, rotated by `headingFrom`. Without a heading, show no cone.
  - On geolocate `error`, show the translated message for 4 s in the same toast style as `share.done`.
- [ ] **Step 4: Run the tests and see them pass.** Run `npx vitest run`. Expected: PASS.
- [ ] **Step 5: Commit.** Message: `frontend: you-are-here dot with compass heading`.

### Task 10: Legend sheet, cleanup and deploy config

**Files:**
- Modify:
  - `frontend/src/components/Legend.tsx`: rendered inside `BottomSheet` on screens under 640 px, and as the current floating panel at 640 px and up
  - `.github/workflows/deploy.yml`: remove `VITE_CARTO_API_KEY` and `VITE_MAPTILER_API_KEY`
  - `frontend/.env.example`: replace both keys with `VITE_TILES_BASE=`
  - `merge.py`: drop `layers` and `tile_url` from `map_data.json` and keep `ski_areas`; remove the B2 upload flags and functions
  - `frontend/src/components/InfoModal.tsx`: add the attribution sentence for Copernicus and Protomaps/OSM in hu and en
  - `README.md`
- Test: `frontend/src/map/style.test.ts` (extend)

- [ ] **Step 1: Write a failing test.** `buildStyle` includes attribution strings containing `OpenStreetMap`, `OpenSkiData` and `Copernicus` across its sources.
- [ ] **Step 2: Run it and see it fail.** Expected: FAIL.
- [ ] **Step 3: Implement the changes listed in Files.**
- [ ] **Step 4: Run all checks and see them pass.**
  - Run `npx vitest run && npm run build && cd .. && pytest -q && python merge.py --html-only`.
  - Expected: everything passes, and `frontend/public/map_data.json` has `ski_areas` only.
  - `grep -rn "CARTO\|MAPTILER\|cartocdn\|maptiler" frontend/src .github` finds nothing.
- [ ] **Step 5: Commit.** Message: `cleanup: drop Carto/MapTiler/B2, legend sheet on phones, attribution`.

### Task 11: End-to-end check on phone and desktop

**Files:**
- Create: `frontend/e2e/smoke.mjs` (a plain Playwright script, not a test runner)

- [ ] **Step 1: Write the script.**
  - It starts `vite preview` against a local tile base. `VITE_TILES_BASE=http://localhost:4174` is served by `npx serve` from a folder holding a `latest.json` built by `python -m tools.build_tiles --dry-run --local <dir>` on 3 GPX files.
  - It runs at viewports 375×812 and 1280×800, with geolocation granted at 47.205, 12.69 and `deviceScaleFactor: 1`.
  - It asserts:
    - The canvas renders, and no console errors appear.
    - Opening `#14/47.20500/12.69000` centres there, and `#14/47.20500/12.69000/heat` shows the heat layer.
    - A tap on a descent's screen point opens the sheet with numbers. To find the point, project a coordinate from `descents.json` with `map.project`.
    - The locate button shows `.maplibregl-user-location-dot`.
    - Search for "Kaprun" flies the map there.
    - With `latest.json` returning 500, the error and retry text is visible.
  - It saves screenshots to the scratchpad for the reviewer.
- [ ] **Step 2: Run it.** Run `node frontend/e2e/smoke.mjs`. Expected: `OK` printed for both viewports.
- [ ] **Step 3: Commit.** Message: `e2e: phone and desktop smoke for the vector map`.
