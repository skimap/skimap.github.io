# Follow a Route Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a skier taps Go on a planned route; a one-line bar says what to do next, follows the dot, re-routes by itself when they leave the route, and ends on arrival. Before that, fix the failed tiles deploy and the basemap that goes blank beyond zoom 10 away from the tracks.

**Architecture:**
- The follow logic is a pure module (`route/follow.ts`) that is fed fixes and clock ticks.
- The sheet model gains a `follow` flag.
- The locate control becomes the single position source.
- A FollowBar component shows the bar.
- SkiMap wires it all to RouteSheet.

**Tech Stack:** React 18 + TypeScript, MapLibre GL, vitest, Playwright smoke (frontend/e2e/smoke.mjs); Python pytest for Task 1.

**Spec:** docs/superpowers/specs/2026-12-07-follow-route-design.md

## Global Constraints

- Off route: more than **40 m** from the route window for at least **15 s**, judged on a clock. Fixes with accuracy worse than **50 m** are ignored.
- Route window: the current step and the next **two**, for both progress and off-route distance.
- Arrival: within **30 m** straight-line of the destination **and** progress on the last step.
- No fix for **30 s**: the bar says waiting and does not re-route.
- Re-route: from the dot to the same destination, with the same mode and the same no-lifts setting. If no way is found, keep the old route, say so in the bar, and try again on the next good fix.
- Progress only moves forward, except when a re-route resets it.
- Exactly one position watch while following: the locate control's. No extra `watchPosition`.
- Sheets: one sheet at a time. The bar shows only when no sheet is on top. Back closes the top sheet first; with nothing on top, back stops following and opens the route sheet.
- The bar is at least **44 px** high and sits at the bottom. While following, the map's bottom padding equals the bar's height.
- Every new string exists in Hungarian and English, with the copy exactly as given in Task 6.
- Phones first: check at 375–390 px wide.
- No model identifiers in code or commits. Commit trailer:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01KeF8sb4qbdJBdhaePyNKmQ
  ```

## Review Focus

1. **GPS wobble at a junction:** fixes alternate 20–45 m around a fork. Expect no step flicker and no re-route unless 15 s are continuously off. Tested in Task 3.
2. **Phone locked or app in the background, then back after 2 minutes:** the first tick must not fire a stale re-route before a fresh fix arrives. Tested in Task 3 (a no-fix gap followed by a fix).
3. **Lift over a run / self-crossing route:** progress must not jump to a later pass. Tested in Task 3 (window).
4. **Back button with a pin card over the bar:** the first back closes the pin and following continues; the second back stops following. Tested in Tasks 4 and 7.
5. **Location denied after Go:** show the locate error, do not start following, no stuck bar. Tested in Task 5.

---

### Task 1: Tiles deploy fix: tests must not need downloaded run data

The failed run: the "Build and publish tiles" workflow runs `pytest` before `python tools/fetch_runs.py`. Three tests in tests/test_build_tiles.py read the gitignored `json/runs/runs.geojson`:
- `test_build_publishes_routes` fails with KeyError 'routes';
- `test_routes_without_dem_gets_no_heights` fails with IndexError;
- `test_routes_stage_failure_still_publishes` fails because the routes stage is skipped.

**Files:**
- Modify: `tools/build_tiles.py`: add a module constant `RUNS = REPO / 'json' / 'runs' / 'runs.geojson'`, used where `runs` is built today (line ~82).
- Modify: `tests/test_build_tiles.py`:
  - The `fake_builders` fixture points `RUNS` at a missing tmp path, as it already does for `LIFTS`.
  - Add a `write_runs(path)` helper.
  - The three tests write a one-run file to `build_tiles.RUNS`.
  - `test_build_publishes_routes` asserts `calls[0]['runs'] == build_tiles.RUNS`.

- [ ] **Step 1:** Reproduce: move json/runs/runs.geojson and json/lifts/lifts.geojson aside (restore them afterwards), then run `python -m pytest -q tests/test_build_tiles.py`. Expected: the same 3 failures as CI.
- [ ] **Step 2:** Implement the constant and the fixture change.
- [ ] **Step 3:** With the data files still aside, run `python -m pytest -q`. Expected: no failures other than the two known renderer-binary tests (test_build_surface_on_real_tracks, test_build_vectors_smoke). Note whether those two skip or fail in CI.
- [ ] **Step 4:** Grep tests/ for any other read of a gitignored file under json/, tracks/ or build/, and make each one hermetic the same way.
- [ ] **Step 5:** Commit: "Tests: tile build tests no longer need downloaded run data".

### Task 2: The basemap never goes blank past zoom 10

The owner's screenshots near Visegrád show the problem. Past zoom 10, the basemap draws only inside the detail footprint, a rectangle around the tracks. Everywhere else there is only the white relief.

The cause: tools/build_basemap.py merges the world tier (z0–5), the region tier (z6–10, a wide footprint) and the detail tier (z11–15, a narrow footprint) into one archive with a max zoom of 15. MapLibre asks for z11+ tiles everywhere, and outside the detail footprint they don't exist. Vector sources do not fall back to a parent tile.

**Files:**
- Modify: `frontend/src/map/style.ts` (and its test)
- Possibly modify: `frontend/src/map/protocol.ts`, for how the archive is served
- Test: `frontend/src/map/style.test.ts`; a smoke step goes in Task 7

**Fix (my ruling; the builder may improve it):**
- Add a second vector source, `basemap-low`, on the same archive URL with `maxzoom` equal to the config's region max zoom (10). MapLibre then overzooms it everywhere at z11+.
- Draw a reduced copy of the basemap's layers from it beneath the full basemap layers. This copy covers earth, water, landcover/landuse, roads, boundaries and place labels; the detail layers draw on top where they exist.
- Keep the duplicate layer count small, so phones stay fast. Symbol collision hides duplicate labels where both tiers exist; check that it does.
- Check the archive's region tier really reaches z10 over the area in the screenshots (the Pilis and the Danube bend). The footprint pad may need to grow, which is a `tiles_config.json` change, and that changes `basemap_key`.

- [ ] **Step 1: Failing test.** `style.test.ts`: the style has a `basemap-low` source with maxzoom 10, and its layers come before the first full-basemap layer.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run vitest, tsc and build. Then, on a locally built site, open a view outside the detail footprint at z12 and check that `map.queryRenderedFeatures()` returns basemap features. The smoke step for this belongs in Task 7.
- [ ] **Step 5:** Commit: "Basemap: the region tier shows under the detail tier past zoom 10".

### Task 3: Pure follow logic

**Files:**
- Create: `frontend/src/route/follow.ts`
- Test: `frontend/src/route/follow.test.ts`

**Interfaces:**
- Consumes: `Step`, `RouteResult` and `LatLon` from `route/graph.ts`.
- Produces:
  ```ts
  export const OFF_M = 40, OFF_S = 15, MAX_ACC_M = 50, ARRIVE_M = 30, NO_FIX_S = 30, WINDOW = 3
  export interface Fix { at: LatLon; accuracy: number; t: number }      // t in ms
  export interface Follow {
    step: number           // current step index
    along: number          // metres covered on the current step
    offSince: number | null
    lastFix: number | null // ms
    arrived: boolean
  }
  export function startFollow(): Follow
  export function onFix(r: RouteOk, f: Follow, fix: Fix, to: LatLon): Follow
  export function onTick(f: Follow, now: number): {reroute: boolean; waiting: boolean}
  export interface BarInfo { step: Step; next: Step | null; distLeft: number; timeLeft: number; waiting: boolean; arrived: boolean }
  export function barInfo(r: RouteOk, f: Follow, now: number): BarInfo
  export function stepLength(s: Step): number   // metres along coords
  ```
  `RouteOk = RouteResult & {ok: true}`.

- [ ] **Step 1: Failing tests:**
  - **Steps on a straight route.** A route of 3 straight steps; fixes along it advance `step` and `along`, and `distLeft` falls.
  - **Remaining time.** `timeLeft` = the remaining steps' time + the current step's time × (1 − along/length).
  - **Bad fixes.** A fix with accuracy 80 m changes nothing.
  - **Wobble.** Fixes alternate 20 m and 45 m off, every 3 s for 30 s: `reroute` is never true.
  - **Off route.** 45 m off continuously: `reroute` false at 14 s, true at 15 s. A good on-route fix in between resets `offSince`.
  - **Window.** A route whose step 4 runs back over step 1's line; standing on step 1 never jumps to step 4.
  - **Forward only.** A fix 10 m behind the current `along` keeps `along`.
  - **Arrival.** Within 30 m of `to` while on the last step: `arrived`. Within 30 m on an earlier step (a switchback): not arrived.
  - **Waiting.** No fix for 30 s: `waiting` true and `reroute` false. The next fix clears waiting.
  - **Gap then fix.** After a 120 s gap, the first tick before any new fix does not reroute.
- [ ] **Step 2:** `cd frontend && npx vitest run src/route/follow.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement. Project the fix onto each window step's polyline in local metres (equirectangular at the fix's latitude). Off-route distance is the minimum over the window.
- [ ] **Step 4:** Run the tests again. Expected: PASS.
- [ ] **Step 5:** Commit: "Follow: progress, off-route and arrival along a route".

