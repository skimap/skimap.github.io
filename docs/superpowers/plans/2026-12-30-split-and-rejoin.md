# Split up and meet again: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A group takes an easier and a harder way to one lift, agreed in the app, useful with the phones away.

**Architecture:** The meeting point of the live server carries a few points of the harder way; members carry their choice and expected arrival. Every phone plans its own way with the existing planner. The finder is a pure function over the route graph.

**Tech stack:** Python standard library (live server), Python (map build), React + TypeScript + MapLibre, vitest, pytest.

**Spec:** [2026-12-30-split-and-rejoin-design.md](../specs/2026-12-30-split-and-rejoin-design.md)

## Global constraints

- Every text in `frontend/src/i18n.tsx`, Hungarian and English. Touch targets 44 px. 375 px first.
- Old app with new server, new app with old server, new app with old map: all keep working.
- A position is forgotten after 10 minutes, as the privacy notice says. The notice names what is new.
- The request body stays under 1024 bytes.
- No names or recordings in the repository; test people are invented.

## Review focus

- A phone away for more than 10 minutes: its choice and expected time are still there, its position is not (task 1).
- An update without an ETA, sent by a phone that just woke: the last expected time stays (tasks 1, 4).
- A pick for a split that was replaced meanwhile: counts as none (task 1).
- A reload without a network: the card is there with the last news and its age (task 4).
- A late picker who is somewhere else: both ways start from where they are; without a way the button is off (task 6).

## Tasks

### 1. Group server
Files: `live/server.py`, `tests/test_live_server.py`, `docs/setup-live.md`.
Produces: `PUT /g/ID/meet` with `split: {via}`; answer `meet.split: {id, via}`; `POST /g/ID` with `pick: {split, way}`; members with a way have `way`, `due`, `there`; answer `split: true`.
- [ ] Tests: round trip; via 1 to 5 points, each a valid place, mode blue or red, else 400; `due` counts down and goes below 0; an update without an ETA keeps `due`; a change of way without an ETA has none; a wrong id is no pick; after 700 s the position is null and way and due stay; without a split nothing changes in the answer but `split: true`; a new or ended meeting point clears the ways; after `MEET_TTL` the old member goes.
- [ ] Implement, run `pytest tests/test_live_server.py`, commit.

### 2. Map build
Files: `tools/tracked_areas.py` (or where `operating_downhill` is): `ungroomed(properties) -> bool`; `tools/fetch_runs.py`, `tools/europe.py`, `tools/europe_routes.py`, `tools/routes.py`, their tests.
Produces: run property `wild: true` only where it holds; a tenth entry `1` on a ski edge of format 2 along such a run.
- [ ] Tests: each of the three marks; a groomed run has no key; the edge has the tenth entry, others keep nine.
- [ ] Implement, run the tests of these files, commit.

### 3. Planner
Files: `frontend/src/route/graph.ts` (edge `wild?: true`), `route/ways.ts`, `route/useWays.ts`, tests.
Produces: `groomed(g: RouteGraph): RouteGraph` without wild edges (the same object when there is none); `TripOptions.through?: boolean`: the stops are only points to pass, so a slope that goes on past one stays one step.
- [ ] Tests: `groomed` renumbers `up` and `back`; a wild slope is not taken; a point in the middle of a slope gives one step with `through`, two without.

### 4. Finder and session
Files: create `live/split.ts`, `live/split.test.ts`; modify `live/client.ts`, `live/session.ts`, `live/meetLogic.ts`, `live/eta.ts`, tests.
Produces: `splitPlaces(g, from, {limit, closed, noLifts}): SplitPlace[]` with `{at, lift, limit, easy, hard: RouteOk, via, lap?: {lift, via, hard}}`; `planSplit(g, from, split, closed)` for the pick sheet; `LiveSession.setPick(way, eta)`; `groupsOf(members, waiting)` for the card.
- [ ] Tests for each rule of the spec's "The place", "The points", "One more lap", "The phone".

### 5. Map and texts
Files: create `map/splitLayer.ts`, texts in `i18n.tsx`.
Produces: `setSplitLines(map, {easy, hard, faint} | null)`.

### 6. Sheets and card
Files: create `components/useSplit.ts`, `components/SplitSheet.tsx`, `components/SplitPickSheet.tsx`, `components/SplitCard.tsx`, tests; modify `GroupSheet.tsx`, `MeetBanner.tsx`, `GroupChip.tsx`, `FollowLayer.tsx`, `RouteSheet.tsx`, `SkiMap.tsx`, `sheets.ts`.

### 7. Whole
- [ ] Browser test: two phones with `--live` split up, pick, one goes away, reload without a network.
- [ ] Privacy notice, `docs/setup-live.md`. All checks of the handoff. Pull request, explanation page, server commands.
