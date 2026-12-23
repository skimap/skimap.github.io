# Block C, step 10: offline for all of Europe, and a still speed model

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** every ski area on the map can be saved for offline use with its dashed slopes, sun data and routes, and an update downloads only what changed.

**Architecture:** the build publishes a small index of all areas (box, sizes, where the sun data is) instead of tile lists; the app works out the tiles of a box from each archive's own directory. Route files stop changing every night because the fitted speeds are kept until they really move.

**Tech Stack:** Python 3.11+ (numpy, pmtiles), React + TypeScript (MapLibre, pmtiles 3/4, IndexedDB, Cache API, workbox through vite-plugin-pwa).

**Spec:** `docs/superpowers/specs/2026-12-22-offline-europe-design.md`; S4 in `docs/superpowers/specs/2026-12-22-build-speed-round-2-design.md`.

## Global Constraints
- Phones first (375 px), laptop from 640 px. Touch targets at least 44 px.
- Every user-facing string in hu and en in `frontend/src/i18n.tsx`. Colours from tokens only. No new dependencies.
- `day/` never imports `tools/`. Never commit a GPX file. Never stage `ski_renderer/target`, `ski_renderer/Cargo.lock`, `frontend/tsconfig*.tsbuildinfo`, `json/`, `frontend/public/map_data.json`. Stage by explicit path.
- Existing saves keep working: a record saved under a resort's name (the 35 of `map_data.json`) keeps that key for ever.
- An optional stage or file that fails never stops the build or a save (the pattern in `tools/build_tiles.py` and `saveArea`).
- Tests are pure functions with injected dependencies (no DOM test environment). Test first, see it fail, then write the code.

## Review Focus
1. The live index is still format 1 (before the first build after the merge, and after "Back to the previous map"): the 35 resorts must still be saveable.
2. A save made before this change under the name "Kaprun - Kitzsteinhorn/Maiskogel": it is listed, updates in place, and deletes completely.
3. An area with no basemap, no sun and no tracks tiles (Scandinavia): the save finishes and says what is missing, no error.
4. A new build is published between the start of a save and its resume: no tile of the old build is left owned after it completes.
5. The phone is offline and the manifest in use is another build than the one a resort's sun was viewed with: the sun view still shows.

---

### Task 1: The speed model keeps still (S4)

**Files:**
- Modify: `tools/edge_grades.py`, `tools/routes.py` (`build_routes` takes `speed`), `tools/build_tiles.py`, `tools/upload_r2.py` (`Manifest` gets `speed: NotRequired[str]`)
- Test: `tests/test_edge_grades.py`, `tests/test_build_tiles.py`

**Interfaces:**
- Consumes: `speed_model(descents) -> Callable[[float | None], float]`.
- Produces: `SPEED_BINS = 40`; `speed_table(speed) -> dict` = `{"format": 1, "overall": float, "bins": [float] * 40}` (bin k is the speed at grade `k * 5 + 2.5`, all rounded to 3 decimals); `keep_still(new: dict, old: dict | None, tolerance=0.05) -> dict`; `table_speed(table) -> Callable[[float | None], float]` (None gives overall, above the last bin the last bin). Manifest key `speed` -> `v/<version>/speed.json`.

- [ ] **Step 1: failing tests** in `tests/test_edge_grades.py`:
  - `table_speed(speed_table(m))` gives the same as `m` rounded to 3 decimals for grades None, 0, 7, 23, 199, for a model from real-looking descents.
  - `keep_still(new, old)`: a bin (or overall) whose time (1 / speed) changes by 5 % or less keeps the old value, one that changes by more takes the new one, each bin by itself: old bins all 10.0, new bin 3 = 10.4, new bin 4 = 11.0 -> result bin 3 = 10.0, bin 4 = 11.0.
  - Drift adds up against the published value: 10.0 published, builds fit 10.3 (kept 10.0) then 10.6 (taken).
  - An old table that is None, of another format, with the wrong number of bins, or with a value that is not a positive finite number is ignored: the result is `new`.
- [ ] **Step 2: run, see them fail. Step 3: implement.**
- [ ] **Step 4: failing tests** in `tests/test_build_tiles.py`: a second `--local` build whose descents would move every speed by 2 % publishes byte-identical area route files (same hashes in `routes-eu.json`) and the same `speed.json` content; the manifest has `speed`; an unreadable published `speed.json` only warns.
- [ ] **Step 5: implement** in `build_tiles.main`: one model for both route stages, fitted once from `_read_descents` before the `routes` stage, stilled against the live manifest's `speed` file, written to `work/speed.json`, `files['speed']`. A failure to fit warns and leaves both stages with their own model (as today) and no `speed` file.
- [ ] **Step 6: run `python -m pytest -q tests/test_edge_grades.py tests/test_build_tiles.py tests/test_routes.py tests/test_europe_routes.py`, commit** (`Routes: the speed model keeps still until a time changes by over 5 %`).

