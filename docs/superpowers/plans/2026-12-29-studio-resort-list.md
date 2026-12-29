# Studio overhaul, step 2, the resort list: plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The first page of the Studio says what waits and where, and one press starts the work.

**Architecture:** `ResortList.tsx` keeps the joining, splitting and searching of the rows as pure functions and draws the list. `HomeView.tsx` is the page around it: the map, the panel (a sheet on a phone) and the tabs. `HomeMap.tsx` draws the resorts on the map. `StudioApp` feeds them.

**Tech Stack:** React, TypeScript, Tailwind tokens, MapLibre (frontend/src/studio).

**Spec:** docs/superpowers/specs/2026-12-29-studio-overhaul-design.md

## Global Constraints

- Every text in Hungarian and English in `frontend/src/i18n.tsx`. Touch targets of 44 px on phones. Colours from the tokens.
- The server does not change.

## Review Focus

- The headline counts things to do, not files: one file can be both new and reported.
- A resort whose only work is a report does not open on an empty list.
- Without the list of places (an older map, no connection) the page works with no dots.
- A tap on a found resort must not miss because the sheet moved.

### Task 1: the list
- [x] `resortRows` counts reported slope sections as waiting; `splitRows` parts waiting from the rest; `placesOf` gives the points for the map.
- [x] `ResortListView`: headline, Start, search, waiting rows with their count, the rest folded and open while searching.

### Task 2: the page
- [x] `HomeMap`, `HomeView` with the tabs To do, History (map version and recent changes as they are, until step 4) and Bin, sign-out in a menu.
- [x] `ResortView` opens on the first filter that has something, and on its first file after Start.

### Task 3: finish
- [x] All checks of the handoff, phone and laptop, light and dark in a browser, pull request.