### Task 4: Sheet model gains following

**Files:**
- Modify: `frontend/src/components/sheets.ts`
- Test: `frontend/src/components/sheets.test.ts`

**Interfaces:**
- Produces:
  - `Sheets` gains `follow: boolean`; `NO_SHEETS.follow = false`.
  - `startFollowing(s): Sheets`: only when `s.route`; returns `{top: null, route: true, follow: true}`.
  - `stopFollowing(s): Sheets`: `follow: false`; opens the route sheet if nothing is on top.
  - `backTarget(s): 'close-top' | 'stop-follow' | 'none'`.
- Changed rules while following:
  - `openSheet(s, 'pin')` keeps `route: true`.
  - `closeSheet(s, 'route')` returns `{top: null, route: true, follow: true}`: it collapses to the bar.
  - Any `openSheet` keeps `follow`.
  - Ending the route (`closeSheet` with `follow` false) clears `follow`.

- [ ] **Step 1: Failing tests:** one per rule above, plus Review Focus 4. With a pin over the bar, `backTarget` is 'close-top'; after closing it, `backTarget` is 'stop-follow'.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement. Update the existing tests and callers for the new field (tsc must pass).
- [ ] **Step 4:** Run vitest and tsc. Expected: PASS.
- [ ] **Step 5:** Commit: "Sheets: following keeps the route under other sheets; back stops it last".

