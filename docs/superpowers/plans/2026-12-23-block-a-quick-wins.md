# Block A (quick wins) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The map updates at night, a broken build never goes live and can be taken back, tracked areas outside the 35 get official runs and lifts, half-tracked slopes keep their dashes, and the map can be turned.

**Architecture:** GitHub Actions still builds. A small gate job decides whether a run builds and whether European sun runs. The day server on the VM starts the nightly and watches the public manifest. Every build keeps its own copy of its manifest, so undo is "write an older manifest back". `tools/europe.py` moves after the surface stage and clips against the drawn segments.

**Tech Stack:** Python 3.11 standard library (day server, which also has `cryptography`), numpy/shapely (tools), GitHub Actions, React + TS + Tailwind + MapLibre.

**Specs:** `docs/superpowers/specs/2026-12-22-build-speed-round-2-design.md` (S1, S8), `2026-12-22-safety-and-freshness-design.md` (1, 2, 3), `2026-12-22-junction-segments-design.md` ("Decisions: partial slopes", "Found at Hochkar", tasks 0 and 1), `2026-12-22-map-rotation-names-design.md` (rotation; names decision 2).

## Global Constraints

- Phones first (375 px); laptop from 640 px. Touch targets 44 px on phones.
- Every user-facing string goes in hu and en in `frontend/src/i18n.tsx`, in short plain everyday language. Colours come from tokens only. No new dependencies (npm or pip).
- The `day/` package stays Python standard library plus `cryptography`; it must not import from `tools/`.
- Stage by explicit path. Never stage `ski_renderer/target` (restore it with `git checkout --`). Never commit any GPX file.
- Never use R2 credentials or upload anything. Never run the smoke test with `--live`; run `rm -rf /tmp/skimap-e2e-*` after every smoke run.
- Never log or print a token, an endpoint, an IP or an account id. Untrusted workflow inputs reach shell only through `env:`, never `${{ }}` inside `run:`.
- Docs never suggest stopping nginx on the VM.
- Checks: `cd frontend && ./node_modules/.bin/vitest run`; `./node_modules/.bin/tsc --noEmit -p tsconfig.json` then `rm -f tsconfig*.tsbuildinfo`; `python -m pytest -q` (all green in this container).
- Commit messages end with these two lines:
  `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`
  `Claude-Session: https://claude.ai/code/session_01KeF8sZ9Vq3UctC9n9tM1EV`

## Shared contract: the manifest (`latest.json`)

