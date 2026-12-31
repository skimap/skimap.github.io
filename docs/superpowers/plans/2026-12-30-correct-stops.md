# Correcting a Wrong Stop Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** A person can say what a stop of their own ski day really was.

**Architecture:** The day server gives each stop its start and place and keeps corrections beside the estimate. The card lists single stops, marks the tapped one on the map and sends the correction.

**Spec:** [2026-12-30-correct-stops-design.md](../specs/2026-12-30-correct-stops-design.md)

## Global Constraints

- Texts in Hungarian and English in `frontend/src/i18n.tsx`; touch targets of 44 px; 375 px wide first.
- Only the account of the day; nothing in the export, the list of days or the picture.

## Review Focus

- The rules change and split or merge a corrected stop (task 1).
- Another person, an owner, a made-up `at` or `kind`, a recording that is gone (task 1).
- The connection drops while saving: the old choice comes back with a message (task 2).
- Another day is opened while a correction is being saved (task 2).
- An older day server: no times, no choices, no crash (task 2).

### Task 1: The day server

**Files:** modify `day/stops.py`, `day/store.py`, `day/server.py`; tests `tests/test_day_stops.py`, `tests/test_day_server.py`.

**Produces:** `KINDS`; `corrected(stops, fixes) -> stops`; `Store.kept_stops(id, account)`, `Store.find_stops(id)` with corrections, `Store.correct_stop(id, account, at, kind) -> stops`; the POST route.

### Task 2: The card

**Files:** modify `frontend/src/day/client.ts` (`DayStop.at/p/was`, `correctStop(id, at, kind, token)`), `day/stops.ts` (`withKind(stops, at, kind)`, `kindLabel`, `useDayStops` with `correct`), `components/DayStops.tsx`, `ShownDaySheet.tsx`, `i18n.tsx`; tests `day/stops.test.ts`, `components/DayStops.dom.test.tsx`.

### Task 3: The mark on the map and the clock

**Files:** create `frontend/src/components/useStopMark.ts` and its test; modify `resort/weather.ts` (`zoneAt`), `index.css`, `SkiMap.tsx`.

### Task 4: Privacy page and browser test

**Files:** modify `frontend/public/adatvedelem/index.html` (both languages), the day part of `frontend/e2e/smoke.mjs`.
