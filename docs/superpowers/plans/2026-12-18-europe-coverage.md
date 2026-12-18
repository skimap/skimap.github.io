# Europe Coverage (map, weather, sun, hillshade) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show every European OpenSkiData run with its terrain-model estimate (≈), give every ski area weather and, filling in over several nights, sun, and add hillshade under them, all without tracks.

**Architecture:** The data stage exists: `tools/europe.py` gives `europe.pmtiles` and `areas.json`.
- Sun reuses the sun.bin format in a second file, `sun-eu.bin`. Its per-area blocks are cached in the bucket under a versioned key and computed against a time budget each build.
- Hillshade is a second raster-dem archive at zooms 8–10, kept under a content-hash key like the basemap.
- The app adds one vector source, one sheet and a fallback sun directory.

**Tech Stack:** Python 3.11 (numpy, rasterio), tippecanoe/pmtiles, boto3-style client (R2 or LocalClient); React 18 + TypeScript + MapLibre, vitest without jsdom (renderToStaticMarkup).

**Spec:** `docs/superpowers/specs/2026-12-18-europe-coverage-design.md`

## Global Constraints

- The estimate is always shown with "≈" and the line "Estimated from the terrain model. No tracks here yet." (HU: "Becslés a domborzatmodellből. Itt még nincs nyomvonal."). It is never presented as measured.
- Measured layers (surface, segments, descents) draw above the estimate layers.
- Estimate layers are visible in the piste layer only.
- Phones first (375–390 px). Every string in English and Hungarian.
- Optional stages never fail the build: on error, print `warning: <stage> stage failed, ...` and publish the rest.
- R2 keys stay in GitHub secrets. Tests use LocalClient or fakes, never R2.
- The sun cache key is `europe/sun/v1/<area id>.bin`. Bump `v1` whenever `encode_block` or `build_resort` output changes.
- Directory entries for areas without a block have `samples: 0, length: 0`, and the app shows weather for them.
- The app prefers the track resorts' `sun` file within 40 km, otherwise the nearest `suneu` area within 15 km.

## Review Focus

1. Two European areas with the same name: block cache keys in the app (`sunKey(url, name)`) would collide. Directory names must be unique (Task 1 test).
2. A cached block from an older format version: it must not be read. The versioned key prefix covers this (Task 1 test: a v0 object is ignored).
3. A build that runs out of sun budget mid-area: that area stays uncached, and the file still lists it with `length: 0` (Task 1 test).
4. Tapping where an estimated run and a measured segment overlap: the segment wins (Task 4 test, on the pick order).
5. An area entry with `length: 0` opened in Sun mode: status `nodata-sun` with the forecast still loading, not an error or a fetch of zero bytes (Task 5 test).

---

### Task 1: European sun file with a bucket cache

**Files:**
- Modify: `tools/sun_format.py` (add `write_sun_blocks`, make `write_sun` use it)
- Create: `tools/europe_sun.py`
- Modify: `tools/build_tiles.py` (stage after the europe stage, when client is not None)
- Modify: `tools/tiles_config.json` (`"eu_sun_minutes": 20`)
- Test: `tests/test_europe_sun.py`, `tests/test_build_tiles.py`

**Interfaces:**
- Consumes: `build_resort(name, point[lat, lon], edges, dem, canopy, tz, spacing_m=20)`, `SkiEdge(index, name, coords)`, `resort_timezone(lat, lon)`, `encode_block`, `_exists`, `client.get_object/put_object`.
- Produces:
  - `write_sun_blocks(path, entries: list[tuple[dict, bytes]]) -> Path`, where each dict carries the entry fields except offset and length.
  - `pack_cached(info: dict, block: bytes) -> bytes` and `unpack_cached(data: bytes) -> tuple[dict, bytes]`.
  - `unique_names(areas: list[dict]) -> dict[str, str]`, mapping area id to display name.
  - `edges_by_area(runs_geojsonl: Path) -> dict[str, list[SkiEdge]]`.
  - `build_eu_sun(areas, runs_geojsonl, out: Path, client, bucket, dem, canopy, budget_s: float, tz_of=resort_timezone, clock=time.monotonic) -> Path`.
  - Manifest key `suneu`.

