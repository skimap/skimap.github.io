# Studio Redesign (tool rail, bulk triage) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the editor clear 300+ unsorted GPX files per resort without scrolling, with every tool and action always on screen (as in Photoshop) and a video-editor timeline for removing GPS jumps. Also: fix the upload privacy trim that erased half the skiing at small resorts; keep OpenSkiMap slopes that no track covers, even inside tracked resorts; remove upload limits for staff.

**Architecture:** The server gains one batch action route (one log row, one Undo for the whole batch) and a per-track `warnings` list. The studio's resort page becomes a fixed four-zone layout:
- a left tool rail
- a top action bar for the current selection
- the map in the center
- a right list panel, grouped and filtered, with only the visible rows rendered

Single-key shortcuts drive both the rail and the bar.

**Tech Stack:** Python stdlib + sqlite (`day/`), React 18 + TS + Tailwind + MapLibre (`frontend/src/studio/`), vitest, pytest.

**Spec:** this file's "Design" section (owner's answers of 2026-12-19). No separate spec file.

## Design (owner's answers)

- **Problem:** some resorts have over 300 "unsorted" (New) files. Scrolling the list, then scrolling again for the trim/cut tools and the approve buttons, is unmanageable.
- **Triage:**
  - bulk selection: click, shift-click range, ctrl/cmd toggle, "select all filtered"; Approve / Bin / Hide act on the whole selection at once
  - a quick queue: after Approve or Bin on one file, the next file in the filtered list opens by itself
  - optional auto-approve, as a button and never automatic: "Approve clean files" first lists the files that qualify and their count; he confirms; one Undo reverts the batch
- **Layout:**
  - left: icon tool rail with Select, Trim, Cut and Section
  - top: action bar with Approve, Bin, Hide run, Official, Undo, Previous/Next and "Approve clean files"; buttons are disabled when they don't apply to the selection
  - center: the map
  - right: the list panel
  - The tool rail and action bar never scroll away.
- **List:**
  - collapsible groups by season, then by day
  - filter chips: Unsorted (default), Reported, Warnings, Approved, Official, All
  - a search box (file name, date)
  - virtualised: only rows on screen are rendered