### Task 5: One position source

**Files:**
- Modify: `frontend/src/components/LocateControl.tsx`
- Create: `frontend/src/map/position.ts`, a tiny subscribe/notify store
- Test: `frontend/src/map/position.test.ts`, plus a LocateControl test if one exists

**Interfaces:**
- Produces:
  ```ts
  export interface PositionFeed {
    subscribe(fn: (fix: Fix) => void): () => void   // Fix from route/follow.ts
    onError(fn: (key: StringKey) => void): () => void
  }
  export const positionFeed: PositionFeed & { push(fix: Fix): void; fail(key: StringKey): void }
  ```
  - LocateControl pushes every `geolocate` event: `{at: [lat, lon], accuracy: coords.accuracy, t: pos.timestamp}`. It calls `fail(geoErrorKey(code))` on error.
  - LocateControl takes a new prop `want: boolean`. When it turns true and the watch is off, it triggers the control into follow mode, as a tap would.
  - LocateControl takes a new prop `bottomPadding: number` and applies it with `map.setPadding({bottom})`. It resets the padding to 0 when the prop is 0.
- [ ] **Step 1: Failing tests:**
  - subscribe gets pushes;
  - unsubscribe stops them;
  - an error reaches `onError`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. Keep the existing button behaviour unchanged.
- [ ] **Step 4:** Run vitest and tsc. Expected: PASS.
- [ ] **Step 5:** Commit: "Locate: one position feed for the app; follow can turn the dot on".

### Task 6: The bar, Go, and wiring