### Task 2: The offline index lists every area

**Files:**
- Modify: `tools/offline_index.py`, `tools/build_tiles.py` (`offline_index`), `tools/upload_r2.py` (`LocalClient.list_objects_v2` returns `Size`), `tools/europe_sun.py` only if a helper must be shared
- Test: `tests/test_offline_index.py`, `tests/test_build_tiles.py`

**Interfaces:**
- Produces `offline.json`, format 2, compact JSON:
```
{"format": 2,
 "json": {"descents": n, "segstats": n, "routes": n, "routeseu": n, "areas": n},       bytes, only what exists
 "archives": ["basemap", "hillshade", "tracks", "heat", "surface", "segments", "europe"],
 "areas": [[id, name, was, lat, lon, west, south, east, north, sunFile, sunName, sunBytes, shadeBytes, [bytes per archive]], ...]}
```
  `name` null when the area has none; `was` the resort's name in `map_data.json` or null; `sunFile` 0 none, 1 `sun.bin`, 2 `sun-eu.bin`; `sunName` the entry's name in that file or null; coordinates rounded to 4 decimals (the box outwards); an archive that is not in this build has 0. Areas sorted by id.
- `ARCHIVES` gains `'europe'`; `JSON_FILES` gains `'routeseu'`, `'areas'`.

