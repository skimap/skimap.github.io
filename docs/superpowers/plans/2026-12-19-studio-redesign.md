# Studio Redesign (tool rail, bulk triage) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the editor clear 300+ unsorted GPX files per resort without scrolling, with every tool and action always on screen, as in Photoshop.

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
  - filter chips: Unsorted (default), Reported, Warnings, Approved, All
  - a search box (file name, date)
  - virtualised: only rows on screen are rendered
- **Shortcuts:** V select, T trim, X cut, S section, A approve, B bin, H hide run, O official, Z undo, J/K next/previous, Esc clears the selection. Each icon's tooltip shows its key. The mouse still does everything.
- **Extra:** editor and owner accounts have no upload limits (per account and per IP).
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
5. **Queue at the end of the list**: after acting on the last file, nothing opens. The panel says the filtered list is empty, with a link to "All".

---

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
  - `filterRows(rows, filter: 'new'|'reported'|'warnings'|'approved'|'all', query: string): Row[]`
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

### Task 5: Docs and copy pass

**Files:**
- `docs/setup-day.md` §11: a short "Working through a big pile" with the shortcuts table
- `docs/SETUP-TODO.md`
- Check that every new string in `frontend/src/i18n.tsx` has en and hu

- [ ] **Step 1: Write the failing test.** An i18n test that every `studio.*` key has both languages, if one doesn't exist yet. Run it.
- [ ] **Step 2: Write the docs.**
- [ ] **Step 3: Commit.**
