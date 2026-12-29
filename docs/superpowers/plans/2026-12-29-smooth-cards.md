# Smooth Cards Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Cards and whole-screen pages follow the finger and settle by a spring.

**Architecture:** `ui/spring.ts` answers place and speed at any time and gives keyframes; `ui/sheetDrag.ts` decides where a release goes; `ui/sheetStage.ts` slides copies out and knows what covers what; `BottomSheet.tsx` uses the three.

**Spec:** [2026-12-29-smooth-cards-design.md](../specs/2026-12-29-smooth-cards-design.md)

## Review Focus

- Caught while it moves: goes on from where it is seen, with no step (task 3).
- Closing refused by the owner of the sheet: the card comes back (task 3).
- StrictMode's mount, cleanup, mount leaves no copy behind (task 2).
- Two sheets swapped in one commit, and swapped back (task 2).
- Content that changes height while the finger is down (task 3).
- Reduced motion and browsers without `animate`: in place (task 3).

### Task 1: Spring and release

**Files:** create `frontend/src/ui/spring.ts`, test; modify `ui/sheetDrag.ts`, test.

**Produces:** `spring({from, to, v, z}): {at(s): {x, v}, end}`; `CARD`; `stretch(px)`; `landing(stops, from, visible, v): index`; `trackSpeed()`.

- [ ] Tests: starts at from with v, ends at to, overshoot within bounds, none when z = 1; landing by nearness, flick, throw; stretch bounded; speed is 0 after a rest
- [ ] Implement, run, commit

### Task 2: Copies that slide out

**Files:** create `frontend/src/ui/sheetStage.ts`, test (jsdom with a fake `animate`).

- [ ] Tests: copy has no role, test id, focus; gone when finished; none when still connected (StrictMode), reduced motion or no `animate`; covered and uncovered
- [ ] Implement, run, commit

### Task 3: BottomSheet

**Files:** modify `BottomSheet.tsx`, `index.css`; its tests.

- [ ] Tests: follows up and down, lands, closes, refused close, small and big both present only while moving, body scroll rules
- [ ] Implement, run, commit

### Task 4: In the app

- [ ] Part `cards` in `e2e/smoke.mjs`: largest step of the top edge per frame while dragging, on release, on closing
- [ ] Handoff checks, pull request
