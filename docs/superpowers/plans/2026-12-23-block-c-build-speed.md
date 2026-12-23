# Build speed, round 2 (S2, S3, S5, S6, S7, S9, S10, S11) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A build computes, uploads and makes phones fetch only what changed; a slope hidden in the Studio is gone from the map in seconds.

**Architecture:** One folder cache (`tools/stage_cache.py`, kept between runs by GitHub's `actions/cache`) holds results under a fingerprint of everything they were made from. The surface uses it per area, the Europe, routes and Europe routes stages whole. `publish()` keeps the live URL of a file whose bytes did not change. The basemap is cut beside the other stages, and less often. The day server's public `/day/hidden` also names hidden segments, which the app takes off the drawn map.

**Tech Stack:** Python 3.11+, numpy, shapely, pmtiles, tippecanoe, GitHub Actions, boto3 (R2); React, TypeScript, MapLibre.

**Spec:** docs/superpowers/specs/2026-12-22-build-speed-round-2-design.md

## Global Constraints

- The outputs stay byte-identical with and without the cache; `segments.pmtiles` and `europe.pmtiles` are compared by their decoded tiles.
- The cache key must miss nothing: points, runs, lifts, decisions, resorts, settings, code, library versions, whether the terrain model is used.
- "S5 safety: the nightly run on Sundays ignores the cache and compares. A difference fails loudly."
- "S2: a later basemap swap edits the live build, it is not a new one."
- S9: "Only segment ids, never a track or a person. Cuts and trims still wait for the build."
- No cached file is a pickle. A broken or half-written cache entry is a miss, never an error.
- Nothing cached holds a track: only results that are published anyway, plus run_profiles.json (steepness along official runs).
- `day/` must not import `tools/`. No new dependencies. Never use R2 credentials or upload anything; test with `LocalClient`.
- Every user-facing string in hu and en in `frontend/src/i18n.tsx`.

## Decisions made here

1. **S12 is not built.** About 600 of 3116 areas are open and 130 to 250 are done per night: 3 to 5 nights, then the stage ends by itself.
2. **The cache lives in `actions/cache`**, not in the bucket: it needs no new cleanup in the bucket and no publishing.
3. **Whole code as key.** The code part of every fingerprint is the hash of all `tools/**/*.py`, `day/resorts.*`, the renderer's sources and the installed Python packages. A push that changes any of them recomputes everything once; Studio and nightly builds change none.
4. **The same arithmetic on every machine:** GitHub's runners differ in processor, and numpy picks its loops by processor. The build job sets `NPY_DISABLE_CPU_FEATURES` and `OPENBLAS_CORETYPE` so that they agree, and the key holds both.
5. **Tracks are not cached** (the renderer takes seconds).
6. **Basemap margin:** only squares near a newly missing one are widened, by 2 detail squares and 1 region square. Old squares stay as long as the basemap is re-cut for another reason than its age; at an age re-cut they are dropped.

## Review Focus

- Two builds with the same tracks but other descent numbers (a new track elsewhere shifts all ids): the cached area must be found and its result must carry today's descent ids.
- A cache entry cut off half way (a cancelled run): recomputed, not a crash.
- A terrain-model read that failed during a build: the result is not cached, or every later build repeats the hole.
- An undo right after a build that reused files of an older build: every file the restored manifest names is still there.
- Offline phones, or a day server that is down: the map draws as before, nothing is hidden or lost.

---

### Task 1: Folder cache and per-area surface cache (S5)

**Files:**
- Create: `tools/stage_cache.py`, `tests/test_stage_cache.py`
- Modify: `tools/build_surface.py`, `tools/build_tiles.py`
- Test: `tests/test_build_surface.py`

**Interfaces:**
- Produces, in `tools/stage_cache.py`:
  - `class StageCache(root: Path, compare: bool = False)` with
    `get(kind: str, key: str) -> Path | None` (a finished entry folder, marked used; always None with `compare`),
    `put(kind: str, key: str, fill: Callable[[Path], None]) -> Path` (fills a temp folder beside the target, writes `done` last, renames; replaces an entry already there),
    `check(kind, key, fresh: Path, label: str) -> None` (with `compare`: when an entry exists and any file differs, appends to `self.differences: list[str]` the text `f'{kind} {label}: {file names}'`),
    `sweep() -> int` (removes entries not used, put or checked by this object; returns how many).
  - `code_key() -> str`: decision 3, cached with `functools.lru_cache`; also holds the two environment variables of decision 4 and `sys.version_info[:2]`.
  - `digest(*parts) -> str`: sha256 hex over str, bytes, numpy arrays (dtype, shape, bytes) and JSON-able values (`sort_keys`), each part length-prefixed.
- `build_surface(..., cache: StageCache | None = None)`.
- `build_tiles` args: `--cache DIR` (no default: no cache) and `--compare-cache`. After publishing, `cache.sweep()`; with differences, `sys.exit('Cached results differ from fresh ones: ...')` after everything else is done, so the fresh map is live.

- [ ] **Step 1: Failing tests for `StageCache` and `digest`**

```python
def test_put_get_sweep(tmp_path):
    c = StageCache(tmp_path)
    assert c.get('surface', 'a') is None
    c.put('surface', 'a', lambda d: (d / 'x.json').write_text('1'))
    c.put('surface', 'b', lambda d: (d / 'x.json').write_text('2'))
    again = StageCache(tmp_path)
    assert (again.get('surface', 'a') / 'x.json').read_text() == '1'
    assert again.sweep() == 1 and StageCache(tmp_path).get('surface', 'b') is None

def test_half_written_entry_is_a_miss(tmp_path):      # folder without `done`
def test_put_that_raises_leaves_no_entry(tmp_path):
def test_compare_never_hits_and_names_what_differs(tmp_path):  # check() on equal files adds nothing, on other bytes adds 'surface Kaprun: x.json'
def test_digest_separates_its_parts():                # digest('ab', 'c') != digest('a', 'bc'); array dtype and shape count
```

- [ ] **Step 2: Implement `tools/stage_cache.py`**, run `python -m pytest -q tests/test_stage_cache.py`: PASS
- [ ] **Step 3: Make an area's work independent of what lies elsewhere.** In `build_surface.py`:
  - pass ids are renumbered 0..n-1 in order of `np.unique(a.pass_id)` before `_area_work`; whatever in the result carries a descent id (search for it: segment stats list `d`) is mapped back afterwards from the area's own list of ids.
  - decisions given to an area are those whose bounds touch the area's box grown by 200 m; the shared `status` starts as `{'seg': None, 'score': 0.0, 'status': 'lost'}` for every decision in order, then `merge_status`.
  - profiles: an area returns only the profiles with a number in them; the merged dict starts, when there is at least one area and runs are given, with an all-None list for every run in file order (as `run_profiles` would give).
  - Test: the outputs of the existing fixture build are the same as before this step (write the comparison against the old code path first by saving `segments.json`, `studio.json`, `run_profiles.json`, `surface.pmtiles` and the decoded tiles of `segments.pmtiles` from the commit before; a test in the repo compares jobs=1 and jobs=2 and with and without cache).
- [ ] **Step 4: The area key.** `area_key(a, ctx) -> str` = `digest` of: `code_key()`, the surface settings, whether a terrain model is used, the area's key, lon0, lat0, xy, z, t and renumbered pass ids, the official pieces whose box touches the area's box grown by 500 m (whole features, in order) and what `load_runs` returns for the area with group numbers replaced by their rank, the surface lifts touching the same box, the decisions of step 3, `load_resorts()`. Test one change of each of these at a time: the key changes; a new track far away, other descent numbers, a decision or a run 5 km away: the key stays.
- [ ] **Step 5: Use it.** An entry holds `result.json` (what `_area_work` returns, without the timings) and `wash/z/x/y.png`. The parent looks up every area before the pool starts and submits only the misses; results are still merged in area order; the wash tiles of a hit are copied, never moved out of the cache. A result computed while a terrain-model read failed is not put (find out how `dem_heights` and its callers report a failed read; if an error is swallowed, count it). With `compare`, everything is computed, checked against the entry and put again.

```python
def test_cached_build_is_byte_identical(tmp_path):    # build twice with a cache: second run computes 0 areas, all files equal the build without a cache
def test_only_the_changed_area_is_computed(tmp_path): # two far areas, one more track in one of them: 1 computed, equal to a fresh build
def test_descent_numbers_may_shift(tmp_path):         # same tracks, ids + 7: all hits, segments.json lists the new ids
def test_broken_entry_is_computed_again(tmp_path):    # result.json truncated
def test_failed_terrain_read_is_not_cached(tmp_path):
def test_sunday_compare_reports_a_difference(tmp_path): # change one number in an entry's result.json: differences == ['surface <resort or key>: result.json'] and the output is the fresh one
```

  Log line: `surface: 35 areas, 33 from the cache`.
- [ ] **Step 6: `--cache` and `--compare-cache` in `build_tiles`**, with a test that `--compare-cache` differences exit non-zero after `publish()` was called.
- [ ] **Step 7: Full `python -m pytest -q`; commit**

---

### Task 2: OpenSkiMap once per change (S7), and whole stages from the cache (S10)

**Files:**
- Create: `tools/osm_files.py`, `tests/test_osm_files.py`
- Modify: `tools/fetch_runs.py`, `tools/fetch_lifts.py`, `tools/europe.py`, `tools/build_tiles.py`
- Test: `tests/test_build_tiles.py`, `tests/test_europe.py`, `tests/test_fetch_runs.py`

**Interfaces:**
- Consumes: `StageCache`, `code_key`, `digest`.
- Produces: `osm_files.fetch(url: str, folder: Path, timeout=120) -> Path`: the file at `folder/<name>.gz` with `<name>.etag` beside it. Asks with `If-None-Match`; 304 keeps the copy; 200 streams into a temp file (gzip level 1), renamed only when the whole body came; no ETag header: download every time. A failed request raises even when an old copy is there (as today: a build without OpenSkiMap is stopped by the caller). `osm_files.open_features(path) -> iterator` over `iter_features`. Environment variable `SKIMAP_OSM_DIR` names the folder for the scripts (unset: they stream as today).

- [ ] **Step 1: Tests with a local http server** for 200, 304, a body cut off (old copy and etag untouched, raises), no ETag. Implement.
- [ ] **Step 2: Scripts and `europe.py` read through it.** `build_europe(..., osm_dir: Path | None = None)`. `file://` URLs keep working. Test: with a folder, runs and lifts are requested once for both `fetch_runs` and `build_europe` in one build.
- [ ] **Step 3: Stage fingerprints in `build_tiles`.** A helper `cached_stage(cache, kind, key, names, run) -> dict[str, Path]` copies the listed files of a hit into the work folder, else runs and puts. Used for:
  - `surface-pack` (key: `digest` of the ordered area keys, `exported` left out: `studio.json` is written fresh each time): `surface.pmtiles`, `segments.pmtiles`, so an unchanged surface keeps the same bytes although tippecanoe writes its command line into the file;
  - `europe` (code key, the three ETags, sha256 of `drawn_segments.geojsonl`, terrain model yes or no): all files of the folder that later stages or `files` use. Not used when any ETag is missing;
  - `routes` (code key, sha256 of points, descents, lifts, runs, run_profiles, the speed table): `routes.json`;
  - `eu routes` (code key, sha256 of `eu_route_runs.jsonl`, `eu_lifts.jsonl`, the speed table, the tracked areas): the index and the area files.
  A stage that warned about failed terrain reads is not put.
- [ ] **Step 4: Tests**: a second `--local` build with the same input takes every stage from the cache and publishes the same bytes; a new hide decision recomputes surface (one area) and europe, not routes; a changed ETag recomputes europe.
- [ ] **Step 5: Full pytest; commit**

---

### Task 3: An unchanged file keeps its address

**Files:**
- Modify: `tools/upload_r2.py`, `tools/build_tiles.py`
- Test: `tests/test_upload_r2.py`, `tests/test_undo_build.py`

**Interfaces:**
- Produces: `publish()` writes `v/<version>/hashes.json` = `{name: sha256}` for every file of `files`, and for a file whose hash equals that of the live build's `hashes.json` puts the live manifest's address into the new manifest instead of uploading (only when that object still exists). `Manifest` gets no new key.
- `prune()` keeps, besides what it keeps today, every object under `v/` named by a manifest it keeps (`{`-templates and non-paths left out), and deletes the rest of an old version's folder, its `manifest.json` included. `kept_manifests` and `undo_target` therefore no longer see such a version.

- [ ] **Step 1: Failing tests**

```python
def test_same_bytes_keep_the_live_address():      # manifest['routes'] == 'v/v1/routes.json', nothing uploaded under v/v2/ for it
def test_prune_keeps_an_old_file_still_named():   # 5 builds, routes.json only from v1: v/v1/routes.json stays, v/v1/heat.pmtiles and v/v1/manifest.json go
def test_undo_after_reuse_finds_every_file():
def test_a_reused_file_gone_from_the_bucket_is_uploaded_again():
```

- [ ] **Step 2: Implement; check `tools/check_tiles_live.py` and `frontend/` for code that builds a URL from `version` instead of reading the manifest** (none is expected; fix what is found).
- [ ] **Step 3: Full pytest; commit**

---

### Task 4: The basemap, cut less often and beside the rest (S3, S2)

**Files:**
- Modify: `tools/build_basemap.py`, `tools/build_tiles.py`, `tools/upload_r2.py`
- Test: `tests/test_basemap.py`, `tests/test_build_tiles.py`

**Interfaces:**
- Produces: `base/<key>/area.json` = `{"region": [[x, y], ...], "detail": [[x, y], ...], "zooms": [...]}` uploaded with a new basemap.
  `plan_base(region, detail, cfg, prev_key, prev_area: dict | None, today, probe=None) -> tuple[str, Tiles, Tiles, dict] | None`: None when the live basemap covers the wanted squares with the same zooms and is young enough; else the new key, region, detail and cfg to cut. Without `prev_area` (the live basemap is from before this) the old rule holds: the same `area_key` and young enough.
  `swap_base(client, bucket, version, key, base_files, offline: Path) -> bool` in `upload_r2.py`: uploads the base files and `v/<version>/offline-<key>.json`, then, only while `version` is live and not paused, rewrites `basemap`, `hillshade` and `offline` in that build's own manifest and in `latest.json`; `version` and `built` stay.

- [ ] **Step 1: Tests for `plan_base`**: covered and young: None; one missing detail square: the cut holds old and wanted squares and 2 more squares around the missing ones only; missing region square: 1 around it; other zooms or too old: exactly the wanted squares; a pinned date as today.
- [ ] **Step 2: Implement `plan_base`** in place of the key comparison in `main()`.
- [ ] **Step 3: Beside the rest.** Right after `tracks`, `main()` starts the cut in one thread (`ThreadPoolExecutor(1)`; the work is `pmtiles` processes and network reads, its prints prefixed `basemap:`). Before the publish stage: done, use it as today; still running, publish over the previous basemap, then wait and `swap_base`. With no previous basemap, wait first. `BasemapUnavailable` and the size limit behave as today; a failure after publishing is a warning, not a failed run. Cleaning the bucket happens after the swap.
- [ ] **Step 4: Tests with a fake `build_basemap` held by an event**: the manifest is live with the old basemap first, then with the new one and the same version; an undo in between: no swap, and the undone build's own manifest is untouched; the first basemap ever is waited for.
- [ ] **Step 5: Full pytest; commit**

---

### Task 5: Route stages side by side (S11) and the workflow (S5, S6, S7, S10)

**Files:**
- Modify: `tools/build_tiles.py`, `.github/workflows/tiles.yml`, `tools/build_gate.py`
- Test: `tests/test_build_tiles.py`, `tests/test_build_gate.py`

- [ ] **Step 1: `eu routes` runs in one worker process** (`ProcessPoolExecutor(1)`, spawn context) while `routes` and `sun` run in the main one; its warnings and failure handling stay as they are; the stage lines print their own times. Test: a failing worker still publishes without `routeseu`; the outputs equal those of the stages run in a row.
- [ ] **Step 2: Gate output `compare`**: `'true'` when the build is automatic and today is a Sunday in UTC. Test Saturday, Sunday, and a manual build on a Sunday (false).
- [ ] **Step 3: Workflow**
  - job `env`: `NPY_DISABLE_CPU_FEATURES: "AVX512F AVX512CD AVX512_SKX AVX512_CLX AVX512_CNL AVX512_ICL AVX512_SPR"` and `OPENBLAS_CORETYPE: Haswell` (check the names against the installed numpy: `numpy.show_config()` and an import without a warning);
  - `actions/cache/restore` before the OpenSkiData steps and `actions/cache/save` after the build (`if: always() && steps.gate.outputs.go == 'true'`, `continue-on-error: true`) of `build/cache` and `build/osm`, key `build-${{ github.run_id }}`, `restore-keys: build-`; `SKIMAP_OSM_DIR: build/osm`; `--cache build/cache`, and `--compare-cache` when the gate says so;
  - S6: a cache entry with key `tests-passed-${{ github.sha }}` holding one empty file, looked up with `lookup-only: true` before "Tests" and saved after them; "Tests" runs only without a hit, and always on Sundays' compare run.
- [ ] **Step 4: `python -c "import yaml; yaml.safe_load(open('.github/workflows/tiles.yml'))"`; full pytest; commit**

---

### Task 6: Studio changes show at once (S9)

**Files:**
- Modify: `day/server.py`, `day/decisions.py`, `docs/setup-day.md`, `frontend/src/day/client.ts`, `frontend/src/day/hidden.ts`, `frontend/src/map/style.ts`, `frontend/src/components/MapView.tsx`, `frontend/src/components/SkiMap.tsx`
- Test: `tests/test_day_server.py`, `tests/test_day_decisions.py`, `frontend/src/day/hidden.test.ts`, the style and map tests

**Interfaces:**
- `GET /day/hidden` answers `{"files": [...], "segments": {"<map version>": ["<segment id>", ...]}}`: active decisions with `hide`, a `seg` and a `version`, newest 5 versions, ids sorted.
- App: `useHiddenSet` also gives `segments: string[]`, those of `manifest.version`; an answer without `segments` (an older server) gives none. The Studio's own hide adds the id at once.

- [ ] **Step 1: Server tests** (shape, a withdrawn decision is gone, nothing about who decided, `Cache-Control: public, max-age=60`), implement.
- [ ] **Step 2: App tests**: a hidden id is filtered out of every layer of the `segments` and `arrows`/`breaks` sources, a tap finds nothing there, an open card of that id closes, and the stretch is drawn as official runs from the `eu_covered` layer (`['in', ['get', 'seg'], ['literal', ids]]`) in the look of `eu_runs`/`eu_pieces`; with no ids the filters are what they are today. The steepness wash is a picture and stays until the build: say so in the Studio's text if it promises otherwise.
- [ ] **Step 3: Implement**, updating filters live as `MapView` does for `hidden`.
- [ ] **Step 4: vitest, tsc, pytest; commit**

---

### Task 7: `vote_keep`, tried or removed (E8)

**Files:**
- Modify: `tools/surface/cuts.py`, `tools/surface/segments.py`, `experiments/segments/stability.py`, `docs/superpowers/specs/2026-12-22-junction-segments-design.md`; if removed also `tools/tiles_config.json` and the tests of the removed code

- [ ] **Step 1: Trial, not wired into the build:** `vote_cuts(..., kept: list[int] = ())`: a cut within one bin of a kept one needs `vote_keep` of the rounds instead of `vote_new`. In `stability.py`, a mode that cuts with all passes, then leaves one pass out and cuts again with the first cuts as `kept` (matched by position along the line). Compare with the greedy rule on Hochkar, Kreischberg and Kaprun: share of cases with steepness moved under 2 points, segments and median length.
- [ ] **Step 2: Decide by the spec's rule** (5 points better on stability, under 2 minutes of build): adopted, it is wired to the cached cuts of the area; not adopted, `best_cuts`, `vote`, `vote_cuts`, `pass_profiles` if unused, their settings and tests are deleted and the greedy rule stays byte-identical.
- [ ] **Step 3: Figures into the spec; full pytest; commit**
