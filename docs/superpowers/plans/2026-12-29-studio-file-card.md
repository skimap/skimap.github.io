# Studio overhaul, step 1, the file card: plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Everything done to a file or a slope section happens in one card at the bottom of the map.

**Architecture:** `ResortView` keeps the state and the server calls. The cards are plain components fed by it. What a drag means and what the lane draws are pure functions in `timelineModel`.

**Tech Stack:** React, TypeScript, Tailwind tokens, MapLibre (frontend/src/studio).

**Spec:** docs/superpowers/specs/2026-12-29-studio-overhaul-design.md

## Global Constraints

- Every text in Hungarian and English in `frontend/src/i18n.tsx`. Touch targets of 44 px on phones. Colours from the tokens, so dark mode follows.
- No change to what the server is sent for a trim, a cut or an action.

## Review Focus

- A tap on the timeline or a drag of a pixel or two saves nothing and marks nothing.
- A trim that fails puts the handles back. A part marked for cutting survives a trim.
- Ticking a file on a phone does not hide the list.
- The mark goes off with one press for several files only when all of them have it.
- No raw id as a title.

### Task 1: pure parts
- [ ] `fileActions.ts`: `applies`, `callFor`, `targetsOf` (moved), `showSteps`. `fileName`, `shortDate` in `listModel`. `undoStack`: entries of several log rows.
- [ ] `timelineModel`: `grabAt`, `dragTo`, `laneShapes`; an end keeps at least two points.
- [ ] `shortcuts`: no tools, S switches the tab, O toggles.

### Task 2: the parts of the card
- [ ] `dock.tsx` (card, buttons, switch, notice), `Timeline`, `DetailsForm`, `FileCard`, `SeveralCard`, `SectionCard`, `SectionList`.

### Task 3: the view
- [ ] `ResortView` layout for both sizes, trim on release, map clicks, advance after a decision; `StudioMap` padding and lit tracks; `StudioApp` without its header in a resort. Remove `ActionBar`, `ToolRail`, `TrackPanel`, `SegmentPanel` and unused texts.

### Task 4: finish
- [ ] All checks of the handoff, phone and laptop, light and dark in a browser, pull request.
