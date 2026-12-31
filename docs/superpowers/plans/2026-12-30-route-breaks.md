# Route Breaks Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A break of 15 to 90 minutes at a stop of a planned route, counted in every later time.

**Architecture:** `trip()` puts the breaks into the way (`total`, `startOffset`, `pause`). Places keep `pauses` (minutes) beside `stops`. The follow driver starts a break at a stop, asks for the rest of the way from there, and holds back re-routes until the break is over.

**Tech Stack:** React, TypeScript, vitest, the Playwright smoke test.

**Spec:** docs/superpowers/specs/2026-12-30-route-breaks-design.md

## Global Constraints

- Breaks are minutes (`BREAKS = [15, 30, 45, 60, 90]`, 0: none) in places and links, seconds inside a way.
- Every text in `i18n.tsx`, Hungarian and English. Touch targets at least 44 px. 375 px wide first.
- No change of a server or the map build.

## Review Focus

- A broken `via` point in a link: the breaks of the others stay with their stops (Task 3).
- A hut 90 m beside the slope, longer than 15 s: no new way (Task 4).
- The phone locked during lunch, unlocked far down the slope: the break ends, a new way (Task 4).
- One wild position during the break: the break stays (Task 4).
- Swapping From and To: the break stays with its stop (Task 2).

### Task 1: The breaks in the way

**Files:** `route/graph.ts` (types), `route/ways.ts`; tests in `route/ways.test.ts`.

**Produces:** `TripOptions.pauses?: number[]` (minutes); `PassedStop.pause?: number`, result `pause?: number` (seconds, absent without breaks); `moving(r: RouteOk): number`; `BREAKS`.

- [ ] Tests: a break moves `startOffset`, `total` and the next stop's `at`, not its own; `factor` sees the later time; `otherWays` gives the same ways with 90 minutes as without; no `pause` keys without breaks.
- [ ] Implement in `trip()`; `inTime` compares `moving()`.

### Task 2: The breaks of the places, and the plan

**Files:** `route/usePlaces.ts`, `route/useWays.ts`, tests beside them.

**Produces:** `Places.pauses: number[]`, `setPause(p, i, minutes)`, `reverseStops(p)`, `dropDone(p)`; `Plan.pauses?: number[]`, `Plan.until?: number | null` (ms, following only: leave then).

- [ ] Tests: swap, remove, reverse and dropDone keep each break with its stop; a changed break keeps the chosen way and gives new times in every box; `until` in the future is the departure, in the past it is now.

### Task 3: Links

**Files:** `route/share.ts`, `components/PinCard.tsx`. **Produces:** `RouteLink.pauses?: number[]`.

- [ ] Tests: there and back; `break` with a broken `via` point; 17 and words are 0; absent without breaks.

### Task 4: Following

**Files:** `route/follow.ts`, `route/followDriver.ts`, `components/FollowLayer.tsx`, `components/FollowBar.tsx`, `components/SkiMap.tsx`.

**Produces:** `FollowDriver.until: number | null`; `barInfo(r, f, now, today, until)` with `BarInfo.rest: number | null` (seconds) and `timeLeft` with the breaks; `onReroute(at, passed, until)`.

- [ ] Tests: the break starts at the stop and asks once; no re-route at 90 m; ends at its time, and by leaving for 15 s, not by one fix; survives the new route; none after a jump past the stop.

### Task 5: The screens

**Files:** `components/RouteStops.tsx`, `components/RouteSheet.tsx`, `components/WayBoxes.tsx`, `ui/icons.tsx`, `i18n.tsx`.

- [ ] Tests: the row's button, the six choices, "12:13–12:58", the headline with hours and the line under it, boxes without the break.
- [ ] Smoke test: the part `ways` sets a break, reads the times, opens a link with one and follows into it.
