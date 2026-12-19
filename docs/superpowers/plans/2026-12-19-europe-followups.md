# Europe Follow-ups Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every European ski area is searchable and every European run has a steepness estimate; the owner can order which areas get sun and terrain shading first, and sees their status; a failed sun block is retried weekly; a segment card's track rows can highlight that track's descents on the map.

**Architecture:** Python build: `build_europe` fills missing run heights from the terrain model (`dem_heights`); `build_eu_sun` and `build_eu_hillshade` take a `priority` list (area ids, read from `build/priority.json`, which `tools/fetch_day.py` writes from the day server's export) and report per-area progress into a small `europe-status.json` that the build publishes (manifest key `eustatus`, no new secrets). Day server stores the ordered list (owner endpoints, table `priority`) and adds it to the export. App: the search loads `areas.json` lazily; Account's owner section gets a "Get these first" list reading the status file; segment track rows get a Show toggle that feeds a `highlight` id list into the existing `descent-selected` layer.

**Tech Stack:** Python 3 (pytest, numpy, sqlite), React + TypeScript (vitest, react-select, MapLibre), existing tools only.

**Spec:** `docs/superpowers/specs/2026-12-19-europe-followups-design.md`

## Global Constraints

- Phones first (375–390 px); every user-visible string in English and Hungarian (`frontend/src/i18n.tsx`; `i18n.test.ts` fails on unused keys and placeholder mismatches; `countKey` exists for plurals).
- No new dependencies.
- Pinch zooms only the map (no touch-action changes).
- Never use R2 credentials or upload anything outside the workflow.
- No new secrets: the priority list travels in the existing day export (read with `DAY_EXPORT_TOKEN`).
- `--no-dem` and `--dry-run` keep working (no height filling without the terrain model).
- Python tests: `python -m pytest -q`. Two known failures with "Exec format error" (`tests/test_build_surface.py::test_build_surface_on_real_tracks`, `tests/test_build_vectors.py::test_build_vectors_smoke`) are pre-existing and not to be fixed.
- Front-end checks: `cd frontend && ./node_modules/.bin/vitest run` and `./node_modules/.bin/tsc --noEmit -p tsconfig.json`; delete `frontend/tsconfig*.tsbuildinfo` after.
- Commits stage explicit paths only (never `git add -A`/`.`) and end with the two trailer lines:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01KeF8sb4qbdJBdhaePyNKmQ
  ```
- The search list loads only when the search opens; typed results are filtered on input and capped (no thousands of DOM rows).
- Budgets stay as they are (`eu_sun_minutes`, `eu_hillshade_minutes`); priority only changes order. Worldwide coverage is out of scope (`EUROPE` unchanged).

## Review Focus

1. A run whose heights the terrain model cannot give (sea NaN, missing tile, `dem` raising, `--no-dem`) is left out and counted; it never fails the Europe stage, and its ski area does not appear in `areas.json` if no run of it has an estimate. (Task 1)
2. A build failure for one area's sun block (None result or exception) must not stop other areas, and must not be retried before 7 days nor kept forever; an old undated empty marker is retried. (Task 2)
3. Priority list with unknown ids, duplicates, junk types, more than 100 entries, or an empty list; a missing, empty or corrupt `build/priority.json` (export skipped, `--dry-run`) behaves exactly like today. (Tasks 3, 4)
4. Search: accent/case-insensitive typing ("zoldmezo"), two areas with the same name in different countries, `areas.json` fetch failing or offline (track resorts still work, no error shown), empty input does not render thousands of rows. (Task 5)
5. Show toggle: a track with no descents in tile data, tapping another row switches the highlight, opening another segment or closing the card clears it, rows still render without `onShow` (existing callers), and Report still works while a track is highlighted. (Task 7)

---

## File Structure

- `tools/europe.py` — add `fill_heights`, `has_heights`; `build_europe(..., dem=None)`.
- `tools/europe_sun.py` — dated empty markers, retry, `priority`, `progress`.
- `tools/europe_hillshade.py` — `eu_tiles_by_area`, `priority`, `progress`.
- `tools/europe_rollout.py` (new) — `load_priority`, `prioritised`, `write_status`.
- `tools/build_tiles.py` — wiring (dem, priority, progress, `eustatus`).
- `tools/fetch_day.py` — writes `build/priority.json` from the export.
- `tools/upload_r2.py` — `Manifest` gains `eustatus`.
- `day/store.py`, `day/server.py` — priority table, endpoints, export key.
- `frontend/src/map/euAreas.ts` (new), `frontend/src/map/euStatus.ts` (new) — loaders/pure helpers.
- `frontend/src/components/SkiAreaSelector.tsx` — all-area search.
- `frontend/src/components/PriorityList.tsx` (new) — owner "Get these first".
- `frontend/src/day/client.ts`, `frontend/src/components/AccountSheet.tsx`, `SkiMap.tsx`, `MapView.tsx`, `SegmentSheet.tsx`, `frontend/src/map/style.ts`, `frontend/src/map/manifest.ts`, `frontend/src/day/reportState.ts`, `frontend/src/i18n.tsx`.

---

### Task 1: Heights filled from the terrain model

**Files:**
- Modify: `tools/europe.py` (docstring lines 7-9 are now untrue: fix), `tools/build_tiles.py` (the `build_europe(...)` call)
- Test: `tests/test_europe.py`, `tests/test_build_tiles.py` (the fake `build_europe` at ~line 75 and the wrapper at ~line 485 must accept `dem=None`)

**Interfaces:**
- Consumes: `tools.build_hillshade.dem_heights(lon: ndarray, lat: ndarray) -> ndarray` (NaN where unknown); the run dicts from `keep_run` (`r["c"]` is a list of `[lon, lat]` or `[lon, lat, z]`).
- Produces: `has_heights(run: dict) -> bool` (every point has a 3rd value); `fill_heights(runs: list[dict], dem) -> tuple[int, int]` returning `(filled, unplaced)`, mutating `r["c"]` in place; `build_europe(out_dir, tracks=frozenset(), zoom=12, dem=None)`.

- [ ] **Step 1: Write the failing tests** in `tests/test_europe.py` with a fake `dem = lambda lon, lat: 1000 + lat * 10` (arrays in, array out):
  - `test_fill_heights_fills_only_missing_points`: a run `[[11,47],[11,46.99,1500.0],[11,46.98]]` becomes all-3-valued, the middle height stays `1500.0`, `fill_heights` returns `(1, 0)`, `estimate(run["c"])` is not None.
  - `test_fill_heights_leaves_unplaceable_runs`: dem returns NaN for one run → its `c` is unchanged, returns `(0, 1)`, other run filled; `has_heights` False for it.
  - `test_fill_heights_survives_a_failing_or_missing_dem`: `dem` raising `RuntimeError` → `(0, n_missing)` and no exception; `dem=None` → same, and complete runs are never counted.
  - `test_fill_heights_asks_the_dem_once`: a counting fake is called exactly once for several runs, and never when every run has heights.
  - `test_build_europe_lists_only_areas_with_estimable_runs` (monkeypatch `europe._stream` to yield feature dicts by URL, and `europe.subprocess.run` to a no-op): two areas, one whose only run has no heights and `dem=None`; `areas.json` lists only the other; with a `dem` that fills it, both are listed; the printed line contains the filled count.
- [ ] **Step 2: Run** `python -m pytest -q tests/test_europe.py` — Expected: FAIL (`fill_heights` not defined).
- [ ] **Step 3: Implement** in `tools/europe.py`: `has_heights`, `fill_heights` (collect every point lacking a height across runs into two arrays, call `dem` once inside try/except printing a warning to stderr, write back finite values only; a run is "unplaced" if it still lacks heights afterwards), and in `build_europe` call it right after `outside_tracks` when `dem` is given; compute `with_runs` from runs where `has_heights(r)`; log `europe: {n} runs ({with} with heights, {filled} filled from the terrain model, {unplaced} left out), {a} ski areas`. Update the module docstring (heights come from OpenSkiData where present, else the terrain model; still no tile fetch beyond `dem`).
- [ ] **Step 4: Wire the build.** In `tools/build_tiles.py` pass `dem=None if args.no_dem else dem_heights` to `build_europe`. In `tests/test_build_tiles.py` extend the fakes to take `dem=None` and add `test_europe_gets_the_dem_unless_no_dem` (asserts `dem_heights` is passed normally and `None` with `--no-dem`; look at how existing tests invoke `build_tiles.main` with `--no-dem`).
- [ ] **Step 5: Run** `python -m pytest -q tests/test_europe.py tests/test_build_tiles.py` — Expected: PASS.
- [ ] **Step 6: Commit**
  ```bash
  git add tools/europe.py tools/build_tiles.py tests/test_europe.py tests/test_build_tiles.py
  git commit -m "feat: fill missing European run heights from the terrain model"   # plus the two trailers
  ```

---

### Task 2: Dated retry for failed sun blocks

**Files:**
- Modify: `tools/europe_sun.py` (module docstring, `build_eu_sun`)
- Test: `tests/test_europe_sun.py` (existing `test_no_block_is_cached_as_empty_marker` must still pass)

**Interfaces:**
- Consumes: `pack_cached(info, block)`, `unpack_cached(data)`.
- Produces: `RETRY_DAYS = 7`; `failed_on(info: dict) -> date | None` (parses `info["failed"]` as `YYYY-MM-DD`, None when absent or malformed); `build_eu_sun(..., clock=time.monotonic, today: date | None = None)` where `today` defaults to the UTC date. Empty marker format: `pack_cached({"failed": "YYYY-MM-DD"}, b"")`. `CACHE_PREFIX` stays `europe/sun/v1/`.

- [ ] **Step 1: Write the failing tests** (reuse `_setup`, `_fake_builder`, `tz`; pass `today=date(2026, 12, 19)`):
  - `test_failed_block_is_marked_with_its_date`: builder returns None for an area → object `europe/sun/v1/A.bin` unpacks to info `{"failed": "2026-12-19"}` and empty block.
  - `test_failed_block_is_not_retried_within_seven_days`: second build with `today=2026-12-25` makes no call for it and lists it with length 0; with `today=2026-12-26` it is retried, and when the builder now succeeds the object holds a real block (replacing the marker).
  - `test_old_undated_marker_is_retried`: pre-put `pack_cached({}, b"")` → retried once.
  - `test_a_raising_builder_marks_that_area_and_continues`: builder raises for "Alm" only → marker for Alm, other areas computed, the build returns normally, a warning on stderr.
  - `test_retry_counts_against_the_budget`: with a clock that expires after one area, one retry happens and the rest wait (use the `ticks` pattern of `test_budget_stops_between_areas`).
- [ ] **Step 2: Run** `python -m pytest -q tests/test_europe_sun.py` — Expected: the new tests FAIL.
- [ ] **Step 3: Implement** in `build_eu_sun`: when the cached object unpacks to an empty block, keep it as `found` (skipped) only if `failed_on(info)` is a date with `today - date < timedelta(days=RETRY_DAYS)`, else fall through to rebuild subject to the budget; wrap `build_resort` in `try/except Exception` (print `warning: sun block for <name> failed: ...` to stderr); write `({"failed": today.isoformat()}, b"")` for a None result or an exception. Update the docstring ("computed once" → "computed once; a failed area is tried again after 7 days").
- [ ] **Step 4: Run** `python -m pytest -q tests/test_europe_sun.py` — Expected: PASS.
- [ ] **Step 5: Commit**
  ```bash
  git add tools/europe_sun.py tests/test_europe_sun.py
  git commit -m "fix: retry a failed European sun block after 7 days instead of caching it for ever"   # plus trailers
  ```

---

### Task 3: Priority list on the day server, in the export, and on the build machine

**Files:**
- Modify: `day/store.py` (SCHEMA + methods + `export_stream`), `day/server.py` (routes before the `n == 2 and parts[0] == "admin"` POST route), `tools/fetch_day.py`
- Test: `tests/test_day_store.py`, `tests/test_day_server.py`, `tests/test_fetch_day.py`

**Interfaces:**
- Produces (server): table `priority(pos integer primary key autoincrement, area text not null unique)`; `DayStore.priority() -> list[str]`; `DayStore.set_priority(ids: list) -> None` raising `StoreError(400, "bad_priority")` for a non-list, more than `PRIORITY_MAX = 100`, a non-str, an id not matching `AREA_ID = re.compile(r"[A-Za-z0-9_-]{1,64}")`, or duplicates (replace is all-or-nothing). `GET /day/admin/priority` → `200 {"areas": [...]}`; `POST /day/admin/priority` body `{"areas": [...]}` → `204` (the server has no PUT). Both owner-only (401 without token, 403 non-owner). `export_stream` now starts `{"priority":[...],"parts":[` — `DayStore.export()` still returns just the parts list.
- Produces (build): `tools.fetch_day.PRIORITY_FILE = REPO / 'build' / 'priority.json'`; `fetch(url, token, out_dir, opener=..., priority_path=None)` writes a JSON list of the valid ids (strings matching `^[A-Za-z0-9_-]{1,64}$`, deduplicated in order, at most 100; `[]` when the export has no or a malformed `priority`) to `priority_path` when given; `main()` passes `PRIORITY_FILE`.

- [ ] **Step 1: Write the failing tests.**
  - store: `test_priority_roundtrip_keeps_order` (set `["b","a"]` → `["b","a"]`; set again replaces; set `[]` clears); `test_priority_rejects_bad_lists` parametrized over `"x"`, `[1]`, `["a b"]`, `["a","a"]`, `["x"] * 101` unique-ified to 101 ids, `[""]` → `StoreError` code `bad_priority` and the previous list untouched; `test_export_carries_the_priority` (parse `b"".join(export_stream())` → `["priority"]`, and `export()` unchanged).
  - server (follow the `/day/admin/build` tests ~line 492 for the 401/403 pattern): GET/POST round trip as owner, 403 for a second non-owner account, 401 anonymous, POST of `{"areas": "x"}` → 400 `{"error": "bad_priority"}`, `/day/export` JSON has `priority` equal to the set list. Check the existing export test (~line 134) still passes.
  - fetch_day: `test_priority_written_from_the_export` (export body `{"priority": ["a1", "b_2"], "parts": []}` → file `["a1","b_2"]`); `test_hostile_priority_values_are_dropped` (`["../x", 3, "a1", "a1", null, "x"*65]` → `["a1"]`); `test_missing_priority_writes_an_empty_list`; with `priority_path=None` no file is written.
- [ ] **Step 2: Run** `python -m pytest -q tests/test_day_store.py tests/test_day_server.py tests/test_fetch_day.py` — Expected: new tests FAIL.
- [ ] **Step 3: Implement** the store (one transaction for `set_priority`, `@locked`), the two server routes, the export prefix (json-dumps the list), and the fetch_day parsing/writing (parse `priority` after `parts`; the priority is untrusted input like parts).
- [ ] **Step 4: Run** the same command — Expected: PASS (and `python -m pytest -q tests/test_day_*.py` still passes).
- [ ] **Step 5: Commit**
  ```bash
  git add day/store.py day/server.py tools/fetch_day.py tests/test_day_store.py tests/test_day_server.py tests/test_fetch_day.py
  git commit -m "feat: owner priority list on the day server, in the export, written for the build"   # plus trailers
  ```

---

### Task 4: Build order from the priority list, and the per-area status file

**Files:**
- Create: `tools/europe_rollout.py`, `tests/test_europe_rollout.py`
- Modify: `tools/europe_sun.py`, `tools/europe_hillshade.py`, `tools/build_tiles.py`, `tools/upload_r2.py` (`Manifest` TypedDict: `eustatus: NotRequired[str]`)
- Test: `tests/test_europe_sun.py`, `tests/test_europe_hillshade.py`, `tests/test_build_tiles.py` (the fakes of `build_eu_sun` / `build_eu_hillshade` at ~lines 83, 90, 450, 477 need `**kw`)

**Interfaces:**
- Consumes: Task 2's `build_eu_sun` signature; `fetch_day.PRIORITY_FILE`'s format (a JSON list of ids).
- Produces:
  - `load_priority(path: Path) -> list[str]` — `[]` for a missing, unreadable, non-list file; keeps only str items, deduplicated.
  - `prioritised(items: list, key, priority) -> list` — items whose `key(item)` is in `priority` first in priority order, then the others in their original order; unknown priority ids ignored.
  - `write_status(path: Path, progress: dict) -> Path` — writes compact JSON `{"built": "<UTC ISO Z>", "sun": {"done": [ids sorted], "failed": [ids sorted]}, "shade": [ids sorted]}` from `progress = {"sun": {area_id: "done"|"failed"}, "shade": [area ids]}`; absent keys give empty lists. An area in neither list is "waiting". This file is the per-area status source the owner UI reads (no secrets, published in the bucket via the manifest key `eustatus`).
  - `build_eu_sun(..., today=None, priority=(), progress=None)`: ordering = `prioritised(sorted by -run count, id, priority)`; when `progress` is a dict, sets `progress["sun"]` for every area that has runs (`done` = has a block, `failed` = empty marker found or written; areas not yet built are left out).
  - `eu_tiles_by_area(runs_geojsonl, zoom=ZOOM, skip=frozenset(), skip_zoom=12) -> dict[str | None, set[tuple[int, int]]]` (run's area id, `None` for runs without one; same skip rule as `eu_tiles`, which becomes the union of its values).
  - `build_eu_hillshade(..., priority=(), progress=None)`: wanted order = for each listed area in list order its `pyramid(...)` (lowest zoom first), then `pyramid(all tiles)`, de-duplicated keeping first occurrence; when `progress` is a dict sets `progress["shade"]` to the ids whose whole pyramid is present (an area with no tiles counts as done).
  - `build_tiles.main`: `priority = load_priority(fetch_day.PRIORITY_FILE)`, `progress = {}` passed to both stages; afterwards, when `'areas' in files` and `progress` is non-empty, `files['eustatus'] = write_status(work / 'europe-status.json', progress)` (published as manifest key `eustatus`). Nothing changes under `--dry-run` (no stages run, no file) or `--no-dem`.

- [ ] **Step 1: Write the failing tests.**
  - rollout: `load_priority` on missing/garbage/`{"a":1}`/mixed `["a", 3, "a", "b"]` → `[]`/`[]`/`[]`/`["a","b"]`; `prioritised` with unknown ids and an empty priority (equals input); `write_status` content for a sample progress and for `{}`.
  - sun: with `AREAS`/`_setup` (B has two runs, so default order is Berg, Alm, Col) `priority=["C", "A"]` → call order `["Col", "Alm", "Berg"]`; priority `["ZZZ"]` or an area with no runs changes nothing; `progress["sun"]` ends `{"A": "done", "B": "done", "C": "failed"}` when the builder returns None for C, and a not-yet-built area (budget 0) is absent.
  - hillshade: two areas in separate tiles, `priority=["second"]` → the first rendered tile is `second`'s z8 tile; the rest follow lowest zoom first; with a tiny budget `progress["shade"]` lists only fully-drawn areas; `eu_tiles(...)` return values for the existing tests unchanged.
  - build_tiles: priority file read from a monkeypatched `fetch_day.PRIORITY_FILE`-equivalent path constant (name the module-level constant in `build_tiles` `PRIORITY_FILE = REPO / 'build' / 'priority.json'` and monkeypatch it), both stages receive `priority` and the same `progress` dict, the published manifest has `eustatus` and the file holds the status; absent priority file → stages get `[]` and the build still publishes; `--no-dem` → no `eustatus`.
- [ ] **Step 2: Run** `python -m pytest -q tests/test_europe_rollout.py tests/test_europe_sun.py tests/test_europe_hillshade.py tests/test_build_tiles.py` — Expected: new tests FAIL.
- [ ] **Step 3: Implement** the module, both stage changes and the wiring above. The stages stay optional (existing try/except blocks), and `progress` is filled even when a stage ends early on its budget.
- [ ] **Step 4: Run** `python -m pytest -q tests/test_europe_rollout.py tests/test_europe_sun.py tests/test_europe_hillshade.py tests/test_build_tiles.py tests/test_upload_r2.py` — Expected: PASS.
- [ ] **Step 5: Commit**
  ```bash
  git add tools/europe_rollout.py tools/europe_sun.py tools/europe_hillshade.py tools/build_tiles.py tools/upload_r2.py tests/test_europe_rollout.py tests/test_europe_sun.py tests/test_europe_hillshade.py tests/test_build_tiles.py
  git commit -m "feat: sun and terrain shading do the owner's listed areas first, and publish a per-area status"   # plus trailers
  ```

---

### Task 5: Search over every area

**Files:**
- Create: `frontend/src/map/euAreas.ts`, `frontend/src/map/euAreas.test.ts`
- Modify: `frontend/src/components/SkiAreaSelector.tsx` (+ `SkiAreaSelector.test.ts`, add a `.test.tsx` for the lazy load), `frontend/src/components/SkiMap.tsx` (the `<SkiAreaSelector .../>` at ~line 406), `frontend/src/i18n.tsx`

**Interfaces:**
- Produces (`euAreas.ts`):
  - `interface EuArea { id: string; name: string; lat: number; lon: number; country: string | null }`
  - `loadEuAreas(url: string, fetchFn: typeof fetch = fetch): Promise<EuArea[]>` — parses `{areas: [...]}`, skips rows without a string id, finite lat/lon, or a non-empty name (nameless areas cannot be searched); memoised per url; a failed fetch is NOT memoised (rejects, so the next open retries).
  - `searchOptions(track: Record<string, [number, number]>, eu: EuArea[]): Option[]` — track resorts first (value/label = name, as today, sorted by `localeCompare`), then European areas (value `eu:<id>`, `id` set, coords `[lat, lon]`); a European label gets ` (CC)` appended when its name occurs more than once across both lists and it has a country; each option carries a precomputed `key` (folded label).
  - `matchOptions(options: Option[], query: string, cap = 50): Option[]` — empty query → the track-resort options only (today's list); otherwise accent- and case-insensitive substring match (NFD, strip combining marks, lower-case), prefix matches first, at most `cap`.
  - `Option` (exported from `SkiAreaSelector.tsx`) gains optional `id?: string` and `key?: string`.
- `SkiAreaSelector` props: `areas`, `onSelect: (coords, name, id?) => void` (called with two args when the option has no `id`, so existing assertions on `pickArea` still hold), new optional `euAreasUrl?: string`, `placeholder?: string`. It loads European areas once on first menu open/focus (`onMenuOpen`), controls `inputValue`, passes `filterOption={null}` and `options={matchOptions(...)}`; a failed load is silent. `noOptionsMessage` is `t('search.none')` when something was typed, `t('search.type')` when empty.
- Strings (EN / HU): `search.none` "No match" / "Nincs találat"; `search.type` "Type a name" / "Írj be egy nevet".

- [ ] **Step 1: Write the failing tests.** `euAreas.test.ts`: `loadEuAreas` fetches once for two calls, retries after a rejected fetch, drops bad rows; `searchOptions` adds the country only to duplicated names (two "Alpe" in AT and IT → "Alpe (AT)", "Alpe (IT)"; a unique name has no suffix; a European name equal to a track resort gets the suffix, the track resort keeps its plain name); `matchOptions('zoldmezo')` finds "Zöldmező", empty query returns no `eu:` option, a 3000-option list with query "a" returns exactly 50, prefix matches sort first. Selector test (`.test.tsx`, existing render helpers): `fetch` is not called on mount, is called once after opening the menu (ArrowDown on the input) and not again on a second open; typing shows a European area; picking it calls `onSelect` with coords, label and id.
- [ ] **Step 2: Run** `cd frontend && ./node_modules/.bin/vitest run src/map/euAreas.test.ts src/components/SkiAreaSelector` — Expected: FAIL.
- [ ] **Step 3: Implement** `euAreas.ts`, the selector changes and the two strings; in `SkiMap.tsx` pass `euAreasUrl={manifest.areas ? tileUrl(manifest, 'areas') : undefined}` and keep the existing `onSelect` (flyTo `AREA_ZOOM` + toast with the label).
- [ ] **Step 4: Run** `cd frontend && ./node_modules/.bin/vitest run && ./node_modules/.bin/tsc --noEmit -p tsconfig.json; rm -f tsconfig*.tsbuildinfo` — Expected: PASS, no type errors.
- [ ] **Step 5: Commit**
  ```bash
  git add frontend/src/map/euAreas.ts frontend/src/map/euAreas.test.ts frontend/src/components/SkiAreaSelector.tsx frontend/src/components/SkiAreaSelector.test.ts frontend/src/components/SkiAreaSelector.test.tsx frontend/src/components/SkiMap.tsx frontend/src/i18n.tsx
  git commit -m "feat: search finds every European ski area, loaded when the search opens"   # plus trailers
  ```

---

### Task 6: Owner tools "Get these first" with per-area status

**Files:**
- Create: `frontend/src/map/euStatus.ts` (+ test), `frontend/src/components/PriorityList.tsx` (+ test)
- Modify: `frontend/src/day/client.ts` (+ `client.test.ts`), `frontend/src/map/manifest.ts` (`Manifest.eustatus?: string`, `PathKey` gains `'eustatus'`), `frontend/src/components/AccountSheet.tsx` (props `areasUrl?`, `statusUrl?` through `AccountBody`; render `<PriorityList/>` in its own `ListGroup` right under the owner group, only when `owner && token`), `frontend/src/components/SkiMap.tsx` (pass `tileUrl(manifest, 'areas')` / `tileUrl(manifest, 'eustatus')` when present), `frontend/src/i18n.tsx`

**Interfaces:**
- Consumes: Task 3's endpoints; Task 4's status JSON (`{"built", "sun": {"done", "failed"}, "shade": [...]}`); Task 5's `loadEuAreas`, `SkiAreaSelector` (`euAreasUrl`, `placeholder`, `onSelect(coords, name, id)`).
- Produces: `getPriority(token) => DayResult<{areas: string[]}>`, `setPriority(areas: string[], token) => DayResult<void>` (POST `/day/admin/priority`); in `euStatus.ts`: `type AreaState = 'done' | 'waiting' | 'failed'`, `loadEuStatus(url, fetchFn = fetch): Promise<EuStatus | null>` (null on any failure or malformed body), `areaStates(status: EuStatus | null, id: string): {sun: AreaState; shade: AreaState} | null` (null when there is no status; an id in neither list is `waiting`); `PriorityList({token, areasUrl?, statusUrl?})`.
- UI: group label "Get these first"; a hint line; rows (>= 44 px, wrapping, phone width) with the area name and country, a status line `Sun: <state> · Terrain shading: <state>` (or "Status appears after the next map update" when no status file/area is unknown), and small buttons Move up (not on the first row) and Remove; below the list the area search (`SkiAreaSelector` with `areas={{}}`, `euAreasUrl`, placeholder "Add a ski area") appending the picked id (ignored if already listed). Every change POSTs the whole list; on failure the list reverts and an alert shows "Could not save the list. Try again.". Ids not in `areas.json` show the raw id. Reading failures show the same style of alert as Reports (`reports.loadFailed` reuse is fine).
- Strings (EN / HU): `owner.first` "Get these first" / "Ezek legyenek előbb kész"; `owner.first.hint` "Sun and terrain shading are built for these areas first, in this order, a few each night." / "A nap- és domborzatárnyék-adatok ezekhez a terepekhez készülnek előbb, ebben a sorrendben, éjszakánként párat."; `owner.first.add` "Add a ski area" / "Síterep hozzáadása"; `owner.first.none` "No areas listed" / "Nincs kiemelt terep"; `owner.first.status` "Sun: {sun} · Terrain shading: {shade}" / "Nap: {sun} · Domborzatárnyék: {shade}"; `owner.first.done` "done" / "kész"; `owner.first.waiting` "waiting" / "várakozik"; `owner.first.failed` "failed, tried again later" / "nem sikerült, később újra próbálja"; `owner.first.noStatus` "Status appears after the next map update" / "Az állapot a következő térképfrissítés után jelenik meg"; `owner.first.saveFailed` "Could not save the list. Try again." / "A listát nem sikerült menteni. Próbáld újra."; `owner.first.up` "Move up" / "Feljebb"; `owner.first.remove` "Remove" / "Eltávolítás".

- [ ] **Step 1: Write the failing tests.** `euStatus.test.ts`: `areaStates` for an area in `sun.done` + `shade`, in `sun.failed` only, in neither, and with a null status; `loadEuStatus` returns null on HTTP error and on `{}` / a non-object. `client.test.ts`: `getPriority`/`setPriority` hit the right path/method/body with the bearer token. `PriorityList.test.tsx` (stub `fetch` for areas/status, mock the client functions): rows show names in list order with their status words in the active language; Move up reorders and saves the new order; Remove saves the shorter list; save failure restores the previous list and shows the alert; picking an already-listed area saves nothing; the empty state shows `owner.first.none`.
- [ ] **Step 2: Run** `cd frontend && ./node_modules/.bin/vitest run src/map/euStatus.test.ts src/day/client.test.ts src/components/PriorityList.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement** the files and strings above. Check that the `SkiAreaSelector` menu (portal z-index 1500) shows above `BottomSheet`'s z-index (grep `BottomSheet.tsx`); adjust only the selector's `menuPortal` zIndex if the sheet is higher.
- [ ] **Step 4: Run** the full front-end checks (vitest, `tsc`, delete tsbuildinfo) — Expected: PASS, including `i18n.test.ts` (no unused keys).
- [ ] **Step 5: Commit**
  ```bash
  git add frontend/src/map/euStatus.ts frontend/src/map/euStatus.test.ts frontend/src/components/PriorityList.tsx frontend/src/components/PriorityList.test.tsx frontend/src/day/client.ts frontend/src/day/client.test.ts frontend/src/map/manifest.ts frontend/src/components/AccountSheet.tsx frontend/src/components/SkiMap.tsx frontend/src/i18n.tsx
  git commit -m "feat: owner tools list the areas to get first, with sun and shading status"   # plus trailers
  ```

---

### Task 7: Show a reported track's lines on the map

**Files:**
- Modify: `frontend/src/day/reportState.ts` (`SegmentTrack` gains `ids: number[]`, filled by `segmentTracks`), `frontend/src/map/style.ts` (`trackFilters`, `selectionPaint`, `buildStyle`), `frontend/src/components/MapView.tsx` (prop `highlight`, its effect and `styleFor`), `frontend/src/components/SegmentSheet.tsx`, `frontend/src/components/SkiMap.tsx`, `frontend/src/i18n.tsx`
- Test: `frontend/src/day/reportState.test.ts` (update existing row expectations for `ids`), `frontend/src/map/style.test.ts` (find the existing `trackFilters`/`selectionPaint` tests; create if absent), `frontend/src/components/SegmentSheet.test.tsx`

**Interfaces:**
- Produces: `SegmentTrack = { track: string; date: string | null; descents: number; ids: number[] }`; `trackFilters(selected, hidden = [], highlight: number[] = [])`, `selectionPaint(selected, highlight: number[] = [])` and `buildStyle(m, layer, lang, selected, segment, sunEdge, hidden, highlight = [])` — with an empty `highlight` their output is exactly what it is today; with ids, `descent-selected` matches `['any', <today's selected test>, ['in', ['get', 'd'], ['literal', ids]]]` (just the `in` test when `selected` is null) and the dimming `case` uses the same combined test, so highlighted descents look like a selected one. `SegmentTracks({tracks, onReport?, showing?: string | null, onShow?: (track: string | null) => void})`; `SegmentSheet` gains `onShowTrack?: (ids: number[]) => void` (empty array clears) and keeps its own `showing` track in state, reset (with `onShowTrack([])`) whenever `id` changes or becomes null.
- Strings (EN / HU): `seg.trackShow` "Show" / "Mutat", `seg.trackHide` "Hide" / "Elrejt" (short on purpose: the row also holds Report at 375 px; the row wraps).

- [ ] **Step 1: Write the failing tests.** reportState: `segmentTracks` rows carry the descent ids of that track in input order. style: `trackFilters(null, [], [3, 4])['descent-selected']` equals `['in', ['get','d'], ['literal',[3,4]]]`; with `selected = 7` it is `['any', ['==', ['get','d'], 7], ['in', ...]]`; with no highlight the three functions' outputs equal the current ones (snapshot the current values in the test before changing); hidden descents are still excluded by the `all`/`!in` wrapper; `selectionPaint(null, [3])` dims non-highlighted layers to `0.3` via the same test. SegmentSheet (`SegmentTracks` rendered directly and the sheet with a stubbed `loadSegmentStats`): a row shows Show only when `onShow` is given; tapping Show calls `onShow(track)` and the button reads Hide with `aria-pressed="true"`; tapping it again calls `onShow(null)`; in the sheet, tapping Show on row A then row B calls `onShowTrack` with A's ids then B's ids; changing `id` or closing calls `onShowTrack([])`; a track with `ids: []` still toggles without error; Report still calls `onReport(track)` while a row is shown.
- [ ] **Step 2: Run** `cd frontend && ./node_modules/.bin/vitest run src/day/reportState.test.ts src/map/style.test.ts src/components/SegmentSheet.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement.** One small helper in `style.ts` builds the combined "is selected or highlighted" test shared by `trackFilters` and `selectionPaint`. In `SkiMap.tsx`: `const [highlight, setHighlight] = useState<number[]>([])`, pass it to `MapView` and `onShowTrack={setHighlight}` to `SegmentSheet`; in the existing `useEffect` on `sheets` add `if (!held(sheets, 'segment')) setHighlight([])` (so the highlight survives the report sheet opened over the card, and clears when the card closes). `MapView`'s filter/paint effect depends on `props.highlight` and `styleFor` passes it to `buildStyle`.
- [ ] **Step 4: Run** the full front-end checks (vitest, `tsc`, delete tsbuildinfo) and `python -m pytest -q` (only the two known failures may remain) — Expected: PASS.
- [ ] **Step 5: Commit**
  ```bash
  git add frontend/src/day/reportState.ts frontend/src/day/reportState.test.ts frontend/src/map/style.ts frontend/src/map/style.test.ts frontend/src/components/MapView.tsx frontend/src/components/SegmentSheet.tsx frontend/src/components/SegmentSheet.test.tsx frontend/src/components/SkiMap.tsx frontend/src/i18n.tsx
  git commit -m "feat: segment card track rows can show that track's lines on the map"   # plus trailers
  ```

---

## Self-Review

- **Spec coverage:** search over all areas, lazy load, country on duplicates (Task 5); heights from the terrain model, unplaceable runs logged (Task 1); owner list "Get these first", stored on the day server, reaches the build via the export, sun and shading order (Tasks 3, 4, 6); owner sees per-area done/waiting/failed (status file Task 4, UI Task 6); sun retry every 7 days (Task 2); report-row Show toggle, one at a time, cleared on close, same style as a selected descent (Task 7). Non-goals respected (no worldwide change, budgets untouched, no new server track fields).
- **Step scan:** each step names its tests' assertions or the exact signature/format; no body is written out where signature plus tests decide it.
- **Type consistency:** `progress` shape (`{"sun": {id: state}, "shade": [ids]}`) is the same in Task 4's stages, `write_status` and Task 6's `EuStatus` parsing; `priority` is a `list[str]` everywhere (`load_priority`, `PRIORITY_FILE`, `fetch` output, both stages, export key `priority`, `/day/admin/priority` key `areas`); `eustatus` manifest key is the same in Python (`files['eustatus']`, `Manifest`) and TypeScript (`Manifest.eustatus`, `PathKey`); `SegmentTrack.ids` and `onShowTrack(ids)` agree between Tasks 7's reportState, sheet and `SkiMap`.
- **Review Focus:** each of the five lines has its tests in Tasks 1, 2, 3/4, 5 and 7 respectively.
- **Proportion:** plan is a fraction of a code transcript; seven tasks.
