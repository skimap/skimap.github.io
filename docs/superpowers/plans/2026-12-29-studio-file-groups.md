# Studio overhaul, step 3, files in two groups: plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The list of a resort shows which files need a look, and the rest is approved with one press.

**Architecture:** `listModel.ts` decides which files wait, which of them need a look, how they are grouped and which rows are drawn. `TrackList.tsx` draws it. `ResortView` sends the approval and offers Undo. `CleanDialog` goes.

**Tech Stack:** React, TypeScript, Tailwind tokens (frontend/src/studio), Python (day).

**Spec:** docs/superpowers/specs/2026-12-29-studio-overhaul-design.md

## Global Constraints

- Every text in Hungarian and English in `frontend/src/i18n.tsx`. Touch targets of 44 px on phones. Colours from the tokens.
- The app must work with the server as it is now.

## Review Focus

- "Approve all" must never touch a hidden, reported, edited or flagged file, nor one that the search hides.
- More than 500 files go in several calls and come back with one Undo.
- A file that was hidden is done; approving would show it again.
- An archive file that was approved but is still reported keeps waiting.

### Task 1: the model
- [ ] Filters `todo`, `done`, `all`; `needsLook`; `groupFiles`; rows of different heights in `windowRows`.

### Task 2: the list
- [ ] Two groups with "Approve all" on the second, days in the other filters, rows of two or three lines, ticks of 48 px, the empty state.
- [ ] `SeveralCard` can tick all. An open file is not a ticked one.

### Task 3: the server
- [ ] The count of new files leaves hidden ones out, as the app does.

### Task 4: finish
- [ ] All checks of the handoff, phone and laptop, light and dark in a browser, pull request.
