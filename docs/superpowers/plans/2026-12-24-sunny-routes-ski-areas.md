# Sunny routes, ski area pages, your ski areas: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. The owner approved and said "build", so it is executed inline without another gate.

**Goal:** The route planner can prefer sunny slopes, every recorded ski area has a page, and a person sees all their ski areas on the map with a picture to share.

**Architecture:** The sun switch adds a per-edge cost factor to the existing Dijkstra; what is in the sun is read from the sun blocks by place. The pages read `resorts.json`, a new small file of the map build. "Síterepeim" is worked out on the phone from the list of days the server already sends.

**Tech Stack:** React 18, TypeScript, vitest, MapLibre 5; Python 3 with pytest for the map build.

**Spec:** `docs/superpowers/specs/2026-12-24-sunny-routes-ski-areas-design.md`

## Global Constraints

- Phones first (375 px); touch targets 44 px; `docs/ux/rules.md`; "reduce motion" respected.
- Strings in hu and en in `frontend/src/i18n.tsx`; colours from the tokens; no new dependency in `frontend/`.
- The sunnier way needs at least 10 points more sun and is at most 10 minutes longer. A limit on steepness always holds first.
- The picture has names and totals only: no dates, no tracks. Nothing is sent to a server.
- Never add a ski day, report or group to the live servers. Never commit a GPX file.
- Before every commit that touches the app: `cd frontend && ./node_modules/.bin/vitest run`; `./node_modules/.bin/tsc --noEmit -p tsconfig.json`, then `rm -f tsconfig*.tsbuildinfo`. For the build: `python -m pytest tests -q`.

## Review Focus

- The sun block arrives after the route was drawn, or never (offline): the plain route shows at once and stays (Task 2).
- The start lies between two areas, so the nearest sun block does not hold the way: "no sun data", never "0 %" (Task 1).
- Two ski areas with the same name (Štrbské Pleso): each page has its own address (Task 3).
- A person with one day, or with days that have no named area: no empty or wrong totals (Task 5).
- An old manifest without `resorts`: no chip, `?terep=` is ignored quietly (Task 4).

---

### Task 1: What part of a way is in the sun, and the sunnier way

**Files:** Create `frontend/src/sun/routeSun.ts`, `frontend/src/sun/routeSun.test.ts`; modify `frontend/src/route/graph.ts`, `graph.test.ts`.

**Interfaces, produces:**
- `RouteOptions.factor?: (edge: number, startOffset: number) => number`: multiplies a ski edge's time in the search only; `total`, `startOffset` and `steps` stay true times. Never under 1.
- `interface SunField { lit(at: [number, number], when: Date): boolean | null; cloud(when: Date): number | null; info: SunResortInfo }` and `sunField(block: SunBlock, forecast: Forecast | null): SunField` (nearest sample within 60 m, else null).
- `litShare(r: RouteOk, field, depart): number | null`: 0..1 over the known metres of the ski steps; null when under half of them is known.
- `type SunAnswer = {kind: 'sunnier'; share: number; extra: number; day: Date | null} | {kind: 'same'; share: number; day: Date | null} | {kind: 'cloud'} | {kind: 'unknown'}`; `day` is set when the way was chosen for another time than now.
- `sunRoute(g, from, to, mode, opts, field, depart): {result: RouteResult; sun: SunAnswer | null}` (`null` when there is no route at all).

- [ ] Tests first: a synthetic graph with a short shaded way and a longer sunny one: takes the sunny one; not when it is over 600 s longer; not when the gain is under 0.10; not over the grade limit; thick cloud (over 80 % for the whole way) gives `cloud` and the plain route; samples farther than 60 m give `unknown`; at 20:00 the answer has `day` = next day 10:00 local. `route` with `factor` returns true times.
- [ ] Implement: weights 2, 4 and 8 are tried, the sunniest way within the limits wins, ties by time.
- [ ] Measure on the live data (scratchpad): the share of trips changed, the time taken (goal under 150 ms per plan on this machine).
- [ ] Commit.

### Task 2: The switch in the planner

**Files:** Create `frontend/src/route/useRouteSun.ts`; modify `components/RouteSheet.tsx`, `RouteSheet.test.tsx`, `route/share.ts`, `share.test.ts`, `components/SkiMap.tsx`, `components/PinCard.tsx`, `i18n.tsx`, `components/useSun.ts` (share its loading), `e2e/smoke.mjs`.