- **Shortcuts:** V select, T trim, X cut, S section, A approve, B bin, H hide run, O official, Z undo, J/K next/previous, N next GPS jump, Delete cut the selected range, Esc clears the selection. Each icon's tooltip shows its key. The mouse still does everything.
- **Extra:** editor and owner accounts have no upload limits (per account and per IP).
- **Official (archive) tracks:** full editing. Every tool and action works on them exactly as on visitor days: trim, cut, hide single runs, exclude the whole file, change date/resort. The original file is always kept. Every change is logged and undoable. The list gets an "Official" filter chip.
- **Map click selects a track:** clicking a track line (or a slope section's line) selects its track.
  - One track under the cursor: it is selected.
  - Several: a small pick list (date, file) appears; hovering an entry highlights it on the map; clicking again at the same spot cycles to the next.
  - This is how he finds a GPS jump by eye.
- **The selected track is outlined, not recoloured.** Today `studio-focus` (`frontend/src/studio/StudioMap.tsx:23-25`) paints the whole track solid amber. Instead:
  - a wide amber outline (#ffb000) underneath
  - the track itself on top in its own colours: steepness shades from the legend for descents, the dashed grey lift style for lifts and climbs, the same colours as the public map
  - a part the edits remove keeps a red outline (#b3261e) with its inner line greyed, so he still sees what goes
- **OpenSkiMap slopes stay where no one has tracks.** Today `tools/europe.py` `outside_tracks` drops every OpenSkiMap run whose middle vertex lies in a zoom-12 tile (about 10 × 6 km) holding any track. One uploaded day therefore wipes the estimated slopes of the whole resort around it. New rule, per run:
  - A run is left out only when measured descent points cover it: at least 60% of its length, sampled every 20 m, lies within 25 m of a point in the build's `points.csv`.
  - Every other run keeps its dashed estimate line, even inside a resort with tracks.
- **Timeline (video-editor style):** a strip under the map showing the selected track over time, coloured by speed, with GPS jumps marked red.
  - Drag the in/out handles to trim; drag-select a range and press Delete to cut.
  - Scrubbing moves a dot on the map.
  - N jumps to the next jump; each red marker has a one-click "Cut this jump".
  - Trim and cut in the tool rail work through this timeline.
- **Upload privacy trim (a bug found 2026-12-19):** `clean_day` erases every point within 300 m of the day's start/end, anywhere on the track. At Mátraszentistván that removes about half of each day's skiing: 18.9 km down to 9.6 km on 2023-03-12. New rule:
  - The radius erase applies only to a day end that lies outside every resort (no resort within `RESORT_KM`, as `day/resorts.py` `guess_resort` decides).
  - An end inside a resort gets only the along-track 300 m cut.
  - Every stored upload is re-cleaned from its original, edited or not (owner, 2026-12-19: "I need all recleaned"). The editor's work carries over by time; see Task 0.
- **Non-goals:** a phone layout for the studio (it stays laptop-first); new map styles; changing what Approve, Bin and Hide do to a single track.

## Global Constraints

- Every user-facing string goes in en and hu in `frontend/src/i18n.tsx`. Copy is plain and never names how the app works inside.
- Approve, Bin, Hide and Official on many tracks are ONE server call and ONE log row. Undo of that row reverts every track in it, or refuses with 409 `changed_since` and changes nothing if any track changed since.
- A batch holds at most 500 ids; more → 400 `too_many`.
- No new npm or pip dependencies.
- The studio is laptop-first. The layout must still work at 1280×720 without page scrolling: only the list panel scrolls inside itself.
- "Clean" means a track with no warnings, no open report, not edited, and in state New.

## Review Focus

1. **A batch where some ids fail**: some ids are binned, unknown or changed meanwhile. Expect the others to apply, one log row naming only the applied ids, and a per-id result list the UI summarises ("298 approved, 2 skipped").
2. **Undo of a batch after one of its tracks was edited**: expect 409 `changed_since` and nothing changed.
3. **Shortcuts while typing**: a key pressed in the search box, run name or any input must not fire a tool.
4. **A selection that the filter hides**: after "select all filtered" and a filter change, the action acts only on what is still both selected and visible. The bar's count says so.
6. **A re-cleaned upload the editor already touched**: it is re-cleaned too. Its checked state, bin/map state, date and resort stay as they are. Part flags and trims/cuts carry over by time, and anything that cannot be carried over is listed. The run can be reverted.
7. **The browser preview and the server disagree**: `frontend/src/day/clean.ts` must apply the same new rule as `day/clean.py`, proven by the shared fixture tests both already use.
5. **Queue at the end of the list**: after acting on the last file, nothing opens. The panel says the filtered list is empty, with a link to "All".

---

### Task 0: Upload privacy trim keeps skiing inside resorts, and re-cleans stored days

**Files:**
- Modify: `day/clean.py` (step 3b plus its docstring), `frontend/src/day/clean.ts` (same rule), and their shared fixtures
- Create: `day/reclean.py`, run with `python -m day.reclean [--dry-run]`
- Modify: `docs/setup-day.md` (how to run it on the VM)
- Tests: `tests/test_day_clean.py`, `frontend/src/day/clean.test.ts`, `tests/test_day_reclean.py`

**Interfaces:**
- `clean_day(segments, resorts=None)`. `resorts` is the list `day/resorts.py` `load_resorts()` returns. An end is "inside" when `guess_resort([end], resorts)` is not None. With `resorts=None`, every end counts as outside, so today's behaviour holds.
- The server passes its loaded resorts. The app passes the resort list it already loads.
- `day/reclean.py` re-runs `clean_day` on EVERY upload that still has its original (`originals/<id>.gpx.gz`), bin included, and replaces its parts. What stays and what carries over:
  - **Upload-level state stays:** checked, bin/map state, date, resort, reports on the day.
  - **Part flags (hidden, official) carry over by time.** A new part takes the flags of the old part it overlaps most in time (absolute times = the upload's start + each part's seconds). A new part that overlaps no old part gets the defaults.
  - **Reports on a run carry over the same way.** A descent report moves to the new part with the most time overlap. With no overlap, it stays on the day and is listed.
  - **Trims and cuts carry over by time.** Each edit index becomes the time of that point, then the index of the nearest point of the new pieces. An edit that no longer lands inside the track is dropped and listed.
  - **The old rows are kept, so the run can be reverted.** Before replacing anything, the old `parts` rows and `tracks.edits` go into a table `reclean_backup(run, upload, parts_json, edits_json)`. `python -m day.reclean --revert <run>` restores them.
  - **Logging:** one log row `reclean` with the run id and counts (re-cleaned, flags carried, edits carried, items listed). It prints the list of things it could not carry over.
  - `--dry-run` prints the same numbers and changes nothing.
  - It is idempotent: a second run with the same rule changes nothing.

- [ ] **Step 1: Write the failing tests.**
  - `test_a_day_that_starts_and_ends_at_a_resort_base_keeps_its_base_runs`: a synthetic day that starts and ends at a resort centre and has runs passing within 300 m of the base. With resorts, the runs are kept; without, today's result.
  - `test_an_end_outside_every_resort_is_still_erased_by_radius`.
  - The same two in `clean.test.ts`.
  - `test_reclean_restores_runs_on_an_untouched_upload`
  - `test_reclean_carries_hidden_and_official_flags_by_time_overlap`
  - `test_reclean_carries_trims_and_cuts_by_time_and_lists_what_it_drops`
  - `test_reclean_moves_a_run_report_to_the_overlapping_new_part`
  - `test_reclean_keeps_checked_state_bin_date_and_resort`
  - `test_reclean_revert_restores_the_old_parts_and_edits_exactly`
  - `test_reclean_dry_run_changes_nothing`
  - `test_reclean_twice_is_a_no_op`
- [ ] **Step 2: Run them.** Command: `python -m pytest -q tests/test_day_clean.py tests/test_day_reclean.py`, plus the vitest file. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Check.** The whole pytest and vitest suites are green (except the 2 known failures). Real-data check: run the three Mátra files (`tracks/raw/all/2023-03-12.gpx`, `2023-01-01b.gpx`, `2022-12-28c.gpx`) through `clean_day` with `load_resorts()`. Their kept length must be close to the untrimmed numbers (about 18.9, 17.5 and 13.8 km, less the first and last 300 m).
- [ ] **Step 5: Commit.**

### Task 1: Server: batch actions, warnings, no upload limits for staff

**Files:**
- `day/tracks.py`: batch action; warnings in the resort listing
- `day/studio.py`: Undo of a batch row
- `day/server.py`: route
- `day/store.py`: limits
- Tests: `tests/test_day_studio.py`, `tests/test_day_store.py`, `tests/test_day_server.py`

**Interfaces:**
- Produces `POST /day/studio/tracks`:
  - request body: `{"ids": [str], "action": "accept"|"bin"|"hide"|"official", "body": {}}`
  - response 200: `{"results": [{"id": str, "ok": bool, "error": str|null}], "log": int|null}`
  - errors: 400 `too_many` (more than 500 ids), 400 `bad_action`, 403 for non-staff
- Produces `warnings: list[str]` on each track row of `GET /day/studio/resort`. Values come from the track's points:
  - `"jump"`: any step faster than 55 m/s
  - `"fast"`: the 95th-percentile speed of the track is over 25 m/s (road or car)
  - `"outside"`: more than 20% of points are over 2 km outside the resort's bbox
  - Compute once and cache in a new nullable column `tracks.warn` (JSON), filled on first listing.
- `Store.track_actions(account, ids, action, body)` is the batch form of `track_action`. It reuses its per-id logic inside one transaction and writes one log row with action `batch:<action>` and the applied ids.

- [ ] **Step 1: Write the failing tests.**
  - `test_batch_accept_applies_all_and_logs_one_row`
  - `test_batch_skips_binned_and_unknown_ids_and_reports_them`
  - `test_batch_over_500_ids_is_refused`
  - `test_undo_of_a_batch_reverts_every_track`
  - `test_undo_of_a_batch_refuses_when_one_track_changed`
  - `test_track_rows_carry_warnings_jump_fast_outside`
  - `test_staff_uploads_skip_account_and_ip_limits`: an editor and an owner can upload past `UPLOADS_PER_ACCOUNT` and `UPLOADS_PER_IP`; a visitor still gets 429 `upload_limit`
- [ ] **Step 2: Run them.** Command: `python -m pytest -q tests/test_day_studio.py tests/test_day_store.py tests/test_day_server.py`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
  - `_upload_limits_hit` returns False for owners and editors.
  - Add `track_actions`, the batch Undo branch in `day/studio.py`, the route, and the `warn` column (migration as the store already does for added columns).
- [ ] **Step 4: Run the whole suite.** Command: `python -m pytest -q`. Expected: all pass except the 2 known "Exec format error" tests.
- [ ] **Step 5: Commit.**

### Task 2: List panel: groups, filter chips, search, multi-select, virtual rows

**Files:**
- Create: `frontend/src/studio/TrackList.tsx`
- Create: `frontend/src/studio/listModel.ts` (pure logic)
- Tests: `listModel.test.ts`, `TrackList.test.tsx`

**Interfaces:**
- `listModel.ts`:
  - `filterRows(rows, filter: 'new'|'reported'|'warnings'|'approved'|'official'|'all', query: string): Row[]`
  - `groupRows(rows): Group[]`, where `Group = {key, label, rows, collapsed}`, grouping season → day
  - `selectRange(order: string[], anchor: string, target: string, prev: Set<string>, mode: 'replace'|'add'|'toggle'): Set<string>`
  - `windowRows(flat: Item[], scrollTop, viewportH, rowH = 32, overscan = 10): {start, end, padTop, padBottom}`
- `TrackList` props:
  - `{rows, filter, query, selected, current, onFilter, onQuery, onSelect(ids: Set<string>, current: string|null)}`
  - It renders chips with counts, the search box, collapsible group headers, and only the windowed rows.

- [ ] **Step 1: Write the failing tests.**
  - filter counts per chip
  - search matches the file name and the date
  - groups ordered newest season first
  - shift-click selects the range in visible order
  - ctrl-click toggles one row
  - "select all filtered" selects only the visible rows
  - `windowRows` renders at most viewport/32 + 20 rows for 1,000 rows
- [ ] **Step 2: Run them.** Command: `./node_modules/.bin/vitest run src/studio/listModel.test.ts src/studio/TrackList.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.** Use a fixed row height of 32 px. No new dependency.
- [ ] **Step 4: Run.** The new tests PASS.
- [ ] **Step 5: Commit.**

### Task 3: Fixed layout: tool rail, action bar, shortcuts

**Files:**
- Create: `frontend/src/studio/ToolRail.tsx`
- Create: `frontend/src/studio/ActionBar.tsx`
- Create: `frontend/src/studio/shortcuts.ts`
- Modify: `ResortView.tsx` (the four-zone grid; mount TrackList)
- Modify: `TrackPanel.tsx` and `SegmentPanel.tsx`. Their tool controls move into the rail plus a slim "tool options" strip under the action bar (e.g. Cut shows "Cut out this stretch" and Cancel). Their action buttons move into the ActionBar.
- Tests: `shortcuts.test.ts`, `ToolRail.test.tsx`, `ActionBar.test.tsx`

**Interfaces:**
- Consumes TrackList (Task 2) and the batch route (Task 1) via a new `api.ts` `studioBatch(token, ids, action)`.
- `shortcuts.ts`:
  - `keyAction(e: {key, target, metaKey, ctrlKey, altKey}): Action | null`
  - `Action = 'tool:select'|'tool:trim'|'tool:cut'|'tool:section'|'approve'|'bin'|'hide'|'official'|'undo'|'next'|'prev'|'clear'`
  - It returns null when `target` is an input, textarea, select or contentEditable, or when a modifier other than Shift is held.
- `ActionBar` props: `{selection: string[], current: Row|null, busy, onAction(a: Action)}`. It shows the selection count, and disables an action that applies to none of the selection.

- [ ] **Step 1: Write the failing tests.**
  - every key maps as in the Design
  - keys typed in an input are ignored
  - the ActionBar disables Approve when the selection is all approved
  - the count text says "3 selected"
  - the rail marks the active tool
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The layout is a CSS grid filling the viewport (`h-screen`); only the TrackList scrolls.
  - Approve, Bin, Hide and Official on more than one id call `studioBatch`. On one id they call the existing single action.
  - After a batch, show "N approved, M skipped" and refresh the list.
- [ ] **Step 4: Check.** Run the whole vitest suite and tsc. Both clean.
- [ ] **Step 5: Commit.**

### Task 4: Quick queue and "Approve clean files"

**Files:**
- Modify: `ResortView.tsx` and `ActionBar.tsx`
- Create: `frontend/src/studio/CleanDialog.tsx`
- Tests: `queue.test.ts` (pure `nextAfter(order, current): string|null`), `CleanDialog.test.tsx`

**Interfaces:**
- `cleanRows(rows): Row[]` in `listModel.ts`: state New, no warnings, no open report, not edited.

- [ ] **Step 1: Write the failing tests.**
  - `nextAfter` returns the next visible row, or null at the end
  - `cleanRows` excludes each disqualifier
  - the dialog shows the count and the first 20 file names, with a confirm and a cancel button
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - After a single Approve or Bin, open `nextAfter`.
  - At the end, show "Nothing left in this list" with a link to the All filter.
  - Confirming the dialog sends one batch accept. The toast offers Undo, which uses that batch's log row.
- [ ] **Step 4: Check.** Run the whole vitest suite and tsc. Both clean.
- [ ] **Step 5: Commit.**

### Task 5: Map click selects a track, with a pick list on overlap

**Files:**
- Modify: `frontend/src/studio/StudioMap.tsx`
- Create: `frontend/src/studio/pickTracks.ts`
- Tests: `pickTracks.test.ts`

**Interfaces:**
- `pickAt(features: {id: string}[], last: {x, y, index} | null, x, y): {ids: string[], index: number}`. It returns the distinct track ids under the click in draw order. A click within 4 px of the last click advances `index` (cycling).
- `StudioMap` queries the rendered track layers in a 6 px box, calls `onPick(ids, index)`, and ResortView selects `ids[index]`. When `ids.length > 1`, a small pick list shows date and file; hovering an entry highlights it.

- [ ] **Step 1: Failing tests.** Distinct ids in order; cycling on a repeated click; a lone id gives no list.
- [ ] **Step 2: Implement** and run vitest and tsc.
- [ ] **Step 3: Commit.**

### Task 5b: Selected track outlined in its own colours

**Files:**
- Modify: `frontend/src/studio/StudioMap.tsx` (split `studio-focus` into `studio-focus-outline` below and `studio-focus-line` above)
- Modify: `frontend/src/studio/timelineModel.ts` (shared with Task 6)
- Tests: `StudioMap.test.ts`, `timelineModel.test.ts`

**Interfaces:**
- `classes(points): number[]` gives a class per point, the same as the renderer (`ski_renderer/src/main.rs` `classify` without the lift database):
  - 0..7 from the 30 m window gradient against the legend's limits
  - 8 for climbing (gradient above the renderer's `UPHILL_GRADIENT`)
  - Implausible points keep the previous class.
- `focusFeatures(points, removed: [number, number][]): FeatureCollection`. It returns one LineString per run of equal class, with `c` and `removed` properties.
- Paint:
  - `studio-focus-line`: colour = `['match', c, 0..7 → PISTE_COLORS, LIFT_COLOR]`, dashed where `c == 8`, width 4; a removed run is grey
  - `studio-focus-outline`: width 10, colour #ffb000, or #b3261e where removed

- [ ] **Step 1: Failing tests.**
  - a synthetic steep then flat then climbing track gives the right classes
  - the focus layers are outline then line, both above every map layer
  - no paint property makes the line one solid colour
- [ ] **Step 2: Implement** and run vitest and tsc.
- [ ] **Step 3: Commit.**

### Task 6: Timeline editor

**Files:**
- Create: `frontend/src/studio/Timeline.tsx`
- Create: `frontend/src/studio/timelineModel.ts`
- Modify: `ResortView.tsx` (mount under the map); `ToolRail`/`shortcuts` (N = next jump; Delete = cut the selected range)
- Tests: `timelineModel.test.ts`, `Timeline.test.tsx`

**Interfaces:**
- `speeds(points): number[]` gives m/s per point. Untimed archive points use distance per index step, and the lane is then labelled "no times".
- `jumps(points): {from: number, to: number}[]` uses the same 55 m/s rule as the server's `"jump"` warning.
- `xToIndex(x, width, n)` and `indexToX(i, width, n)`.
- `Timeline` props: `{points, draft: {start, end, cutFrom, cutTo}, onDraft(d), onScrub(i|null), onCutJump(j)}`. It draws one lane coloured by speed, red jump markers, in/out handles and the selected range.
- Trim and Cut go through the existing draft and `cutDraftEdits`, so saving works as today.

- [ ] **Step 1: Failing tests.**
  - `jumps` finds a synthetic 300 m one-second hop
  - `xToIndex` and `indexToX` round-trip
  - dragging a handle clamps it inside the track
  - "Cut this jump" sets `cutFrom` and `cutTo` to the jump's points
- [ ] **Step 2: Implement** and run vitest and tsc.
- [ ] **Step 3: Commit.**

### Task 6b: Keep OpenSkiMap runs that no track covers

**Files:**
- Modify: `tools/europe.py` (`outside_tracks` → `uncovered_runs`)
- Modify: `tools/build_tiles.py`. It passes the built `points.csv` (already written by `build_vectors`) instead of the heat footprint. The hillshade `skip=detail` stays as it is.
- Tests: `tests/test_europe.py`

**Interfaces:**
- `uncovered_runs(runs, points_csv: Path | None, cover: float = 0.6, radius_m: float = 25.0, step_m: float = 20.0) -> list`.
  - It reads the descent points into a grid index with ~25 m cells, samples each run every `step_m`, and drops the run only when at least `cover` of its samples have a point within `radius_m`.
  - With no `points_csv`, it keeps every run.
- Values go in `tiles.toml` (`[europe] cover = 0.6`, `cover_radius_m = 25`) if the config already has a `[europe]` table; otherwise they are constants in `tools/europe.py`.

- [ ] **Step 1: Failing tests.**
  - `test_a_run_with_no_track_near_it_is_kept_inside_a_tracked_resort`: two runs in one zoom-12 tile, tracks along one only; the other is kept.
  - `test_a_run_mostly_covered_by_tracks_is_left_out`.
  - `test_a_run_touched_by_a_track_at_one_end_is_kept`: 20% coverage.
  - `test_without_points_every_run_is_kept`.
- [ ] **Step 2: Run them.** Command: `python -m pytest -q tests/test_europe.py`. Expected: FAIL.
- [ ] **Step 3: Implement.** Pure Python, no new dependency; one pass over the points builds the grid.
- [ ] **Step 4: Run the whole pytest suite.** Real-data check: with `points.csv` from the 30 Mátra archive tracks, the Mátraszentistván runs that have tracks are left out, and any run with no track nearby (if OpenSkiMap has one) is kept.
- [ ] **Step 5: Commit.**

### Task 7: Docs and copy pass

**Files:**
- `docs/setup-day.md` §11: a short "Working through a big pile" section with the shortcuts table, the timeline, map picking, and running `python -m day.reclean` once after deploying
- `docs/SETUP-TODO.md`
- Check that every new string in `frontend/src/i18n.tsx` has en and hu

- [ ] **Step 1: Write the failing test.** An i18n test that every `studio.*` key has both languages, if one doesn't exist yet. Run it.
- [ ] **Step 2: Write the docs.**
- [ ] **Step 3: Commit.**