**Rules (decided):**
- **Areas** = every entry of `areas.json`, plus every one of the 35 resorts. A resort is the same area as an entry with the same name within 15 km, else the nearest entry within 2 km, else it is an entry of its own with `id` = its name. A merged entry shows the resort's name and point, keeps the OpenSkiMap id, and has `was`. Two resorts never take the same entry (the nearer one gets it, the other stays its own).
- **Box** = the boxes of the area's runs (`eu_all_runs.geojsonl`, property `area`) joined with the descents assigned to a resort as today (`_descent_boxes`, 15 km, the 35 only), padded `PAD_KM`, capped `CAP_KM` around the point; with neither, `EMPTY_BOX_KM` around the point.
- **Bytes per archive** = the sum of the stored tile lengths in the box over the archive's zooms (the basemap at zoom `REGION_MAX_ZOOM` and below: the box grown by `REGION_PAD_KM`), exactly as today, but with no tile lists in the file.
- **Shade bytes** = the sizes of the `europe/hillshade/v1/{z}/{x}/{y}.png` keys at zooms 8 to 10 in the box, from one listing of the prefix; 0 when this build has no `euhillshade` link.
- **Sun**: a resort with a block in `sun.bin` -> file 1; else the area's entry in `sun-eu.bin` (names from `tools.europe_sun.unique_names`) with a length over 0 -> file 2; else 0, null, 0. Bytes from `sun_area_bytes`.
- **Speed**: 3116 areas in under 60 s. Look tile lengths up with numpy (`searchsorted` over a directory's entries), reading each leaf directory at most once; no Python loop over tiles.
- Without `areas.json` or the runs file (the europe stage failed) the 35 resorts alone are listed.

- [ ] **Step 1: failing tests**: merging (same name 5 km away, other name 1 km away, other name 3 km away, two resorts near one entry); box from runs only, runs and descents, neither, and the cap; bytes for `europe` and for the basemap's low zooms against hand-counted tiles; leaf directories (an archive with over 20 000 tiles so the writer makes leaves) give the same lengths as `pmtiles.reader.Reader.get`; sun file 1, 2 and 0; shade bytes; a run with length 0 tiles is not counted twice; no `areas.json` lists the 35.
- [ ] **Step 2: see them fail. Step 3: implement**; the module docstring describes format 2; `main()` (the `python -m tools.offline_index SITE_DIR POINTS_CSV` form) works on a local site from its manifest, with an optional third argument for the runs file.
- [ ] **Step 4: `tests/test_build_tiles.py`** offline tests adapted to format 2, and one that a build with the fake europe stage lists its area with `europe` bytes.
- [ ] **Step 5: run both test files, commit** (`Offline index: every European ski area, sizes instead of tile lists`).

### Task 3: The app reads the index and works out the tiles

**Files:**
- Modify: `frontend/src/offline/extents.ts`, `frontend/src/offline/store.ts` (`ArchiveKey` gains `'europe'`)
- Create: `frontend/src/offline/tiles.ts`
- Test: `frontend/src/offline/extents.test.ts`, `frontend/src/offline/tiles.test.ts`

**Interfaces (produces):**
```ts
// extents.ts
export type JsonKey = 'descents' | 'segstats' | 'routes' | 'routeseu' | 'areas'
export interface OfflineArea {
    id: string; name: string | null; was: string | null
    point: [number, number]                       // [lat, lon]
    bbox: [number, number, number, number]        // west, south, east, north
    sun: {file: 'sun' | 'suneu'; name: string; bytes: number} | null
    shade: number
    bytes: Partial<Record<ArchiveKey, number>>
}
export interface OfflineIndex { json: Partial<Record<JsonKey, number>>; areas: OfflineArea[] }
export function parseOfflineIndex(json: unknown): OfflineIndex | null   // format 2 and format 1
export function areaBytes(area: OfflineArea, json: OfflineIndex['json']): number   // everything a new save downloads
export function areaForView(index: OfflineIndex, lat: number, lon: number): OfflineArea | null
export function areaOfRecord(index: OfflineIndex, recordName: string): OfflineArea | null   // by id, else by `was`
// tiles.ts
export interface TileRef { z: number; x: number; y: number; bytes: number }
export interface Directory { minZoom: number; maxZoom: number; length(z: number, x: number, y: number): Promise<number | null> }
export function boxTiles(bbox: OfflineArea['bbox'], z: number): Array<[number, number]>
export function regionBox(area: Pick<OfflineArea, 'point' | 'bbox'>): OfflineArea['bbox']
export async function areaTiles(dir: Directory, key: ArchiveKey, area: Pick<OfflineArea, 'point' | 'bbox'>): Promise<TileRef[]>
export function pmtilesDirectory(archive: PMTiles): Promise<Directory>
```
- A format 1 index becomes the same shape: `id` = `was` = `name` = the resort's name, `sun` = file `'sun'`, `bytes` from its archives' `bytes`; its tile lists are ignored.
- `boxTiles`, `regionBox` and the zoom rule must give the same tiles as `tools/offline_index.py` (`_tile_x`, `_tile_y`, `REGION_PAD_KM` 20, `REGION_MAX_ZOOM` 10, 111.195 km per degree).
- `pmtilesDirectory` uses only what pmtiles exports (`getHeader()`, `cache.getDirectory(...)`, `findTile`, `zxyToTileId`): no tile is downloaded to learn its length; leaf directories follow `leafDirectoryOffset`.
- Bad rows of an index (wrong types, not finite, west > east) are left out, not fatal.

- [ ] **Step 1: failing tests**, among them: a fixed list of tiles for the box `[12.62, 47.15, 12.76, 47.23]` at zooms 9 and 14 written by running the Python functions once and pasted into the test; a real small archive built in the test from bytes (or a committed fixture under 5 kB made with the Python writer, in `frontend/src/offline/testdata/`) with leaf directories; a hole in the archive gives no `TileRef`; `areaForView` with 3000 areas picks the box that holds the centre and among several the nearest point.
- [ ] **Step 2: see them fail. Step 3: implement.** `areas.ts` and `OfflineSheet.tsx` still have to compile and their tests pass: adapt their calls minimally (Task 4 rewrites them).
- [ ] **Step 4: `./node_modules/.bin/vitest run src/offline src/components/OfflineSheet.test.tsx` and tsc, commit** (`Offline: the app reads the index of all areas and lists a box's tiles itself`).

### Task 4: Save, update and delete any area

**Files:**
- Modify: `frontend/src/offline/areas.ts`, `frontend/src/offline/store.ts` (`AreaRecord`), `frontend/src/offline/runtime.ts`, `frontend/src/components/OfflineSheet.tsx`, `frontend/src/components/MoreSheet.tsx` if it reads record names, `frontend/src/i18n.tsx`, `frontend/vite.config.ts`, `frontend/src/sun/format.ts` only if needed
- Test: `frontend/src/offline/areas.test.ts`, `frontend/src/components/OfflineSheet.test.tsx`

**Interfaces:**
- Consumes Task 3.
- Produces: `saveArea(key: string, area: OfflineArea, index: OfflineIndex, m: Manifest, deps: SaveDeps, opts)`; `updateBytes(rec, area, m, json)`; `recordKey(area: OfflineArea, records: AreaRecord[]): string` (an existing record's name when one matches by id or `was`, else the id); `AreaRecord` gains `title?: string` (shown name), `sun?: boolean`, `shadeFiles?: string[]`; `SaveDeps` gains `areaTiles(url, key, area)` and `cacheOptional(urls): Promise<string[]>` (stores those that answer 200, returns them), and `cacheSun(file: 'sun' | 'suneu', name: string, m: Manifest)`.

**Rules (decided):**
- The archives saved are the seven of the index; the jobs come from `areaTiles`. A box without a tile in an archive is normal.
- Json kept with a save: descents, segstats, routes, routeseu and **areas** (search works offline). `pruneAssetCache` and `keepList` know `areas.json`, `sun-eu.bin?part=` and the terrain shading PNGs too; the service worker serves `areas.json` like the others.
- Sun: from `area.sun.file` under `area.sun.name`; a failure or no data leaves `sun: false` on the record. `updateBytes` counts the block when the sun file's URL changed or the record has none and the index now has one.
- Terrain shading PNGs (`manifest.euhillshade`, zooms 8 to 10 of the box) go into the asset cache; the service worker answers them from that cache first and never stores one while browsing. Their URLs do not change with a build, so an update skips those already stored.
- An update downloads only archives whose URL changed, the json when the version changed, the sun block when its file changed (as `updateBytes` says).
- Progress: `total` is the number of listed tiles; a save of an area with no tiles at all still completes.
- The sheet: title = `was` ?? `name` ?? the string `offline.unnamed`; saved rows show `title ?? name`. The index loads when the sheet first opens, not at the start of the app. Under the area's size, a line when `sun` is null: `offline.noSun` "Sun data is not ready for this area yet. It comes with a later update." / hu "Ehhez a területhez még nincs napadat. Egy későbbi frissítéssel érkezik." `offline.unnamed`: "Unnamed ski area" / "Névtelen síterep".
- Every use of a record's name as a React key, a confirm target or a store key stays the record key, never the title.

- [ ] **Step 1: failing tests**: the five Review Focus lines that concern saving (1 to 4), each as its own test; `europe` tiles are saved; the areas file and the shading are kept by the prune while an area needs them and dropped after its delete; an unfinished update still names its earlier files; two areas with the same name have two records; `alternativeUrls` finds `europe`.
- [ ] **Step 2: see them fail. Step 3: implement. Step 4: `vite build` succeeds and the built `sw.js` holds the shading route; full vitest and tsc; commit** (`Offline: every ski area can be saved, with dashed slopes, sun and shading`).

### Task 5: Sun without saving, and the age of the forecast

**Files:**
- Create: `frontend/src/sun/recent.ts`, `frontend/src/sun/recent.test.ts`
- Modify: `frontend/src/components/useSun.ts`, `frontend/src/sun/forecast.ts`, `frontend/src/components/SunPanel.tsx` (or wherever `sun.weather.age` is drawn), `frontend/src/i18n.tsx`, their tests

**Interfaces (produces):**
```ts
export const RECENT_MAX = 10
export const RECENT_CACHE = 'skimap-sun'
export interface RecentSun { info: SunResortInfo; at: number }
export async function keepRecent(info: SunResortInfo, block: Uint8Array, cache: CacheLike, now: number): Promise<void>  // newest first, over ten the oldest goes
export async function recentSuns(cache: CacheLike): Promise<RecentSun[]>
export async function recentBlock(info: SunResortInfo, cache: CacheLike): Promise<SunBlock | null>
```
- One cached response per resort: the block as the body, the info and the time in response headers (JSON, percent-encoded), under a URL of its own that no service worker route matches.
- `useSun`: after a block was shown from the network or a save, it is kept (never awaited by the drawing). When the directory or the block cannot be loaded, the kept resorts are searched by `pickResort` with the same distances (40 km for a track resort, 15 km for others; store which it was) before the view says "no data".
- A block kept from an older build is used only when nothing newer loads.
- `FORECAST_MAX_AGE_MS` = 3 days. The age is shown whenever the forecast on screen is over 1 hour old: hours up to 47, then days: `sun.weather.ageDays` "forecast from {n} days ago" / "előrejelzés {n} nappal ezelőttről". Past 3 days there is no forecast and the panel says so as today. An hour the old forecast does not reach shows no weather for that hour.

- [ ] **Step 1: failing tests** (cache as a Map-backed fake): eleven resorts keep ten; looking again moves one to the front; a broken entry is skipped; Review Focus 5; forecast at 5 h, 47 h, 49 h, 73 h.
- [ ] **Step 2: see them fail. Step 3: implement. Step 4: vitest, tsc, commit** (`Sun: the last ten resorts looked at stay on the phone, and an old forecast says its age`).

### Task 6: The smoke test saves an area nobody has tracked

**Files:**
- Modify: `frontend/e2e/smoke.mjs` (the `offline` scenario and the places that read `offline.json`)

- [ ] **Step 1:** adapt the scenario to format 2 and add, at 375x812: save an area with tracks and one without (the nearest area to Kaprun with `europe` bytes and no `tracks` bytes), go offline, reload, then check in both: a dashed slope is drawn, the sun view shows sun or says it has none, the search finds the area by name, and a route between two points on its runs is found. Skip a check, with a printed line, only when the site's manifest lacks the data.
- [ ] **Step 2:** run `node e2e/smoke.mjs --site <the controller's site> --only offline` and `--only sun`, then `rm -rf /tmp/skimap-e2e-*`. Commit (`Smoke: offline with an area without tracks`).
