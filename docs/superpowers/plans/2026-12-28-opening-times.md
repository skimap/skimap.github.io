# Opening times Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show which lifts and slopes are open, and the hours of lifts and huts where they are known.

**Architecture:** A committed list of LiftRadar's names and measures is tied to OpenSkiMap ids in the map build. The live server fetches the status once an hour. The phone joins the two by name.

**Tech Stack:** Python standard library (server), the map build's Python, React and MapLibre.

**Spec:** [2026-12-28-opening-times-design.md](../specs/2026-12-28-opening-times-design.md)

## Global Constraints

- Every text in Hungarian and English in `frontend/src/i18n.tsx`.
- Phones first, about 375 px wide, touch targets at least 44 px.
- `live/` uses the standard library only and stays under 128 MB.
- An old server or an old map build shows no status and breaks nothing. Every new stage of the build is optional.
- A build recomputes only what changed (`cached_stage`).

## Review Focus

1. A report from yesterday, or the phone in another time zone: never "open" without its day (Task 4).
2. Two lifts of one name with a different status: neither is marked (Tasks 1 and 4).
3. LiftRadar is down, or answers something else: the last answer stands in with its own time, and nothing is asked in a loop (Task 3).
4. A resort that is closed for the season: the map is not faint (Task 4).
5. A made-up `resort` in the address: 404, and nothing is fetched (Task 3).

### Task 1: The names and their places

**Files:** Create `tools/status_names.py`, `tools/status_names.tsv.gz`, `tools/status_match.py`, `tests/test_status_match.py`. Modify `tools/europe.py` (write `eu_lift_marks.jsonl`: `id, areas, len, lo, hi`, length in three dimensions).

**Produces:** `load_names(path) -> list[Resort]`; `match(resorts, runs, lifts) -> dict[area id, doc]`; doc `{"format": 1, "resorts": [{"key", "name", "site", "lifts": {name: [id10, ...]}, "slopes": {...}, "hours": {name: [from, to, open, close]}}]}`; `build_status(...)` writes `<hash>.json` and `index.json`.

- [x] Tests: a lift is found by its three measures whatever its name; two equal fits are settled by name, else left out; a slope of several pieces is found by its number; a name twice in a resort is left out; a resort goes to the area that holds half of what it matched.

### Task 2: In the build

**Files:** Modify `tools/build_tiles.py`, `tools/area_cards.py` (`upload_cards`, `prune_cards` take a prefix), `DATA-LICENSE.md`. Test `tests/test_build_tiles.py`.

- [x] Test: `areas.json` rows get `status`; a second build uploads nothing; a failure publishes without it.

### Task 3: The server

**Files:** Create `live/status.py`, `tests/test_live_status.py`. Modify `live/server.py`.

**Produces:** `GET /status?resort=at/hintertux` -> `{"open", "at", "lifts": [open, total], "slopes": [open, total] or null, "l": [[name, type, o|c|p|u], ...], "r": [[name, difficulty, status], ...], "credit": [url, ...]}`.

- [x] Tests: one ask an hour for everybody; the ETag is sent and a 304 keeps the answer; a failure rests five minutes and the kept answer stands in; an unknown resort is 404 without an ask; the resort's own older time wins.

### Task 4: The phone's side of it

**Files:** Create `frontend/src/status/status.ts`, `useStatus.ts`, tests beside them. Modify `map/euAreas.ts` (`status`).

**Produces:** `freshness(at, now) -> 'today' | 'yesterday' | 'older' | null`; `closedIds(reports, now) -> string[]`; `stateOf(ids, reports) -> {state, at} | null`; `useStatus(resort, areasUrl) -> ResortReport[]`.

### Task 5: Cards

**Files:** Create `components/ResortStatus.tsx`, `components/StatusNote.tsx`. Modify `ResortSheet`, `SegmentSheet`, `EstimateSheet`, `SkiMap`, `i18n.tsx`, `InfoSheet` (credits).

### Task 6: The map

**Files:** Create `map/closed.ts`. Modify `map/style.ts`, `map/names.ts`, `MapView`, `Legend`, `SkiMap`.

### Task 7: Huts

**Files:** Create `tools/hut_info.py`, `tools/hut_info.tsv.gz`. Modify `tools/huts.py`, `map/huts.ts`, `HutSheet.tsx`; `map/hours.ts` writes OpenStreetMap's hours in the person's language, or gives nothing for what it cannot read.

### Task 8: Checks

- [x] All checks of the handoff, the browser test with `--only status`, pictures at 375 px, a review of the whole branch, the pull request.