New optional string keys, used by tasks 1, 2, 4 and 6:
- `previous`: the version "Back to the previous map" would go to. Absent when there is none.
- `paused`: ISO time (`YYYY-MM-DDTHH:MM:SSZ`) of the undo that put this build back. While present, automatic builds do not run. A normal publish never writes it, so any published build clears it.
- `undone` (only in a build's own `v/<version>/manifest.json`): ISO time it was taken back. Such a build is never an undo target.

## Review Focus

1. Undo pressed while a build is running, or from a page opened before the last build: must refuse, never go back past the wrong build. (Tasks 4, 6)
2. The VM service restarts at night, or is installed at noon: the nightly starts once per night, inside its window only. (Task 1)
3. GitHub or the tile host is unreachable for an hour: no false "map is old" push and no crash of the timer. (Task 2)
4. A right-click drag that turns the map on a laptop must not drop a pin. (Task 8)
5. An official run that crosses a segment, runs beside it, or starts inside it: no gap at the edge and no dashes along a tracked slope. (Task 7)

---

### Task 1: The nightly runs at night (S1, S8)

**Files:**
- Create: `tools/build_gate.py`, `tests/test_build_gate.py`, `day/nightly.py`, `tests/test_day_nightly.py`
- Modify: `.github/workflows/tiles.yml`, `day/builds.py`, `day/store.py`, `day/server.py`, `day/deploy/skimap-day.env.example`, `docs/setup-day.md`, `tests/test_day_builds.py` (or the file that tests `day/builds.py`)

**Interfaces:**
- Produces: `tools.build_gate.decide(event: str, nightly: bool, manifest: dict | None, now: datetime) -> tuple[bool, bool, str]` = (go, eu, reason).
- Produces: `Builds.start(nightly: bool = False)`; `DayStore.get_meta(key) -> str | None`, `DayStore.set_meta(key, value)`.
- Produces: `day.nightly.fetch_manifest(url, opener=urllib.request.urlopen) -> dict | None` (None on any failure) and `day.nightly.Nightly(store, builds, manifest, clock=time.time, at="02:17", window_h=4)` with `tick() -> bool` (True when it started a build), where `manifest` is a zero-argument callable returning the manifest dict or None.

Rules:
- `decide`: `eu` is True only for `schedule` or `nightly`. `paused` in the manifest stops `schedule`, `push` and `nightly`; it never stops a `workflow_dispatch` without nightly. `schedule` also stops when `built` is less than 12 hours before `now`. A missing or unreadable manifest never stops a build. The reason is one plain sentence for the log.
- `python -m tools.build_gate` reads `GITHUB_EVENT_NAME`, `NIGHTLY` (`true`/anything else), fetches `https://tiles.siterkep.hu/latest.json` with a non-default User-Agent (see `tools/check_tiles_live.py`), prints the reason and appends `go=true|false` and `eu=true|false` to `$GITHUB_OUTPUT`.
- `tiles.yml`: `workflow_dispatch` gets inputs `nightly` (boolean, default false, description "Also build new European sun (the nightly run)"). A first job `gate` (checkout, run the module) has outputs `go`, `eu`; job `tiles` has `needs: gate` and `if: needs.gate.outputs.go == 'true'`. The build step passes `--eu-minutes 0` when `eu` is not `true`, through `env:`. The GitHub schedule stays.
- `Builds.start(nightly=True)` sends `{"ref": ..., "inputs": {"nightly": "true"}}`; without it the body is unchanged.
- `Nightly.tick`: at UTC time `at` or later, within `window_h` hours, and only if meta `nightly_started` is not today's UTC date: start a nightly build and set the meta. When the manifest has `paused`, do not start, and set nothing. `BuildError` "already_running" or "github_failed": leave the meta, so the next tick tries again. "no_token": do nothing. Never raises.
- `day/server.py` runs one daemon thread that ticks every 300 s, started in `main()` only. Settings: `DAY_NIGHTLY` (`HH:MM` UTC, default `02:17`, `off` turns it off; a bad value prints one line and uses the default) and `DAY_TILES` (default `https://tiles.siterkep.hu`). Document both in the env example and in `docs/setup-day.md` section 10, including that GitHub's own schedule stays as a fallback, and that the tiles workflow with the `nightly` input must be on `main` before the server is updated.

- [ ] Write failing tests. `decide`: schedule fresh (11 h) → (False, True), schedule 13 h → (True, True), push fresh → (True, False), manual → (True, False), manual nightly fresh → (True, True), paused with schedule/push/nightly → go False, paused with manual → go True, manifest None → go True, `built` malformed → go True. `Nightly`: starts at 02:17 not 02:16; once per night across two instances sharing a store (a restart); not at 12:00; retries after `already_running` and after `github_failed`; not when paused; a new day starts again; a raising builds object does not escape `tick`. `Builds.start`: both bodies.
- [ ] Run them, see them fail, implement, see them pass.
- [ ] Add a test that loads `tiles.yml` as text and asserts: no `${{ inputs.` or `${{ github.event.inputs` inside a `run:` block, and that the `tiles` job needs `gate`.
- [ ] Full `python -m pytest -q`; commit "Tiles: European sun only at night, and the VM starts the nightly".

### Task 2: "The map is old" warning

**Files:**
- Create: `day/mapwatch.py`, `tests/test_day_mapwatch.py`
- Modify: `day/builds.py`, `day/server.py`, `day/store.py`, `frontend/public/push-sw.js`, `frontend/vite.config.ts`, `frontend/src/i18n.tsx` if the switch text changes, `docs/setup-day.md`, tests of push in `tests/` and `frontend/src/components/OwnerTools.test.tsx`

**Interfaces:**
- Consumes: `fetch_manifest`, `get_meta`/`set_meta` and the timer thread from task 1.
- Produces: `Builds.health() -> "ok" | "failed" | None`: from `runs?per_page=10`, the newest run whose conclusion is `success` ("ok"), `failure` or `timed_out` ("failed"); cancelled, skipped and unfinished runs are passed over; None when there is none.
- Produces: `MapWatch(store, builds, manifest, notify, clock=time.time, old_h=26)` with `tick() -> str | None` (the kind it sent). Kinds: `map_old`, `map_failed`, `map_ok`.
- Produces: `DayServer.notify_owners(kind: str)`: queues the kind for every owner endpoint, then sends the pushes in the background; never blocks, never raises, no throttle. `notify_upload` queues kind `upload` and keeps its throttle.
- Produces: `POST /day/push/why` with JSON `{"endpoint": "..."}`, no sign-in (the endpoint is a secret only that browser and the server know), same per-IP limiter as sign-in: `200 {"kinds": [...]}` oldest first, and removes them. An unknown endpoint answers `{"kinds": []}`; an invalid one 400 `bad_endpoint`.

Rules:
- Old means `built` is more than 26 hours ago. (The spec says 24; a nightly that starts at the same minute and takes ten minutes longer than the night before would trip 24 every other day.)
- State in meta `map_incident`: empty or the kind. An incident starts when the map is old or `health()` is "failed" and none is open: one push. While it is open nothing more is sent, whichever kind follows. It ends when the manifest is readable, not old, and `health()` is not "failed": one `map_ok`.
- Manifest unreadable: do nothing at all this tick. `health()` raising `BuildError` or None: judge by age only, but do not close an incident of kind `map_failed`.
- Queue: table `push_notes(endpoint text, kind text, at integer)`, at most 10 per endpoint (oldest dropped), entries older than 24 h dropped on read and in `sweep()`, removed with the subscription and with the account.
- The watch ticks on the task 1 thread, every third tick (15 min).
- Service worker: on push, read its own subscription's endpoint and POST it to `<day url>/push/why` with a 5 s limit; show one notification per kind; with no answer or an empty list show today's upload text (a push must always show something). Tags: `day-upload` and `map-state`. Clicking an upload notice opens `./?review=1` as today; clicking a map notice opens `./`.
- The worker learns the day URL from `push-config.js`, emitted at build time by a small inline plugin in `vite.config.ts` as `self.SKIMAP_DAY_URL = "<VITE_DAY_URL or empty>"`, imported before `push-sw.js` through `importScripts`. Empty: no request, fall back.
- Texts (en / hu): map_old "siterkep.hu: the map has not been updated for more than a day." / "siterkep.hu: a térkép több mint egy napja nem frissült."; map_failed "siterkep.hu: the last map update failed. The old map stays up." / "siterkep.hu: a legutóbbi térképfrissítés nem sikerült. A régi térkép marad fent."; map_ok "siterkep.hu: the map updates again." / "siterkep.hu: a térkép újra frissül."

- [ ] Failing tests for `health` (cancelled then success, only running, timed_out), `MapWatch` (one push per incident across restarts; old then failed is one incident; recovery sends once; unreadable manifest is silent; a manifest that is paused and old still warns once), the queue and the route (pop once, cap, expiry, unknown, invalid, limiter), and the worker (map_old text and tag, fallback on failure, click targets).
- [ ] Implement, all green, and run `npm run build` in `frontend/` once with `VITE_DAY_URL=https://example.test/day` to confirm `dist/push-config.js` exists and the generated worker imports both; do not commit `dist`.
- [ ] Commit "Day server: warn the owner when the map is old or a build failed".

### Task 3: The resort list comes from the tracks (segmenting task 0)

**Files:**
- Create: `tools/tracked_areas.py`, `tests/test_tracked_areas.py`
- Modify: `tools/fetch_runs.py`, `tools/fetch_lifts.py`, `.github/workflows/tiles.yml` (runs before lifts; pass the GPX folder), `docs/setup-day.md` point 6 of section 11 if it becomes wrong; tests of both fetchers

**Interfaces:**
- Produces: `tracked_areas.descent_points(gpx_dir: Path) -> np.ndarray` (n, 2) of lon, lat: points inside downhill stretches (drop of 50 m or more, a counter-climb of up to 10 m allowed), across all `*.gpx`.
- Produces: `tracked_areas.AreaTracker(points, near_m=30, min_m=200)` with `add(feature) -> bool` (True when the run is near any point, so it is worth holding) and `areas() -> dict[str, dict]` = `{area id: {"name": str | None, "bbox": [w, s, e, n]}}` for every ski area whose downhill runs have at least `min_m` metres of line within `near_m` of a descent point, summed over the area. A run in several areas counts for each.
- Produces: file `build/tracked_areas.json` (that dict), written by `fetch_runs.py --gpx DIR`, read by `fetch_lifts.py`.

Rules:
- A run is kept when it passes today's 12 km test around the 35 resorts, or one of its ski areas is tracked, or it has no ski area and lies inside a tracked area's bbox padded by 500 m. Its `area` property prefers a tracked area over the first one. Lifts: the same three rules.
- One pass over the 870 MB stream: hold runs that may be needed until the end, not all of Europe. Memory for the held runs must stay small (hold only runs near a point, runs of areas already seen near a point, and area-less runs near one; a second light pass is allowed only if one pass cannot be made correct; say which in the report).
- Without `--gpx`, or with an empty folder, the output is byte-identical to today's.
- `tools/offline_index.py`, `map_data.json` and the sun stage stay as they are (the offline plan changes them).
- Downloaded copies for testing are in `/tmp/claude-0/s/749250182045/scratchpad/osm/{runs,lifts,ski_areas}.geojson`; let the fetchers take a `file://` URL through an optional `--url` so they can be run on them.

- [ ] Failing tests: a synthetic GPX descending along a run far from all 35 → its area is tracked, its runs, its lifts and an area-less run inside the box are kept, the neighbouring area's are not; a flat traverse or a lift ride up past a run does not track it; a run in two areas; no GPX → today's output.
- [ ] Implement. Then run for real: copy `tracks/raw/all/*.gpx` and the owner's day (`/root/.claude/uploads/295b967f-de95-53cb-a34c-5926831b5ee5/f6be5280-Day_1_-_2026-2027.gpx`, never into the repository) into a scratch folder and list the tracked areas outside the 35. Hochkar (`16766c0a18951eaee26a3bb22c6494ceb9d198de`) must be there. Report the list, the counts of runs and lifts before and after, time and peak memory.
- [ ] Commit "Tiles: runs and lifts for every area with a recorded descent".

### Task 4: Keep three builds, and undo (bucket side)

**Files:**
- Create: `tools/undo_build.py`, `tests/test_undo_build.py`, `.github/workflows/undo.yml`
- Modify: `tools/upload_r2.py`, `tools/build_tiles.py`, `tools/tiles_config.json` (`keep_track_builds` 3), `docs/setup-r2.md`, `tests/test_upload_r2.py`, `tests/test_build_tiles.py`

**Interfaces:**
- Produces: `upload_r2.kept_manifests(client, bucket) -> dict[str, dict]`: version → its `v/<version>/manifest.json`, oldest first, builds without one left out.
- Produces: `upload_r2.undo_target(manifests: dict[str, dict], live: str) -> str | None`: the newest version older than `live` without `undone`.
- `publish()` writes `v/<version>/manifest.json` before `latest.json`, with `previous` set to the undo target of the new version. When the live build has no `manifest.json` yet, publish first stores the live manifest as that build's own (so undo works from the first new build on).
- `prune()` keeps the newest 3 builds and never deletes the live build. Basemaps named by any kept build's manifest stay, and so do the European route files of every kept build's `routeseu` index.
- `tools.undo_build`: `python -m tools.undo_build --from VERSION [--local DIR]`: fails with a plain message, changing nothing, when the live version is not `VERSION` or there is no target. It checks that every file the target's manifest names exists (templates with `{` and the glyph/sprite keys excepted). Then it marks the live build's own manifest `undone`, and writes `latest.json` = the target's manifest plus `paused` = now and its own fresh `previous`. `latest.json` is written last.
- `undo.yml`: `workflow_dispatch` with required input `from`, `concurrency` group `tiles`, `cancel-in-progress: false`, the R2 secrets, the input passed through `env:`, only `boto3` installed (the version from `requirements-tiles.txt`), title "Back to the previous map".

- [ ] Failing tests with `LocalClient`: three publishes then a fourth prunes the oldest only; undo from C → B live, `paused` set, C marked; undo again → A; publish D after an undo of C → `previous` is B, not C, and no `paused`; `--from` not live → exit non-zero and `latest.json` byte-identical; a missing file in the target → the same; the first publish over a pre-change bucket stores the old manifest; a basemap or route file used only by the oldest kept build survives, and is gone when that build is; the live build survives a prune even when it is older than three others.
- [ ] Implement; `python -m pytest -q`; dry-run the tool on a `--local` folder and put the output in the report.
- [ ] Commit "Tiles: keep three builds and a way back to the previous one".

### Task 5: Check before publishing

**Files:**
- Create: `tools/publish_check.py`, `tests/test_publish_check.py`
- Modify: `tools/build_tiles.py`, `.github/workflows/tiles.yml`, `day/store.py` (`export_stream`), `tools/fetch_day.py`, `docs/setup-r2.md`, tests of the export and of `fetch_day`

**Interfaces:**
- Produces: `publish_check.summarise(segstats: dict, studio: dict | None, descents: list, removed: frozenset[str] = frozenset()) -> Summary` with `resorts: dict[str, tuple[int, int]]` (segments, metres) and `descents: int`.
- Produces: `publish_check.compare(live: Summary, new: Summary) -> list[str]`: one plain sentence per broken rule, empty when fine.
- Produces: `publish_check.report(live, new) -> str`: a table with every resort's segments and km, live and new, and the change.
- The day server's export gains `"removed": [ids]`: archive tracks off the map (binned, or hidden) by name, and `day-<part id>` for parts that are hidden, binned or hidden by their owner. `fetch_day` validates it like `missing` (default `[]`) and writes `build/day/removed.json`; absent when there is no export.
- `build_tiles` gets `--accept-changes REASON` and `--removed PATH`; the workflow gets input `accept_changes` (string, description "Reason, when the map is meant to lose slopes"), passed through `env:`.

Rules:
- A resort comes from the segment's `studio.json` entry. Segments without one are grouped by place, `near 47.2, 11.4` (both rounded to 0.2 degrees).
- **Studio decisions first:** hidden segments count on both sides (their numbers are in the studio entry's `stats`), and descents whose file (without `.gpx`) is in `removed` are taken out of the live side: they do not count as descents, and a live segment whose every `d` was taken out does not count at all.
- Stop when a resort had segments and now has none; when its length falls by over 20 %; when descents fall by over 10 %. A resort's loss under 300 m is never a reason (one or two segments near a border change name between builds).
- Runs in `build_tiles` right after the stages, before anything is uploaded. Broken: print the report and the reasons, exit non-zero, change nothing in the bucket. With `--accept-changes`: print the reason and carry on. New files without segments, when live has them, count as every resort having none. Live files that cannot be read (404): warn and carry on; there is nothing to compare with, and a new build repairs it. The first publish into an empty bucket passes.
- The report always goes to the log, and to `$GITHUB_STEP_SUMMARY` when set.

- [ ] Failing tests for each rule, at the edges (exactly 20 % and 10 % pass), the 300 m floor, hidden on one side, removed tracks, no studio file, `--accept-changes`, and one through `build_tiles.main` with `--local` showing `latest.json` byte-identical and no new `v/` folder after a stop.
- [ ] Implement. Then compare the live build with itself and with a copy that lost one resort (live files are in `/tmp/claude-0/s/749250182045/scratchpad/live/`); put both reports in the task report.
- [ ] Commit "Tiles: stop a build that loses slopes before it goes live".

### Task 6: "Back to the previous map" in the Studio

**Files:**
- Create: `frontend/src/studio/MapBuild.tsx`, `frontend/src/studio/MapBuild.test.tsx`
- Modify: `day/builds.py`, `day/server.py`, `frontend/src/map/manifest.ts`, `frontend/src/studio/api.ts`, `frontend/src/studio/StudioApp.tsx`, `frontend/src/studio/ChangesView.tsx`, `frontend/src/components/OwnerTools.tsx` and its callers, `frontend/src/i18n.tsx`, `docs/setup-day.md`, their tests

**Interfaces:**
- Consumes: manifest `previous`, `paused` (contract above) and `undo.yml` (task 4).
- Produces: `Builds.undo(from_version: str)`: `BuildError(409, "already_running")` when the newest run of `tiles.yml` or of `undo.yml` is queued or running, else dispatches `undo.yml` with `{"from": from_version}`.
- Produces: `POST /day/studio/undo-map` `{"from": "<version>"}` for staff (owner and editor): 202; 400 `bad_request` unless it matches `^\d{8}-\d{4}-[0-9a-f]{4,40}$`; logged as action `undo_map`, kind `build`. `Builds.start` also refuses while an undo is queued or running.

Rules:
- On the Studio's resort list page, above the list: "Map from <local date and time>" and, when `previous` exists, the button "Back to the previous map" with a confirmation naming the time of the map it returns to (from the version's UTC stamp). After success: "The previous map comes back in a few minutes." and the button goes away. Errors: "A map update is running. Try again when it is done." and the existing no-token and GitHub texts.
- When `paused`: "Automatic updates are paused, because the map was put back. The owner starts them again with “Update the map now” in Account." The Account's Map update row shows "Automatic updates are paused. This button starts them again."
- `ChangesView` names the action "Put the previous map back"; it has no Undo button there.
- Readable and usable at 375 px.
- Check that a phone holding saved areas treats a version that goes *back* like any other change (compare with `!==`, not by order); fix it if not, with a test.

- [ ] Failing tests (server: roles, validation, running build, running undo, log; UI: no `previous` → no button, confirm text, each error, paused text), implement, all checks green.
- [ ] Commit "Studio: back to the previous map".

### Task 7: Partial slopes, and the names data (segmenting task 1)

**Files:**
- Create: `tools/clip_runs.py`, `tests/test_clip_runs.py`, `tools/europe_names.py`, `tests/test_europe_names.py`
- Modify: `tools/europe.py`, `tools/build_surface.py`, `tools/build_tiles.py`, `tests/test_europe.py`, `tests/test_build_tiles.py`, `tests/test_build_surface.py`

**The contract of `europe.pmtiles`** (goes into the docstring of `tools/europe.py`; the offline plan and build speed S9 rely on it):

| Layer | Zooms | One feature is | Properties |
|---|---|---|---|
| `eu_runs` | 9 to 14 | one untracked stretch of an official run | the whole run's `id`, `name`, `diff`, `area`, `avg`, `max`, `len`, `drop` |
| `eu_pieces` | 12 to 14 | about 100 m of an untracked stretch | `id`, `g` |
| `eu_covered` | 12 to 14 | about 100 m of a stretch a drawn segment covers; **not drawn** | the whole run's properties, `g`, `seg` (the segment's id) |
| `names` | runs 14, lifts 13 to 14 | a named run or lift, tracked or not; touching pieces with the same kind, name, difficulty and area are one line | `kind` (`run` or `lift`), `name` (name, else number), `diff` (runs), `id` (the first piece's) |

**Interfaces:**
- Produces: `clip_runs.Cover(features)` from the drawn segments' GeoJSON features, and `Cover.split(coords) -> list[Stretch]` with `Stretch(coords, seg: str | None)` in order along the run (`seg` None = untracked).
- Produces: `europe_names.name_features(runs, lifts) -> list[dict]` (GeoJSON features with a `tippecanoe` minzoom).
- `build_surface` also leaves `<out_dir>/drawn_segments.geojsonl` (the drawn segments, hidden ones left out; build-only, never published).
- `build_europe(out_dir, segments: Path | None = None, dem=None)`: `points_csv`, `COVER`, `uncovered_runs` and what only they used go away.

Rules:
- The `europe` stage and the sun and shading stages that need it run after `surface`. With no drawn-segments file every run is kept whole.
- Covered: the line is inside a drawn segment, or beside one: a stretch that stays within 25 m of a segment for 40 m or more. A line that only meets a segment's edge is covered from the edge on, not 25 m before it.
- An untracked stretch under 30 m (first 60 m, tuned on the archive) counts as covered, by the neighbouring segment (the longer neighbour's id). A run with no covered stretch at all is never touched, however short.
- Each untracked stretch reaches 15 m into the segment it meets, so there is no visible break; `eu_covered` keeps the exact stretch.
- `avg`, `max`, `len`, `drop` always come from the whole run. Pieces keep the grade computed on the whole run.
- `areas.json`, the sun stage and the shading stage use every run whole, tracked or not: write `eu_all_runs.geojsonl` (the old `eu_runs.geojsonl` format) for them. Sun data and shading then no longer depend on the tracks.
- "A run excluded in the studio stays gone" needs nothing here: the Studio excludes recordings, not official runs.
- Lifts for `names` come from the lift stream `build_europe` already reads, with every operating named line in Europe (also without a ski area); the route files keep today's selection.
- The app needs no change: `eu_runs`, `eu_pieces` and the tap layer keep their names and properties.

- [ ] Failing tests on synthetic squares and lines: a run half inside; a run crossing a segment at 90 degrees (dashes on both sides, 15 m overlap each); a run beside a segment at 15 m (covered) and at 40 m (not); a gap of 25 m (covered), 35 m, 50 m and 70 m (dashed); two segments one after another (two `seg` ids); a run that starts inside; a 40 m run with no segment; a hidden segment (its stretch is dashed); the whole-run numbers on a clipped stretch; names merged across touching pieces and not across different difficulties; number instead of name; lift minzoom.
- [ ] Implement; `python -m pytest -q`.
- [ ] Measure on the real tracks with a local build (see "Running the smoke test locally" in `docs/HANDOFF.md`; renderer at `/tmp/rtarget/release/ski_renderer`, work and site folders under the scratchpad): km of official run line that is neither covered nor dashed (target under 5, from 106), and km of dashes running inside or beside a segment (target under 10, from 247), both only within the tracked areas. Report both, the size of `europe.pmtiles` against 67.6 MB and the stage's time. If a target is missed, say why with an example place.
- [ ] Commit "Europe: dashes where a slope is not tracked, and names for the map".

### Task 8: Turning the map, and the compass

**Files:**
- Create: `frontend/src/components/CompassButton.tsx`, `frontend/src/components/CompassButton.test.tsx`, `frontend/src/map/bearing.ts`, `frontend/src/map/bearing.test.ts`
- Modify: `frontend/src/components/MapView.tsx`, `frontend/src/components/SkiMap.tsx`, `frontend/src/components/RouteSheet.tsx`, `frontend/src/day/preview.ts`, `frontend/src/components/LocateControl.tsx` only if needed, `frontend/src/ui/icons.tsx`, `frontend/src/i18n.tsx`, `frontend/e2e/smoke.mjs`

**Interfaces:**
- Produces: `bearing.turned(bearing: number): boolean` (more than 0.5 degrees off north), `bearing.fitOptions<T extends object>(map, options: T): T & {bearing: number}` (the map's current bearing), `CompassButton({map})`.

Rules:
- Phone: twist with two fingers, MapLibre's own threshold. Laptop: right-drag or Ctrl-drag. No tilt: `maxPitch: 0`, `pitchWithRotate: false`, two-finger pitch off. The keyboard's rotate keys may stay; pitch must not.
- A right-click still drops a pin; a right-drag or Ctrl-drag that turned the map does not. Twisting never drops a pin.
- The compass button is under the location button (44 px on phones, in the map-controls column; from 640 px just below the toolbar's location button, not covering the status line) and shows only while the map is turned. Its needle points north. A tap eases to north, at once with reduced motion, and does not end "follow my position". Labels: en "North up", hu "Észak felül".
- Every camera move by the app keeps the rotation: `fitBounds` in `RouteSheet` and `day/preview.ts` get the current bearing; check `flyTo`, `easeTo`, `jumpTo` and the geolocate control's own fit.
- The location cone is right on a turned map. The route follow and the pins must not tilt or turn wrongly.
- Not remembered and not in shared links. The Studio map stays north up (`StudioMap.tsx` unchanged).

- [ ] Failing tests (pure functions; the button hidden at 0 and shown at 30; reduced motion; the map options; fit calls carry the bearing), implement, all checks green.
- [ ] Add a smoke step `rotate` (`--only rotate`), at 390 and 1280 px: turn the map (two-finger twist on the phone through CDP touches, right-drag on the laptop), check the compass shows, no pin was dropped, a search or fit keeps the bearing, a tap brings north back and hides it. Run it against a local site and take screenshots at both sizes.
- [ ] Commit "Map: turn it with two fingers, and a compass to turn it back".

### Task 9: E0, the draft test set (controller, in this session)

**Files:**
- Create: `experiments/segments/e0/` (scripts, `places.json`, `README.md`)

About 40 junctions in 4 resorts, about 30 look-alikes (bends, wide carving, parallel lines) and 20 archive days with lift / ski / rise marked, as in the spec's E0. Hochkar is a tuning resort. Two resorts tune, two are kept back. Shown to the owner as a phone page: one place at a time, big Yes / No / Not sure, answers kept between visits and readable by the next session. Only tracks that are already public on the map; never the owner's GPX. Fifteen places are marked for a second person.
