# Route planning everywhere in Europe — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** "Plan a route" works in every European ski area OpenSkiMap knows, not only in the 35 resorts with uploaded tracks.

**Cause (from HANDOFF):** `tools/fetch_lifts.py` and `tools/fetch_runs.py` keep only lifts and runs near the tracked resorts, and `tools/build_tiles.py` builds one `routes.json` from them. Runs elsewhere never reach the router.

**Architecture:** One small route file per European ski area, in the same format 2 as `routes.json`, built from that area's OpenSkiMap runs and lifts on every tiles build. The app keeps `routes.json` for the tracked resorts and adds the files of the areas where the From and To points are, merged into one graph, so the router itself is unchanged.

**Measured (prototype on the live OpenSkiMap files, 2026-12-20):** 3147 areas with runs, 54,475 runs, 19,872 lifts. Downloading both files takes about 20 s. The largest area (838 runs, 163 lifts) builds in 1 s and is 351 kB raw, 90 kB gzipped. A random 60-area sample built in 4 s. Building every area on every build is cheap, so there is no time budget, no bucket cache and no "priority areas first" step.

**Decisions (rulings, cost if wrong in brackets):**
- The priority-areas-only first step is skipped: the full build is cheap. (None: the priority list still orders nothing here.)
- Grades come from OpenSkiMap's own coordinate heights (along the run, every 10 m, as `run_profiles` does for tracks), never from the terrain-model service: no network calls per area. Every ski edge in an area file is marked estimated (`est = 1`). (Along-run grade is a little lower than fall-line grade on traverses; the app already shows these as "≈".)
- Times use the same speed model as `routes.json` (fitted to the recorded descents).
- An area whose runs are already in the tracked `runs.geojson` (same OpenSkiMap area id) gets no area file: `routes.json` covers it with measured data.
- Area files are content-addressed (`routes/eu/<sha1-16>.json`) and uploaded only when missing, so a build uploads only the areas OpenSkiMap changed. The per-build index `routes-eu.json` (manifest key `routeseu`) lists `[areaId, west, south, east, north, hash]`. Files not named by the current or the previous index are deleted at the end of a build.
- The app loads at most two area files at a time (the From and To areas). A point inside no area's box (padded 500 m) uses `routes.json` alone, as today.

**Tech Stack:** Python 3 stdlib + numpy/shapely (already used by `tools/routes.py`); React + TS.

## Global Constraints
- No new dependencies. Every user-facing string in hu and en (`frontend/src/i18n.tsx`). Colours from tokens.
- `routes.json` and the tracked build stay exactly as they are (existing tests stay green).
- Nothing is uploaded from an agent session; tests use `LocalClient` or fakes.
- Phones first: no new UI is needed beyond what already exists ("no route found" covers a point outside every area).

---

### Task R1: Tools — per-area route files

**Files:**
- Modify: `tools/routes.py` — split `build_routes` into `routes_doc(features, lifts, descents, profiles, heights, estimated=False) -> dict` and a thin `build_routes` that reads the files and writes JSON (unchanged output).
- Create: `tools/europe_routes.py`
- Modify: `tools/europe.py` — `build_europe` also writes `eu_route_runs.jsonl` (every kept run with its heights and `ref`, before the "covered by tracks" filter) and streams OpenSkiMap's lifts into `eu_lifts.jsonl` (European, operating, with their ski area ids).
- Modify: `tools/build_tiles.py` — after the routes stage, build the area files and add `routeseu`; upload missing area files before `publish`; prune after.
- Test: `tests/test_europe_routes.py`, plus a `build_routes` regression test that the split did not change `routes.json`.

- [ ] Step 1: Failing tests:
  - `height_profile(coords_with_heights)` gives a grade % per 10 m sample, `None` where a stretch has no heights.
  - `area_docs(runs, lifts, speed, skip)` groups by area id, skips `skip` ids, and every ski edge has `est == 1`; a lift with two areas appears in both.
  - `build_eu_routes(...)` writes `routes-eu.json` with `[id, w, s, e, n, hash]` rows, the hash is the sha1 (first 16 hex) of the file bytes, identical input gives identical bytes.
  - `upload_area_routes(client, bucket, files)` uploads only keys that do not exist; `prune_area_routes(client, bucket, keep_hashes)` deletes the rest under `routes/eu/`.
  - `build_routes` output for the existing fixture is byte-identical before and after the split.
- [ ] Step 2: Implement. Reuse `europe.keep_run`, `rungroups.group_runs`, `network.build_network`, `edge_grades.grade_edge`/`speed_model`.
- [ ] Step 3: Wire into `build_tiles.main` inside its own `try` (optional stage, like the others): skip set = area ids in `json/runs/runs.geojson`; warning on failure, the map still goes out.
- [ ] Step 4: `python -m pytest -q`, commit.

### Task R2: App — load the area graphs

**Files:**
- Modify: `frontend/src/map/manifest.ts` (`routeseu?: string`, `PathKey`)
- Create: `frontend/src/route/areaRoutes.ts` — `parseIndex`, `areasAt(index, p)` (boxes padded 500 m, smallest first), `areaFileUrl(manifest, hash)`, `mergeGraphs(graphs)` (offsets nodes, edges, geoms, runs; rebuilds `out`/`outStart`), `hasRoutes(manifest)`.
- Create: `frontend/src/route/useRouteGraph.ts` — loads `routes.json` and the index; for the From and To points loads their area files (cached by URL via `loadRoutes`) and returns the merged graph plus `loading`/`failed`.
- Modify: `components/RouteSheet.tsx`, `components/useMeet.ts`: use the hook instead of `loadRoutes(tileUrl(manifest, 'routes'))`.
- Modify: every `manifest.routes` gate for route buttons in `SkiMap.tsx` → `hasRoutes(manifest)`.
- Test: `route/areaRoutes.test.ts` (parse, box pick, merge then `route()` across the merged graph finds the same path as on each part), and a test that a manifest with only `routeseu` shows the Route button.

- [ ] Step 1: failing tests; Step 2: implement; Step 3: vitest + tsc; commit.

### Task R3: Offline

**Files:** `frontend/src/offline/areas.ts` (and its tests).
- Saving an area offline also caches the index and the area files whose boxes meet the saved extent; `pruneAssetCache` keeps `routes/eu/*.json` files still named by a saved area.
- [ ] failing test, implement, vitest, commit.

### Task R4: Check and docs
- [ ] Build the local site (`tools.build_tiles --local`), open the app on an area without tracks (e.g. a French area from `areas.json`), plan a route From a lift top To a valley station, and screenshot it at 390 and 1280 px.
- [ ] HANDOFF: replace the "route planning works only in tracked resorts" section. SETUP-TODO: nothing for the owner (the tiles workflow builds it), unless the bucket needs a lifecycle rule.

## Review Focus
1. The tracked `routes.json` is byte-identical; the tracked areas are not duplicated by area files.
2. Area files are only uploaded when new, and prune never deletes a file named by the previous index (pages still open on it).
3. Merged graphs: node/edge/geom/run indices are offset correctly; a route never jumps between two areas through a fake edge.
4. Phones: at most two area files are fetched; nothing loads until the route window opens.
