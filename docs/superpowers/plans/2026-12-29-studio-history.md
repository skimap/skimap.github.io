# Studio overhaul, step 4, the history: plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** "Előzmények" shows which map is live, with the way back to the previous one, and what was changed, by day, each line saying what happened to what. The bin has the same rows.

**Architecture:** `MapBuild`, `ChangesView` and `BinView` keep their logic and get the look of the other lists. The log tells how many files a batch had, and which one when it was one.

**Tech Stack:** React, TypeScript, Tailwind tokens (frontend/src/studio), Python (day).

**Spec:** docs/superpowers/specs/2026-12-29-studio-overhaul-design.md

## Global Constraints

- Every text in Hungarian and English in `frontend/src/i18n.tsx`. Touch targets of 44 px on phones. Colours from the tokens.
- The app must work with the server as it is now.

## Review Focus

- The previous map comes back only after a second press, and only for the version on screen.
- Undo on an older line must not throw the reader back to the first page of the list.
- An error stands at the line it is about, not at the top of a scrolled list.
- The bin is emptied only by an owner, after a second press.

### Task 1: the log says how many files
- [ ] `log_entries`: `files` for a batch; one file gives its id and its skier.

### Task 2: the history
- [ ] The map's card, the changes by day, Undo at the line.

### Task 3: the bin
- [ ] Two-line rows, emptying at the end of the list.

### Task 4: finish
- [ ] All checks of the handoff, phone and laptop, light and dark in a browser, pull request.