- [ ] **Step 1: Write failing tests** in `tests/test_europe_sun.py`:
  - `test_write_sun_blocks_matches_write_sun`: same bytes for the same resorts.
  - `test_pack_roundtrip`.
  - `test_unique_names_appends_country_then_number`: `[{"id":"a","name":"Alm","country":"AT"},{"id":"b","name":"Alm","country":"AT"},{"id":"c","name":"Alm","country":"CH"},{"id":"d","name":None,"country":"IT"}]` gives `a:"Alm (AT)"`, `b:"Alm (AT) 2"`, `c:"Alm (CH)"`, `d:"Ski area (IT)"`.
  - `test_edges_by_area_groups_runs_in_file_order`.
  - `test_budget_zero_lists_every_area_with_no_samples`: the directory has every area, all `length == 0`, `elev` equal to the area's `elev` (or 0 if None), `tz` from tz_of.
  - `test_computed_block_is_cached_and_reused`: the second build calls the builder 0 times, through a fake `build_resort` that counts calls.
  - `test_old_version_object_is_ignored`: an object under `europe/sun/v0/` is not read.
  - `test_budget_stops_between_areas`: the clock passes the budget after the first area, so exactly 1 block is computed and the rest are listed empty.
- [ ] **Step 2: Run** `pytest -q tests/test_europe_sun.py`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement.**
  - pack layout: `struct "<I"` length, then the info JSON in UTF-8, then the gzip block.
  - Areas missing from the cache are computed in `areas.json` order, sorted by run count descending, so big areas come first.
  - Upload each block as soon as it is computed.
  - The point passed to `build_resort` is `[lat, lon]`.
  - Use `unique_names` for the directory names.
  - If `build_resort` returns None, cache an empty marker, so the area is not retried each night.
- [ ] **Step 4: Run** `pytest -q tests/test_europe_sun.py`. Expected: PASS.
- [ ] **Step 5: Add a build_tiles test.** `test_europe_sun_published`, with a fake `build_eu_sun`, checks that `m['suneu']` ends with `/sun-eu.bin`. Add the stage inside a try/except with the warning text `europe sun stage failed`. Run `pytest -q tests/test_build_tiles.py`. Expected: PASS.
- [ ] **Step 6: Commit.**

### Task 2: European hillshade under every area

**Files:**
- Modify: `tools/upload_r2.py` (`publish(..., extra_base: dict[str, tuple[str, Path | None]] | None = None)`)
- Create: `tools/europe_hillshade.py`
- Modify: `tools/build_tiles.py`
- Test: `tests/test_upload_r2.py`, `tests/test_europe_hillshade.py`, `tests/test_build_tiles.py`

**Interfaces:**
- Consumes: `build_hillshade(detail, cfg, out)` with `cfg['detail_zoom']` and `cfg['hillshade_zooms']`; `tilemath` lon/lat to tile helpers.
- Produces:
  - `eu_tiles(areas, zoom=10, pad=1) -> set[tuple[int, int]]`.
  - `eu_key(tiles) -> str`, returning `"eu-" + sha1(sorted tiles)[:12]`.
  - `build_eu_hillshade(areas, work, client, bucket, cfg) -> tuple[str, Path | None]`, returning `(key, None)` when the bucket already has `base/<key>/hillshade.pmtiles`.
  - `publish` writes `manifest[name] = f'base/{key}/hillshade.pmtiles'` for extra_base entries, uploading only when a path is given.
  - Manifest key `euhillshade`.

- [ ] **Step 1: Failing tests.**
  - `test_eu_tiles_pads_and_dedups`: two areas 1 km apart give 9 tiles at pad 1.
  - `test_eu_key_stable_and_order_free`.
  - `test_reuses_existing_archive`: LocalClient holds the key, so the builder is not called.
  - `test_publish_extra_base_reuse_and_upload` in `tests/test_upload_r2.py`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** `cfg` for `build_hillshade` is `{**cfg, 'detail_zoom': 10, 'hillshade_zooms': [8, 10]}`. In build_tiles, the stage is skipped with `--skip-basemap` or `--no-dem`, and on error prints `warning: europe hillshade stage failed`.
- [ ] **Step 4: Run** `pytest -q tests/test_upload_r2.py tests/test_europe_hillshade.py tests/test_build_tiles.py`. Expected: PASS.
- [ ] **Step 5: Commit.**

### Task 3: App: estimate layers and European hillshade in the style

**Files:**
- Modify: `frontend/src/map/manifest.ts` (`europe?`, `areas?`, `suneu?`, `euhillshade?`; add them to `PathKey`)
- Modify: `frontend/src/map/style.ts`
- Test: `frontend/src/map/style.test.ts`