**Interfaces:** consumes `sunRoute`. Produces `useRouteSun({manifest, enabled, at}): {status: 'off' | 'loading' | 'ready' | 'none'; field: SunField | null}`; `RouteLink.sunny?: true` (`sun=1`); `SunLine({answer, status, lang})`.

- [ ] Tests first: link round trip with and without `sun=1`; the row is a switch, 44 px; each answer gives its sentence in hu and en; switch off gives no line; `loading` shows the plain route and `…`.
- [ ] Implement. Stored under `skimap.sunny`. A tracked area's block that does not hold the start is replaced by the European one.
- [ ] Browser: smoke step "sunny route"; pictures at 375 px and on a laptop.
- [ ] Commit.

### Task 3: `resorts.json` from the map build

**Files:** Create `tools/resorts.py`, `tests/test_resorts.py`; modify `tools/fetch_runs.py`, `tests/test_fetch_runs.py` (writes `own`: {run id: smallest area id} into `tracked_areas.json`), `tools/build_tiles.py`, `tests/test_build_tiles.py`, `tools/offline_index.py` where the json files of a save are listed.

**Interfaces, produces:** manifest key `resorts`: `{"format": 1, "resorts": [{"id", "slug", "name", "country"?, "box": [w, s, e, n], "recordings", "last"?, "marked", "runs": [{"name", "signed", "len", "avg", "max", "sections", "steeper", "single"?, "at": section id, "c": [lon, lat]}]}]}`.

- [ ] Tests first: sections go to the smallest area of the nearest official run within 80 m (same name first); a run's `avg` is weighted by length, `max` the steepest section's; `at` is the steepest section; flat links, hubs and rough sections do not count; `marked` counts the names on the area's runs; equal names get the country, then a number, in the slug.
- [ ] Implement; the stage is optional: a failure publishes without the key.
- [ ] Run on real data here and compare with the map by hand for Hochkar and one Dolomite area.
- [ ] Commit.

### Task 4: The page

**Files:** Create `frontend/src/resort/resorts.ts` (+ test), `components/ResortSheet.tsx` (+ test), `components/ResortChip` in `StatusLine.tsx`; modify `sheets.ts`, `SkiMap.tsx`, `map/manifest.ts`, `i18n.tsx`, `ui/icons.tsx` if needed, `vite.config.ts` (runtime cache), `e2e/smoke.mjs`.

**Interfaces, produces:** `loadResorts(url): Promise<Resort[]>`; `resortBy(list, {id?, slug?, name?, at?})`; `resortLink(base, slug)`; `parseResortLink(search): string | null`.

- [ ] Tests first: parse and refuse bad rows; the chip shows only for an area with a page and goes when the map is outside its box; the page's rows, filters and order; the sentence for one recording; the address.
- [ ] Implement; browser; pictures; commit.

### Task 5: "Síterepeim"

**Files:** Create `frontend/src/day/myAreas.ts` (+ test), `map/areaDots.ts` (+ test), `components/MyAreasSheet.tsx` (+ test), `day/areasPicture.ts` (+ test); modify `DaySheet.tsx` (the button), `SkiMap.tsx`, `sheets.ts`, `i18n.tsx`, `e2e/smoke.mjs`.

**Interfaces, produces:** `myAreas(uploads, resorts): {areas: {name, days, km, at: LatLon, first: string}[]; days: number; km: number; unnamed: number}`; `drawPicture(map canvas, areas, texts): Promise<Blob>`; `sharePicture(blob, name): Promise<'shared' | 'saved' | 'failed'>`.

- [ ] Tests first: grouping, totals, order (list: most days first; lighting up: oldest first), days without an area, an area without a sketch stands at the resort's point; labels that would cover each other are left out; the picture's texts hold no date.
- [ ] Implement; browser with a local day server; pictures; commit.

### Task 6: Whole check, pull request, film

- [ ] All tests, the smoke run, a review of the whole branch by the author (said so), `docs/HANDOFF.md`, `docs/ux/2026-12-24-look-pass.md`; pull request.
- [ ] After the owner's merge and the map build: `video/SPEC.md`, new shots and compositions, both shapes, checks, sent to the owner.