**Files:**
- Create: `frontend/src/components/FollowBar.tsx`
- Test: `frontend/src/components/FollowBar.test.tsx`
- Modify:
  - `frontend/src/components/RouteSheet.tsx`
  - `frontend/src/components/SkiMap.tsx`
  - `frontend/src/i18n.tsx`

**Interfaces:**
- Consumes Tasks 3–5.
- RouteSheet changes:
  - It gains `following: boolean`, `onGo: () => void` and `fixAt: LatLon | null`.
  - With a route ok, it shows a primary **Go** button (≥ 44 px, full width on phones).
  - While following:
    - the From is My location, set from `fixAt`;
    - the open-time `refreshLocation` is skipped;
    - fitBounds is skipped.
  - A re-route happens by SkiMap giving a new `fixAt`, with the same `to`, mode and noLifts, so the route recomputes through the existing effect.
- FollowBar takes `{info: BarInfo | null, noWay: boolean, onOpen, onStop}`. It renders:
  - Line 1: the step icon (↓ ski, ↑ lift, a walker for walk), the name, the distance left, and the grade with ≈ when est. Remaining time sits on the right.
  - Line 2: "then: …", and a ✕ button.
  - Tapping the bar calls `onOpen`.
- SkiMap owns the follow wiring:
  - It owns the `Follow` state.
  - It subscribes to `positionFeed` while following.
  - It runs a 1 s tick.
  - It sets `fixAt` on a re-route.
  - It shows "Arrived" for 4 s, then calls `stopFollowing`.
  - It handles back through `backTarget`.
  - It sets `bottomPadding` to the bar's height.
  - It asks `navigator.wakeLock?.request('screen')` while following, and releases it on stop, ignoring failures.
  - On a location error from the feed after Go, it shows the existing locate message and stops following.
- Copy, used exactly:

  | key | hu | en |
  |---|---|---|
  | `follow.go` | Indulás | Go |
  | `follow.then` | majd: {x} | then: {x} |
  | `follow.walkTo` | Séta: {x} | Walk to {x} |
  | `follow.arrive` | megérkezés | arrive |
  | `follow.arrived` | Megérkeztél | Arrived |
  | `follow.waiting` | Helyzetre vár… | Waiting for position… |
  | `follow.noWay` | Innen nincs út, újrapróbálom | No way from here, trying again |
  | `follow.stop` | Követés leállítása | Stop following |

- [ ] **Step 1: Failing tests:**
  - FollowBar renders each line for a ski step, a lift step, a walk step ("Walk to ‹next name›") and the last step ("then: arrive");
  - it renders waiting and noWay;
  - ✕ calls onStop;
  - a tap calls onOpen;
  - RouteSheet shows Go only with an ok route.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run vitest, tsc and build. Expected: PASS.
- [ ] **Step 5:** Commit: "Follow a route: Go, the next-step bar, re-route and arrival".

### Task 7: Smoke

**Files:**
- Modify: `frontend/e2e/smoke.mjs`

- [ ] **Step 1:** Add a "follow" scenario, on phone and desktop, at Kaprun. It reuses the routing scenario's route pair, fakes geolocation and drives time with Playwright's `page.clock`:
  - Go shows the bar, with the first step's name.
  - Setting the position along the route advances to the next step.
  - Setting it 60 m off and advancing the clock by 16 s re-routes: the bar's step changes, or the route redraws.
  - Opening the info sheet hides the bar. The first back closes info and the bar returns. The second back stops following and the route sheet shows.
  - Go again, then set the position at the destination: the bar reads "Arrived", and following ends.
- [ ] **Step 1b:** Add a basemap step: at Kaprun, pan 30 km away and zoom to 12. `queryRenderedFeatures` returns basemap features from at least one source; the map is not blank.
- [ ] **Step 2:** Build the site (`python -m tools.build_tiles --local <scratch>/site --skip-basemap --work <scratch>/build --renderer <linux renderer>`) and run `node frontend/e2e/smoke.mjs --site <scratch>/site`. Expected: PASS. Two scenarios are known to be flaky, "locate retry" and "offline segment": rerun once if they stop the run.
- [ ] **Step 3:** Commit: "Smoke: follow a route".
