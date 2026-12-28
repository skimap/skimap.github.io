# Approve and Official as two marks: plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Official is a mark of its own that can be taken back, and the Studio shows the date of a ski day.

**Architecture:** `tracks.official` holds the mark, `parts.official` / `tracks.checked` stay the approval. The app reads `official` from the row and gets one more batch action.

**Tech Stack:** Python and sqlite (day/), React and TypeScript (frontend/src/studio).

**Spec:** docs/superpowers/specs/2026-12-28-official-mark-design.md

## Global Constraints

- Every text in Hungarian and English in `frontend/src/i18n.tsx`. The server first, then the site.
- The date of a skier's day never leaves the staff routes.

## Review Focus

- A database from before the column: opens, no file is official, approvals stay.
- Approve, then Official, then Undo of the approval in the list of changes: refused; an old log row never leaves an official file unapproved.
- Unofficial on a hidden day: it stays hidden.
- "Mark as checked" on a report: approved, not official.
- An older server without `official` in its rows: Unofficial is off, nothing crashes.

### Task 1: the server (`day/store.py`, `day/tracks.py`, `tests/test_day_studio.py`)
- [x] Tests: the review focus above, `unofficial` on one and many with Undo, `track_row(id)["official"]`, `track_row(day)["date"] == uploads.date`, the export has no date.
- [x] Column `tracks.official integer not null default 0` (schema and upgrade); `"unofficial"` in `BATCH_ACTIONS`; `"accept"` in `TRACK_ACTIONS` and `admin_action`; `official` in `FIELD_COLS`, `ROW_SQL`, `admin_view` and `_track_state`.

### Task 2: the Studio (`ActionBar`, `shortcuts`, `api`, `listModel`, `trackTools`, `TrackPanel`, `ResortView`, `ChangesView`, `i18n`)
- [x] Tests: `applies('official' | 'unofficial', row)`, key U, the Official filter, `reportActions` gives `accept`, the panel shows the date and the mark.
- [x] Build it; the open file's panel shows `{date} · {state}`.

### Task 3: finish
- [x] Privacy notice (both languages) and docs/setup-day.md.
- [x] All checks of the handoff, the Studio in a browser against a local server, pull request.
