# Several routes, stops and places to avoid: plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** up to three ways to choose from, five stops and five avoided places in the route planner.

**Architecture:** `route()` in `graph.ts` stays the search between two points and learns two options (closed edges, weights on edges). `ways.ts` builds on it: legs through stops, the other ways, avoided edges. The screens read one `Way` list; what is drawn and followed is the chosen one.

**Tech Stack:** TypeScript, React, MapLibre, vitest, Playwright (`e2e/smoke.mjs`).

**Spec:** docs/superpowers/specs/2026-12-28-route-options-design.md

## Global Constraints

- Every text in `frontend/src/i18n.tsx`, Hungarian and English.
- Phones first, 375 px, touch targets of at least 44 px, more than half of an 844 px screen stays map.
- No names, recordings or secrets. No change to servers or the map build.

## Review Focus

- The start is on an avoided stretch: a way is still found.
- A re-plan while following finds no way: the stops already passed stay passed.
- Two stops at the same place, or a stop at the start: no crash, no empty box for the map.
- An old link, and a link with a broken `via`: opens as before, without the broken part.
- Fast changes while other ways are still searched: no way of the old plan shows up in the new one.

### Task 1: search options (`route/graph.ts`, `graph.test.ts`)
- [ ] Tests: `avoid` keeps an edge out of the way and out of the snap; a start on an avoided edge still gets off it; `weight` changes the way but not the told times; `planned()` gives the edges used with their seconds; the same answers as before without options.
- [ ] `RouteOptions` gains `avoid?: ReadonlySet<number>`, `weight?: (edge) => number`, `later?: number`; `planned(g, from, to, mode, opts): {result, used: Map<number, number>}`; boxes around the lines so that a snap looks only at near ones.

### Task 2: `route/ways.ts`, `ways.test.ts`
- [ ] Tests: `trip` joins legs with running offsets and stops; the walk between two legs; the failed stop; `closedBy` for slope, lift, run and nothing near; `otherWays` keeps to the limits and stops at three.
- [ ] `trip`, `closedBy`, `otherWays` (a generator), `sameWay`, `Way`; `sun/routeSun.ts` plans with `trip`.

### Task 3: links and following (`share.ts`, `follow.ts`, `followDriver.ts`)
- [ ] Tests: round trip of `via` and `avoid`, limits, broken parts; `stopsPassed`; the bar's next stop.

### Task 4: the map (`routeLayer.ts`, `wayMarks.ts`, `MapView`)
- [ ] Tests: features of the others with their number; `markPlace` on the stretch of its own; pins by kind.

### Task 5: the screens (`components/WayBoxes.tsx`, `RouteStops.tsx`, `RouteSheet.tsx`, `BottomSheet.tsx`, cards, `SkiMap.tsx`)
- [ ] Tests: the boxes (radio group, labels, strip), the list (order, remove, limits), the stop rows between the steps, the buttons on the cards only with a planned route.

### Task 6: look at it and finish
- [ ] Pictures at 375 and 320 px, laptop, light and dark, both languages, long names, five stops.
- [ ] `e2e/smoke.mjs --only ways`: choose by box and by line, stop, avoid, no way, Start keeps the way, a link.
- [ ] All checks of the handoff, pull request.