**Interfaces:**
- Produces:
  - Style source `europe` (vector).
  - Layers:
    - `eu-runs`: line, source-layer `eu_runs`, maxzoom 12, colour by `avg`.
    - `eu-pieces`: line, source-layer `eu_pieces`, minzoom 12, colour by `g`.
    - `eu-runs-hit`: line, width 18, opacity 0, both zoom ranges.
  - Source `euhillshade` (raster-dem, terrarium) with layer `eu-hillshade`, drawn below `hillshade`.
  - `estimateColor(prop: 'avg' | 'g'): ExpressionSpecification`: the same stops as `pisteColor`.

- [ ] **Step 1: Failing tests.**
  - With `europe` in the manifest and layer `piste`, the three eu layers exist and are visible.
  - In `heat` and `sun` they have `visibility: none`.
  - `eu-pieces` has `line-dasharray`.
  - Each eu layer's index is lower than every one of `surface`, `segments-dim` and `descents-hit` that exists.
  - Without `europe`, there is no source and no layer.
  - `euhillshade` adds the source and its layer index is below `hillshade`'s.
- [ ] **Step 2: Run** `npx vitest run src/map/style.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Use the existing `visible(piste)` helper and `lineWidth()`. Opacity: 0.85 for runs, 0.9 for pieces. Pieces get dasharray `[2, 1]`.
- [ ] **Step 4: Run** the tests and `npx tsc --noEmit -p tsconfig.json`. Expected: PASS, clean.
- [ ] **Step 5: Commit.**

### Task 4: App: tap an estimated run, see the estimate sheet

**Files:**
- Create: `frontend/src/components/EstimateSheet.tsx` and `.test.tsx`
- Create: `frontend/src/map/estimate.ts` and `.test.ts`
- Modify: `frontend/src/components/MapView.tsx` (tap order), `SkiMap.tsx` (sheet id `estimate`), `frontend/src/components/sheets.ts` (add `estimate`), `i18n.tsx`

**Interfaces:**
- Produces:
  - `interface Estimate { id: string; name: string | null; diff: string | null; avg: number; max: number; len: number; drop: number }`.
  - `pickEstimate(features) -> Estimate | null`, which validates numbers.
  - `EstimateBody({e})`.
  - `MapView` prop `onEstimate(e: Estimate | null)`.
  - Sheet id `'estimate'`.

- [ ] **Step 1: Failing tests.**
  - `pickEstimate`: rejects missing or NaN numbers and accepts the eu_runs props.
  - `EstimateBody`:
    - shows `≈ 23%` and `≈ 41%`, `1.2 km` and `310 m`;
    - shows the official difficulty name (novice/easy, intermediate, advanced, expert/freeride/extreme map to the existing legend's names);
    - shows "Estimated from the terrain model. No tracks here yet."; an unnamed run is titled "Unnamed run";
    - has no Report button.
  - Source check: in MapView's click handler, `eu-runs-hit` is queried after `segments-hit` and `descents-hit`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement**, following the shape of SegmentSheet: `BottomSheet`, `StatTile` with `pisteColor` swatches, `useBackClose`. Hungarian strings: "Névtelen pálya", "≈ átlag", "≈ legmeredekebb".
- [ ] **Step 4: Run** `npx vitest run` and `tsc`. Expected: PASS.
- [ ] **Step 5: Commit.**

### Task 5: App: weather everywhere, sun where computed

**Files:**
- Modify: `frontend/src/components/useSun.ts`, `frontend/src/sun/format.ts`, `frontend/src/map/style.ts` (the sun layer also works with `suneu`), `SunPanel.tsx` / `SunSheet.tsx` (the status line), `i18n.tsx`

**Interfaces:**
- Produces:
  - `pickArea(main: SunDirectory | null, eu: SunDirectory | null, lat, lon) -> {dir: 'main' | 'eu'; info: SunResortInfo} | null`, applying 40 km for main and 15 km for eu.
  - `SunModel.status` gains `'nosun'`, meaning an area is known but has no block (weather only).
  - `available` is true when `manifest.sun || manifest.suneu`.

- [ ] **Step 1: Failing tests.**
  - `pickArea`: main within 40 km wins over a nearer eu area; eu only within 15 km; null otherwise.
  - An entry with `length: 0` gives `nosun`, and `loadSunBlock` is never called. Test this through the pure helper `blockWanted(info) => info.length > 0`.
  - The SunPanel text for `nosun` is "Sun data for this area is coming soon." (HU "A napadatok ehhez a területhez hamarosan érkeznek.").
  - The style shows the sun layer when only `suneu` exists.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Load both directories with `memoize`. The block key is `${url}#${info.name}` with the URL of the directory the area came from.
- [ ] **Step 4: Run** the full `npx vitest run`, `tsc` and `pytest -q`. Expected: all pass except the two known `Exec format error` tests.
- [ ] **Step 5: Commit**, then push.
