# Interaction Sequences and Names Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make each step on the phone map keep what the step before it built (a two-deep sheet memory, a route that survives its sheet, a Sun time that survives layer switches), and give every name one meaning in English and Hungarian.

**Architecture:** `Sheets` in `components/sheets.ts` gains `previous: SheetId | null`; opening a sheet records the one it covers, and close or Back reopens it. `useBackClose` can answer "stay" so a pick or a discard question consumes one Back without closing the sheet. Closing the route sheet only minimises it to a one-line bar. Names are changed last, on the final strings.

**Tech Stack:** React 18, TypeScript, Tailwind, MapLibre, vitest (no jsdom: `renderToStaticMarkup` and pure functions), Playwright smoke (`frontend/e2e/smoke.mjs`).

**Spec:** `docs/superpowers/specs/2026-12-11-ux-sequences-design.md` (defect ids D1-D13, naming rows B1-B45). The audit with file:line causes is `docs/ux/2026-12-11-sequence-audit.md`. Executors read both.

## Global Constraints

- Phones first: every layout checked at 375-390 px wide. Anti-goal: a renamed label longer than its row at 375 px; where one does not fit, shorten it keeping verb and object, and say so in the commit message.
- Every user-visible string exists in both English and Hungarian in `frontend/src/i18n.tsx` (`i18n.test.ts` checks both languages hold the same keys and placeholders).
- Pinch zooms only the map: no sheet, bar or toast change may touch `touch-action` or add gesture handlers on the page.
- No new dependencies.
- A sheet stack is at most two deep (`previous` holds one sheet; a third replaces it with the current top). No renamed label longer than its row.
- Non-goals: no new features, no visual restyle; group-server, passkey and GPS behaviour stays as it is.
- Commits name explicit paths (`git add <paths>`), never `git add -A` or `.`. Another change (batch GPX upload) is in the same checkout and lands first: never stage its files except where a task edits them on top.
- Commands: `cd frontend && npx vitest run` and `npx tsc --noEmit` pass at the end of every task. Smoke: `node e2e/smoke.mjs --site <built site dir> --only <scenario>`; its scenarios match visible strings, so a task that changes a string or a behaviour a scenario asserts updates `smoke.mjs` in the same commit (grep it for the old text).

## Review Focus

Inputs and conditions the spec implies but the per-defect tests would not exercise, most likely first. Each has a test in the task named.

1. A reopened `previous` sheet that can no longer render (signed out while Account was underneath, owner lost while Reports was underneath): `top` must not point at an invisible sheet with no history entry. Expected: it falls through to the next sheet or the map. (Task 1)
2. Back pressed twice quickly while picking From/To, or while the discard question is open: the first Back cancels the pick or the question and the sheet stays; the second closes the sheet; history never gains a second entry or loses its entry early, and the app is not left. (Tasks 1, 3, 6)
3. The route sheet closed with nothing planned (no To yet, or "no way"): there is nothing to keep, so no bar and no ghost line. A new route planned while one is minimised replaces it; Clear while a pin card is up clears the pin too. (Task 3)
4. Long Hungarian and English labels at 375 px (renamed rows, buttons, the Sun day control with "Wednesday"/"Vasárnap", a long resort name in the "Showing {resort}" toast): nothing overflows its row and the page does not scroll sideways. (Tasks 5, 7, 8, 9)
5. The Sun time kept across a day rollover or a stored day in the past: it falls back to now rather than showing yesterday. (Task 5)
6. Focus restore when the opener is gone (a sheet reopened from `previous` was unmounted, a row that re-rendered): focus must not throw or land on a detached node. (Task 2)

## File Structure

- `components/sheets.ts` (+ test): the sheet model. Tasks 1 and 3.
- `components/useBackClose.ts` (+ test): history entry; a handler may return `'stay'`. Task 1.
- `ui/sheetMemory.ts` (new, + test), `ui/sheetFocus.ts` (new, + test), `components/BottomSheet.tsx`: focus, size and scroll. Task 2.
- `components/RouteBar.tsx` (new, + test), `components/useBarHeight.ts` (new): the minimised route bar and the bar-height report shared with `FollowLayer`. Task 3.
- `route/graph.ts` (`nearestName`), `components/RouteSheet.tsx`: neutral hints and point names. Task 4.
- `components/useSun.ts`, `components/SunPanel.tsx`: Task 5.
- `components/DaySheet.tsx`, `day/dayState.ts`, `i18n.tsx` (`countKey`): Task 6.
- `components/StatusLine.tsx`, `map/hash.ts`, `live/invite.ts`, `components/SkiAreaSelector.tsx`, `components/OfflineSheet.tsx`: Task 7.
- `docs/ux/rules.md` (new) and the strings in `i18n.tsx`, `InfoSheet.tsx`: Task 8.
- `e2e/smoke.mjs`: Task 9.

---

### Task 1: Two-deep sheet memory (D1, and the pin half of D2)

**Files:**
- Modify: `frontend/src/components/sheets.ts`, `frontend/src/components/sheets.test.ts`
- Modify: `frontend/src/components/useBackClose.ts`, `frontend/src/components/useBackClose.test.ts`
- Modify: `frontend/src/components/SkiMap.tsx` (sheet wiring around lines 113-117, 138-150, 206-232, 258-264, 372-377, 417-427)
- Modify: `frontend/src/components/PinCard.tsx`, `frontend/src/components/PinCard.test.tsx`, `frontend/src/i18n.tsx` (`pin.routeFromMe` becomes `pin.routeHere`: "Route here" / "Útvonal ide"), `frontend/e2e/smoke.mjs` (the `'Route from me'` button at ~line 641)

**Interfaces:**
- Produces, in `sheets.ts`:
  - `interface Sheets { top: SheetId | null; previous: SheetId | null; route: boolean; follow: boolean }`; `NO_SHEETS` gains `previous: null`.
  - `openSheet(s, id): Sheets`: `id === s.top` returns `s`; otherwise `{top: id, previous: s.top, route: id === 'route' ? true : s.route, follow: s.follow}`. Dropping a pin no longer ends the route (the old pin special case goes).
  - `closeSheet(s, id): Sheets`: if `top === id`, `top` becomes `previous ?? (s.route && !s.follow ? 'route' : null)` and `previous` becomes null; closing `'route'` still ends the route unless following (Task 3 changes that); if `previous === id` and `top !== id`, `previous` becomes null; otherwise `s`.
  - `replaceTop(s, id): Sheets` swaps `top` to `id`, keeping `previous`, `route`, `follow`.
  - `held(s, id): boolean` is `top === id || previous === id`.
  - `dropUnavailable(s, available: (id: SheetId) => boolean): Sheets`: while `top` is not null and not available, `top` takes `previous` (then null); an unavailable `previous` becomes null.
  - Unchanged signatures: `startFollowing`, `stopFollowing`, `backTarget`, `isOpen`, `routeCovered`. `startFollowing` also sets `previous: null`.
- Produces, in `useBackClose.ts`: `useBackClose(open: boolean, onClose: () => void | 'stay'): void`. A handler that returns `'stay'` keeps the sheet open and gets a fresh history entry (the hook re-attaches).
- Consumes: nothing from earlier tasks.

- [ ] **Step 1: Write the failing sheet-model tests** in `sheets.test.ts` (rewrite the existing expectations to carry `previous`; the old "dropping a pin over the route ends the route" test becomes the first below):
  - `more > offline`: `openSheet(openSheet(NO_SHEETS,'more'),'offline')` equals `{top:'offline', previous:'more', route:false, follow:false}`; `closeSheet(that,'offline')` equals `{top:'more', previous:null, route:false, follow:false}`.
  - `a third sheet replaces previous with the current top`: opening `'info'` over that gives `{top:'info', previous:'offline'}`; closing it gives `top:'offline', previous:null` (More is gone).
  - `opening the sheet already on top changes nothing` (`toBe` the same object).
  - `closing the sheet that is previous just forgets it`: from `{top:'segment', previous:'descent'}`, `closeSheet(s,'descent')` equals `{top:'segment', previous:null}`.
  - `run card to segment card and back`: `openSheet(openSheet(NO_SHEETS,'descent'),'segment')` closes to `top:'descent'`; `held(s,'descent')` is true while the segment is on top.
  - `sign-in swaps in place`: `replaceTop(openSheet(openSheet(NO_SHEETS,'more'),'signIn'),'account')` equals `{top:'account', previous:'more'}`.
  - `a pin dropped over the route keeps the route`: `openSheet({top:'route',previous:null,route:true,follow:false},'pin')` equals `{top:'pin', previous:'route', route:true, follow:false}`; closing the pin returns to `'route'`.
  - `a sheet closed over a following route shows the bar`: `{top:'more', previous:null, route:true, follow:true}` closes to `top:null`.
  - `dropUnavailable` (Review Focus 1): `{top:'account', previous:'more'}` with `id => id !== 'account'` gives `{top:'more', previous:null}`; with `previous:null` gives `top:null`; an unavailable previous under an available top is cleared.
- [ ] **Step 2: Run** `cd frontend && npx vitest run src/components/sheets.test.ts`. Expected: FAIL (`previous` and `replaceTop` missing).
- [ ] **Step 3: Implement the `sheets.ts` interfaces above.**
- [ ] **Step 4: Write the failing back-entry test** in `useBackClose.test.ts` using `fakeWindow`: `a handler that re-attaches keeps one entry and a second back reaches it again`: attach a handler that on its first call calls the closer again with the same handler (this is what the hook does for `'stay'`); after `f.win.history.back()` expect `f.depth()` is 1 (a new entry was pushed), after a second `back()` the handler runs a second time and `depth()` is 0; the app is never left (depth never below 0). Run: FAIL only if the closer cannot be re-attached from inside its own pop (it can: this pins the contract the hook relies on).
- [ ] **Step 5: Implement the hook** in `useBackClose.ts`: keep `createBackCloser` as is; in `useBackClose`, hold `const [arm, setArm] = useState(0)`, make the effect depend on `[open, arm]`, and wrap the handler as `() => { if (latest.current() === 'stay') setArm(a => a + 1); }`.
- [ ] **Step 6: Wire `SkiMap.tsx`.**
  - `onMoreRow`, Account's `onReports`/`onYourDays`, `reportOn`, `selectSegment`, `routeFromMe`, `openLayers` and every other `show(...)` stay `show`; the stack now records itself.
  - The clearing effect at ~line 225 becomes `if (!held(sheets,'descent')) setSelected(null)`, likewise `segment`/`'segment'`, `pin` only when `!held(sheets,'pin') && !sheets.route`, `meetDraft` unchanged (`top` only), `picking` unchanged (`top !== 'route'`).
  - The `prevSheetTop` effect (ends the Sun run selection) fires only on the change from held to not held: track `wasHeld` in the ref and call `selectSunEdge(null)` when `wasHeld && !held(sheets,'sun')`.
  - `routeFromMe` no longer calls `setPin(null)`; it sets `routeStart` and `show('route')` only (D2: the pin and its marker stay while the route exists).
  - The sign-in success handler: `signInFor.current === 'account'` uses `setSheets(s => replaceTop(s, 'account'))`; `'day'` and `'report'` use `closeSheet(s,'signIn')` (it returns to the sheet that asked).
  - Add an effect that applies `dropUnavailable` with `available = id => !(id === 'account' && !daySession.signedIn) && !(id === 'reports' && !daySession.owner)`.
  - The `setLayer` calls to `closeSheet(..., 'descent' | 'segment' | 'sun')` stay and now also clear them as `previous`.
- [ ] **Step 7: Rename the pin action.** `PinBodyProps.onRouteFromMe` becomes `onRouteHere`, the key `pin.routeFromMe` becomes `pin.routeHere` in both languages ("Route here", "Útvonal ide"); update `PinCard.test.tsx` (`'Route from me'` becomes `'Route here'`, `STRINGS.hu['pin.routeHere']`) and the smoke button name.
- [ ] **Step 8: Run** `npx vitest run` and `npx tsc --noEmit`. Expected: PASS. Then rebuild the site and run `node e2e/smoke.mjs --site <built site dir> --only route`. Expected: OK.
- [ ] **Step 9: Commit**

```bash
git add frontend/src/components/sheets.ts frontend/src/components/sheets.test.ts frontend/src/components/useBackClose.ts frontend/src/components/useBackClose.test.ts frontend/src/components/SkiMap.tsx frontend/src/components/PinCard.tsx frontend/src/components/PinCard.test.tsx frontend/e2e/smoke.mjs
git add frontend/src/i18n.tsx
git commit -m "feat: a two-deep sheet memory, so Back and close return to the sheet you came from"
```

---

### Task 2: Focus, size and scroll per sheet (D8, D10)

**Files:**
- Create: `frontend/src/ui/sheetMemory.ts`, `frontend/src/ui/sheetMemory.test.ts`, `frontend/src/ui/sheetFocus.ts`, `frontend/src/ui/sheetFocus.test.ts`
- Modify: `frontend/src/components/BottomSheet.tsx` (detent effect at line 34, heading at ~line 119), `frontend/src/components/BottomSheet.test.tsx`
- Modify (pass `memory`): `RouteSheet.tsx`, `DaySheet.tsx`, `InfoSheet.tsx`, `OfflineSheet.tsx`, `GroupSheet.tsx`, `ReportsSheet.tsx` (the six `size="resizable"` sheets)

**Interfaces:**
- Produces, `ui/sheetMemory.ts`: `interface SheetMemory { detent: Detent; scroll: number }`; `recall(key: string | undefined): SheetMemory` (default `{detent:'medium', scroll:0}`); `remember(key: string | undefined, patch: Partial<SheetMemory>): void`; `forgetAll(): void` (tests). Session-long, in module memory, not storage.
- Produces, `ui/sheetFocus.ts`: `interface FocusNode { isConnected: boolean; focus(o?: {preventScroll?: boolean}): void }`; `restoreTarget(opener: FocusNode | null, active: {contains?: unknown} | null, body: unknown, sheet: {contains(n: unknown): boolean} | null): FocusNode | null` returns the opener only when it is still connected and focus is on `body`/null or inside `sheet` (focus the person moved elsewhere is left alone).
- Produces: `BottomSheet` prop `memory?: string` (the sheet's id; omitted: no memory).
- Consumes: `Detent` from `ui/sheetDrag`.

- [ ] **Step 1: Write failing tests.**
  - `sheetMemory.test.ts`: `recall('about')` is `{detent:'medium', scroll:0}` before anything; after `remember('about',{detent:'large'})` and `remember('about',{scroll:400})` recall returns both; keys are independent; `recall(undefined)` stays default and `remember(undefined, ...)` is a no-op; `forgetAll()` resets.
  - `sheetFocus.test.ts` (Review Focus 6): a connected opener with focus on `body` is returned; a disconnected opener gives `null`; focus on some other element outside the sheet gives `null`; focus inside the sheet gives the opener; `opener === null` gives `null`.
  - `BottomSheet.test.tsx`: the rendered `<h2>` has `tabindex="-1"` (`toContain('tabindex="-1"')` on the heading markup), and `memory` does not change the markup of a closed sheet (`''`).
- [ ] **Step 2: Run** `npx vitest run src/ui/sheetMemory.test.ts src/ui/sheetFocus.test.ts src/components/BottomSheet.test.tsx`. Expected: FAIL (modules missing).
- [ ] **Step 3: Implement `sheetMemory.ts` and `sheetFocus.ts`.**
- [ ] **Step 4: Wire `BottomSheet.tsx`.**
  - Heading: `ref` on the `<h2>`, `tabIndex={-1}`, `className` plus `outline-none`.
  - On open (an effect keyed on `open`): save `document.activeElement` as the opener (ignore `body`), `title.focus({preventScroll:true})`; its cleanup calls `restoreTarget(...)` and focuses the result. All cleanups of a commit run before the next sheet's effects, so a reopened `previous` sheet takes focus after the closing one restores.
  - The `useEffect(() => { if (open) setBoth('medium') })` becomes `setBoth(recall(memory).detent)`; `setBoth` also calls `remember(memory, {detent})`.
  - A layout effect on `open` sets `body.current.scrollTop = recall(memory).scroll`; the body's `onScroll` calls `remember(memory, {scroll: scrollTop})`.
  - Pass `memory="route" | "day" | "about" | "offline" | "group" | "reports"` from the six sheets. (Short cards that never scroll are left out on purpose.)
- [ ] **Step 5: Run** `npx vitest run` and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 6: Commit**

```bash
git add frontend/src/ui/sheetMemory.ts frontend/src/ui/sheetMemory.test.ts frontend/src/ui/sheetFocus.ts frontend/src/ui/sheetFocus.test.ts frontend/src/components/BottomSheet.tsx frontend/src/components/BottomSheet.test.tsx frontend/src/components/RouteSheet.tsx frontend/src/components/DaySheet.tsx frontend/src/components/InfoSheet.tsx frontend/src/components/OfflineSheet.tsx frontend/src/components/GroupSheet.tsx frontend/src/components/ReportsSheet.tsx
git commit -m "feat: sheets take focus on open, give it back on close, and remember size and scroll"
```
(`DaySheet.tsx` carries the batch change: stage the whole file (the batch work has landed by then).)

---

### Task 3: Closing the route sheet minimises it (D3), Back while picking (D4)

**Files:**
- Modify: `frontend/src/components/sheets.ts`, `sheets.test.ts`
- Create: `frontend/src/components/RouteBar.tsx`, `RouteBar.test.tsx`, `frontend/src/components/useBarHeight.ts`
- Modify: `frontend/src/components/FollowLayer.tsx` (use `useBarHeight`), `RouteSheet.tsx` (+ `RouteSheet.test.tsx`), `SkiMap.tsx`, `frontend/src/i18n.tsx` (`route.bar.open` "Open"/"Megnyitás", `route.bar.clear` "Clear"/"Törlés"), `frontend/e2e/smoke.mjs`

**Interfaces:**
- Consumes (Task 1): `Sheets.previous`, `openSheet`, `closeSheet`, `held`; `useBackClose` handler may return `'stay'`.
- Produces, `sheets.ts`:
  - `closeSheet(s, 'route')` no longer ends the route: `{top: s.previous, previous: null, route: true, follow: s.follow}`. The `?? route` fallback added in Task 1 is removed (a minimised route is not a sheet underneath).
  - `leaveRoute(s: Sheets, planned: boolean): Sheets`: if `top !== 'route'` returns `s`; else the minimised state, but when `!planned && !s.follow` the route is cleared too (nothing to keep).
  - `clearRoute(s: Sheets): Sheets`: `route:false, follow:false`; a `top` of `'route'` takes `previous`, a `previous` of `'route'` becomes null.
  - `routeMinimised(s: Sheets): boolean` is `s.route && !s.follow && s.top === null`.
- Produces, `RouteSheet.tsx`: `routeSummary(r: RouteOk, depart: Date, t: (k: StringKey) => string): string` (the text `RouteBody` already builds with `route.summary`/`route.summaryOne`); `RouteSheetProps.onComputed` now receives `{route: RouteOk; to: LatLon; depart: Date} | null`.
- Produces, `RouteBar.tsx`: `default function RouteBar(p: {route: RouteOk; depart: Date; onOpen: () => void; onClear: () => void; onHeight: (px: number) => void})`, testids `route-bar`, `route-bar-open`, `route-bar-clear`. `useBarHeight(show: boolean, onHeight: (px: number) => void, gap?: number): RefObject<HTMLDivElement>` (the ResizeObserver code now in `FollowLayer`, gap 16).

- [ ] **Step 1: Write failing model tests** in `sheets.test.ts`: `closing the route sheet keeps the route and shows no sheet` (`{top:'route',previous:null,route:true,follow:false}` closes to `{top:null, previous:null, route:true, follow:false}`); `closing it returns to the sheet it was opened from` (previous `'pin'` gives `top:'pin'`); `leaveRoute with nothing planned clears the route` (Review Focus 3: planned false, not following gives `NO_SHEETS`-like `route:false`); `leaveRoute while following keeps it`; `clearRoute` from `{top:'pin', previous:'route', route:true}` gives `{top:'pin', previous:null, route:false}`; `routeMinimised` true for `{top:null,route:true,follow:false}`, false when following or with a sheet on top; `a sheet closed over a minimised route does not reopen the route sheet`. Replace the old "reveals the route again" tests whose only mechanism was the removed fallback. Run: FAIL.
- [ ] **Step 2: Implement the `sheets.ts` changes.** Run the file's tests: PASS.
- [ ] **Step 3: Write failing `RouteBar.test.tsx`** (`renderToStaticMarkup` inside `LangProvider`): shows `18 min · 2 lifts · arrive 14:22` for the same `OK` route and `depart` as `RouteSheet.test.tsx`; has an Open and a Clear button, each with `min-h-[44px]` or larger; Hungarian shows `18 perc · 2 felvonó · érkezés 14:22`, `Megnyitás`, `Törlés`; the summary element has `truncate` (one line at 375 px); the container classes match the follow bar's position (`left-2 right-2`, `z-[1050]`). Run: FAIL.
- [ ] **Step 4: Implement** `useBarHeight` (move the effect out of `FollowLayer`, which calls it), `routeSummary` (extracted from `RouteBody`, which calls it), and `RouteBar` in the follow bar's layout (solid `bg-live text-on-live rounded-sheet shadow-control`, one line: summary flexing and truncating, then Open, then Clear). Run the tests: PASS, and the existing `FollowBar`/`RouteSheet` tests still pass.
- [ ] **Step 5: Write failing D4 tests** in `RouteSheet.test.tsx` (the file already mocks `useBackClose` and reads `mock.calls[0]`): with `picking="from"` and spy `onPicking`/`onClose`, the handler passed as `mock.calls[0][1]` returns `'stay'`, calls `onPicking(null)` and does not call `onClose`; with `picking={null}` it calls `onClose`. Run: FAIL.
- [ ] **Step 6: Implement D4** in `RouteSheet`: `useBackClose(open && !covered, () => picking ? (onPicking(null), 'stay') : onClose())`. Also change the "ask for a position again" effect to run when the sheet becomes visible (`open && !covered`), since `open` now stays true while minimised. Run the tests: PASS.
- [ ] **Step 7: Wire `SkiMap.tsx`.**
  - `closeRoute` is `setSheets(s => leaveRoute(s, planned !== null))`; `planned` is `{route, to, depart}`.
  - `const minimised = routeMinimised(sheets) && planned !== null`; `followBarShown = following && sheets.top === null` (feeds `useBackClose` and `FollowLayer.showBar`); `barShown = followBarShown || minimised` (feeds `Legend lift`, `LocateControl bottomPadding`, the shared `barHeight`).
  - Render `<RouteBar>` when `minimised`: `onOpen={() => show('route')}`, `onClear={() => setSheets(clearRoute)}`, `onHeight={setBarHeight}`.
  - The pin-clearing effect already keeps the pin while `sheets.route`; Clear therefore clears the pin too.
- [ ] **Step 8: Smoke.** In `smoke.mjs` grep the route scenarios (`routeViewScenario`, `routingScenario`, `followScenario`) for asserts that the route line disappears when the sheet closes, or that a dropped pin ends the route; update them to the new behaviour (the route source keeps its line; `route-bar` shows; Clear empties it). Run `--only route`: OK.
- [ ] **Step 9: Run** `npx vitest run` and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 10: Commit**

```bash
git add frontend/src/components/sheets.ts frontend/src/components/sheets.test.ts frontend/src/components/RouteBar.tsx frontend/src/components/RouteBar.test.tsx frontend/src/components/useBarHeight.ts frontend/src/components/FollowLayer.tsx frontend/src/components/RouteSheet.tsx frontend/src/components/RouteSheet.test.tsx frontend/src/components/SkiMap.tsx frontend/e2e/smoke.mjs
git add frontend/src/i18n.tsx
git commit -m "feat: closing the route sheet minimises the route to a bar; Back while picking cancels the pick"
```

---

### Task 4: No red before an action (D11, and the hint half of D2)

**Files:**
- Modify: `frontend/src/route/graph.ts`, `frontend/src/route/graph.test.ts`
- Modify: `frontend/src/components/RouteSheet.tsx`, `RouteSheet.test.tsx`, `frontend/src/i18n.tsx` (`route.locationHint` "Allow location, or tap your start on the map" / "Engedélyezd a helyzeted, vagy koppints a kiindulásra a térképen"; `route.pointOnMap` "Point on map" / "Pont a térképen"), `frontend/e2e/smoke.mjs`

**Interfaces:**
- Consumes (Task 3): `routeSummary`, the minimised route (the hint must not fight the bar).
- Produces, `graph.ts`: `nearestName(g: RouteGraph, p: LatLon, maxMeters = 50): string | null`: the name of the nearest edge with a non-null `name` and `geom >= 0` whose geometry passes within `maxMeters` of `p` (point-to-polyline distance with the file's `metres`), else null. Lifts and runs both count.
- Produces, `RouteBodyProps`: `noLocation: false | 'hint' | 'failed'` (replaces the boolean) and `nameOf: (at: LatLon) => string`.

- [ ] **Step 1: Write failing tests.**
  - `graph.test.ts`, with a two-edge format-2 graph through `parseRoutes`: a point 30 m from a named run returns that name; 60 m away returns null; a lift's name is returned; an unnamed edge is skipped for the next named one within range.
  - `RouteSheet.test.tsx`: `noLocation: 'hint'` renders `STRINGS.en['route.locationHint']` without `text-danger` and without `role="alert"`; `'failed'` renders `route.noLocation` with `role="alert"` and `text-danger`; `false` renders neither; a picked point renders `nameOf(at)` and never the `47.1891, 12.6848` form (`not.toMatch(/\d+\.\d{4}, \d+\.\d{4}/)`); From with no point still reads `route.tapMap`. Update the `base` props and the test at ~line 140.
- [ ] **Step 2: Run** the two files. Expected: FAIL.
- [ ] **Step 3: Implement `nearestName`** in `graph.ts`.
- [ ] **Step 4: Implement in `RouteSheet`.** `refreshLocation(manual: boolean)`: a failure on the automatic ask when the sheet opens sets `'hint'`; a failure after the person pressed the locate button sets `'failed'`; success or a tapped start clears it. `RouteSheet` passes `nameOf = at => (graph && nearestName(graph, at)) ?? t('route.pointOnMap')` to `RouteBody`, which uses it in place of the coordinate string for From (kind `'map'`) and To.
- [ ] **Step 5: Smoke.** grep `smoke.mjs` for coordinate-text or `Your position is not available` asserts and update; run `--only route`: OK.
- [ ] **Step 6: Run** `npx vitest run` and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 7: Commit**

```bash
git add frontend/src/route/graph.ts frontend/src/route/graph.test.ts frontend/src/components/RouteSheet.tsx frontend/src/components/RouteSheet.test.tsx frontend/e2e/smoke.mjs
git add frontend/src/i18n.tsx
git commit -m "feat: route sheet starts with a quiet hint and names picked points"
```

---

### Task 5: Sun keeps its time; the day control reads in words (D5, D13)

**Files:**
- Modify: `frontend/src/components/useSun.ts` (slot reset at line 135), `useSun.test.ts`
- Modify: `frontend/src/components/SunPanel.tsx` (`dayOptions`), `SunPanel.test.tsx`, `frontend/src/components/SunSheet.test.tsx` if it asserts the short weekday, `frontend/e2e/smoke.mjs` (Sun scenarios)

**Interfaces:**
- Consumes: `nowSlot` from `sun/clock` (`{ymd: string; minutes: number}`).
- Produces, `useSun.ts`: `nextSlot(prev: Slot, now: Slot, entered: boolean): Slot` returns `prev` when `entered && prev.ymd >= now.ymd`, else `now` (`Slot` is the `nowSlot` return type, exported from `sun/clock` if it is not yet).
- Produces: `dayOptions(todayYmd, lang)` keeps its signature; the third label is the full weekday of today+2, first letter capitalised for the language ("Sunday", "Vasárnap").

- [ ] **Step 1: Write failing tests.** `useSun.test.ts`: first entry (`entered` false) gives `now`; later entry with the same day keeps `{ymd:'2026-12-11', minutes: 720}` over a now of 08:00 (the kept 12:00 survives); a kept slot from `'2026-12-10'` gives now (Review Focus 5); a kept slot for tomorrow stays. `SunPanel.test.tsx`: with today `2026-12-11` (a Friday) the labels are `['Today','Tomorrow','Sunday']` in English and `['Ma','Holnap','Vasárnap']` in Hungarian; replace the old short-weekday test.
- [ ] **Step 2: Run** both files. Expected: FAIL.
- [ ] **Step 3: Implement.** In the `locate` effect replace `setSlotState(todayAt(info.tz))` with `setSlotState(prev => nextSlot(prev, todayAt(info.tz), entered.current)); entered.current = true;` (`entered` is a `useRef(false)` in `useSun`). `dayOptions` uses `{weekday: 'long'}` and capitalises with `toLocaleUpperCase(locale)`.
- [ ] **Step 4: Smoke.** Update Sun scenario asserts on the day buttons (`Sun`, `V`) and add, in the same scenario, a check that the slider time survives Layers > Steepness > Sun. Run the Sun scenario (no `--only` key exists for it; run the full smoke at Task 9 if a Sun scenario cannot be isolated, and keep this edit consistent with the final strings).
- [ ] **Step 5: Run** `npx vitest run` and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 6: Commit**

```bash
git add frontend/src/components/useSun.ts frontend/src/components/useSun.test.ts frontend/src/components/SunPanel.tsx frontend/src/components/SunPanel.test.tsx frontend/src/components/SunSheet.test.tsx frontend/e2e/smoke.mjs
git commit -m "feat: Sun keeps the chosen time across layer switches and names the third day in full"
```

---

### Task 6: Add your ski day: sign-in detour, discard question, end state (D6, D7)

The batch GPX upload change lands before this task. Before any edit, **re-read `DaySheet.tsx`, `BatchList.tsx`, `day/batchRun.ts` and the `day.batch.*` keys in `i18n.tsx`**: the line numbers and footer structure below are from before that change, and the batch footer and summary may differ. Keep to the existing structure.

**Files:**
- Modify: `frontend/src/components/DaySheet.tsx`, `DaySheet.test.tsx`, `frontend/src/day/dayState.ts`, `dayState.test.ts`
- Modify: `frontend/src/components/SkiMap.tsx` (the `DaySheet` element and `onNeedSignIn`)
- Modify: `frontend/src/i18n.tsx` (`countKey`; keys `day.discard` "Discard this ski day?"/"Eldobod ezt a síelős napot?", `day.discardYes` "Discard"/"Eldobom", `day.finish` "Done"/"Kész", `day.addAnother` "Add another ski day"/"Másik síelős nap hozzáadása", `day.addedOne` "1 descent added", `day.descentsOne` "1 descent", `day.batch.addOne` "Add 1 day"; Hungarian text equals the plural key's), `frontend/e2e/smoke.mjs` (`dayFlow`)

**Interfaces:**
- Consumes (Task 1): `held`, the previous-sheet return (sign-in over Day returns to Day); `useBackClose` `'stay'`; `BottomSheet.cancelLabel`.
- Produces, `dayState.ts`: `closeAction(view: DayView, o: {batch: boolean; asking: boolean}): 'close' | 'ask' | 'keep'`: `'keep'` when `asking`; `'ask'` for a `preview` that is not `sending`, with no batch; otherwise `'close'`.
- Produces, `i18n.tsx`: `countKey<K extends StringKey>(n: number, one: K, other: K): K` (`n === 1 ? one : other`).
- Produces, `DaySheetProps.kept: boolean` (Day is on the stack: `held(sheets,'day')`), keeping the map line while a sheet sits on top.
- Produces, `DayFooter` props `asking`, `onDiscard`, `onKeep`, and a `done` branch.

- [ ] **Step 1: Write failing tests.**
  - `dayState.test.ts`: `closeAction` returns `'ask'` for a preview, `'close'` for pick / checking / done / rejected / error, `'close'` for a preview that is `sending`, `'close'` when a batch is present, `'keep'` whenever `asking` is true (Review Focus 2).
  - `DaySheet.test.tsx`: `DayFooter` with a preview and `asking` shows "Discard this ski day?" with Discard and Keep and hides Add; `DayBody`/`DayFooter` for `{kind:'done', parts:1}` show "1 descent added" (not "1 descents added"), a primary "Done" and a secondary "Add another ski day"; `parts: 3` reads "3 descents added"; the Hungarian `addedOne` equals the plural text pattern; the batch summary and the `Add {n}` button use `countKey` (1 day reads "Add 1 day"); `YourDays` rows use `descentsOne` for `parts: 1`.
- [ ] **Step 2: Run** `npx vitest run src/day/dayState.test.ts src/components/DaySheet.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - `close` (X, Cancel, Esc, Back, drag) runs `closeAction`: `'ask'` sets `asking` true and returns `'stay'` to `useBackClose` (and does nothing else for the button paths); `'keep'` sets `asking` false and returns `'stay'`; `'close'` is today's `close`.
  - The footer shows the question with Discard (runs today's `close`) and Keep (sets `asking` false) while `asking`.
  - Map line: the `showPreview` effect depends on `open || kept` instead of `open`; `SkiMap` passes `kept={held(sheets,'day')}`. Sign-in already returns to Day (Task 1), and the preview state lives in the always-mounted `DaySheet`, so the same preview and line return.
  - Done state: a footer with primary Done (calls `close`) and secondary Add another ski day (sets view to pick and opens the file chooser); `BottomSheet cancelLabel={t('sheet.close')}` once the view is `done` or the batch has finished (not running, not checking, nothing ready). Apply the same primary Done and Close label to the finished batch, keeping its existing "Add more".
  - Plurals: `format(t(countKey(n, 'day.addedOne', 'day.addedN')), {n})` and the same for `descentsN` and `day.batch.addN`.
- [ ] **Step 4: Smoke.** In `dayFlow` update: the leading button after success reads `Close`, not `Cancel`; the done text; add checks that Esc on a preview shows "Discard this ski day?" and Keep returns to the preview, and that cancelling the sign-in detour returns to the same preview with the `day-preview-line` layer still on the map. Run `--only day`: OK.
- [ ] **Step 5: Run** `npx vitest run` and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 6: Commit** (stage only the hunks this task adds in files the batch change also touches)

```bash
git add frontend/src/day/dayState.ts frontend/src/day/dayState.test.ts frontend/src/components/SkiMap.tsx
git add frontend/src/components/DaySheet.tsx frontend/src/components/DaySheet.test.tsx frontend/src/i18n.tsx frontend/e2e/smoke.mjs
git commit -m "feat: Add your ski day survives a sign-in detour, asks before discarding, and ends with Done"
```

---

### Task 7: No silent no-ops: toasts and small feedback gaps (D9, D12)

**Files:**
- Modify: `frontend/src/components/StatusLine.tsx`, `StatusLine.test.tsx`, `SkiMap.tsx`, `SkiAreaSelector.tsx`, `SkiAreaSelector.test.ts`, `OfflineSheet.tsx`, `OfflineSheet.test.tsx`
- Modify: `frontend/src/map/hash.ts`, `hash.test.ts`, `frontend/src/live/invite.ts`, `invite.test.ts`, `frontend/src/i18n.tsx`
- New keys: `review.ownerOnly` "This link is for the site owner" / "Ez a link a webhely tulajdonosának szól"; `invite.invalid` "This invite has expired or is not valid" / "Ez a meghívó lejárt vagy érvénytelen"; `link.alreadyHere` "You're already here" / "Már itt vagy"; `area.showing` "Showing {resort}" / "{resort} látható"

**Interfaces:**
- Produces, `StatusLine.tsx`: `type Toast = {key: StringKey; vars?: Record<string, string | number>}`; `StatusItem` toast variant carries `vars?`; `pickStatus` takes `toast: Toast | null`. In `SkiMap`, `showToast(k: StringKey, vars?: Record<string, string | number>)`; `ToastText` receives `format(t(key), vars ?? {})`. `useLive`'s `onToast: (k: StringKey) => void` still accepts it.
- Produces, `hash.ts`: `isSameView(pasted: HashView, currentHash: string, currentLayer: LayerId): boolean`: `hashFor(pasted.zoom, ...pasted.center, pasted.layer ?? currentLayer) === currentHash`.
- Produces, `invite.ts`: `inviteProblem(search: string, liveOn: boolean): boolean`: true when a `group` parameter is present and either the site has no live server or the id fails the id pattern.
- Produces: `SkiAreaSelector` `onSelect(coords: [number, number], name: string): void`.

- [ ] **Step 1: Write failing tests.**
  - `hash.test.ts`: a pasted `#14/47.20313/12.68650/heat` against the current hash of the same view and layer is the same; a different centre, zoom or layer is not; a pasted link with no layer matches when the current layer is the piste layer.
  - `invite.test.ts`: `inviteProblem('?group=bogus', true)` true; a valid 22-character id with `liveOn` true false; `'?group=<valid>'` with `liveOn` false true; no `group` parameter false.
  - `StatusLine.test.tsx`: `pickStatus` with a toast that has `vars` returns them; `ToastText`-level: the long-resort case (Review Focus 4) keeps `line-clamp-2` and `break-words`.
  - `SkiAreaSelector.test.ts`: selecting passes the area name as the second argument.
  - `OfflineSheet.test.tsx`: when the current area is in the saved list the "This area" heading is absent; when it is not saved the heading is present.
- [ ] **Step 2: Run** these files. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - `SkiMap`: the review effect shows `review.ownerOnly` when `reviewStep` is `'drop'`; a mount effect shows `invite.invalid` when `opening` records `inviteProblem(window.location.search, LIVE_URL !== '')` (read it before `clearShared`, in the same `useState` initialiser); `applyPastedLink` for a view link shows `link.alreadyHere` when `isSameView(v, currentHash(), activeLayer)` and does not jump; the `SkiAreaSelector` callback shows `area.showing` with `{resort: name}`.
  - `OfflineSheet`: hide the "This area" block while `listed` is true. If a `partial` (resumable) area can be `listed`, keep the block for that state only; check `p.saved` against `a.state` in the test above.
- [ ] **Step 4: Note, no code:** an expired invite for a well-formed id is only learnable after Join (the server answers); that path already toasts `live.ended` ("This group has ended") and is left as is.
- [ ] **Step 5: Smoke.** Add to an existing scenario that loads URLs (the top-area or polish scenario): `?review=1` signed out shows "This link is for the site owner"; `?group=bogus` shows "This invite has expired or is not valid" on a live-enabled build (the fake-live site at `FAKE_LIVE_SITE`). Run those scenarios: OK.
- [ ] **Step 6: Run** `npx vitest run` and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 7: Commit**

```bash
git add frontend/src/components/StatusLine.tsx frontend/src/components/StatusLine.test.tsx frontend/src/components/SkiMap.tsx frontend/src/components/SkiAreaSelector.tsx frontend/src/components/SkiAreaSelector.test.ts frontend/src/components/OfflineSheet.tsx frontend/src/components/OfflineSheet.test.tsx frontend/src/map/hash.ts frontend/src/map/hash.test.ts frontend/src/live/invite.ts frontend/src/live/invite.test.ts frontend/e2e/smoke.mjs
git add frontend/src/i18n.tsx
git commit -m "feat: links and picks that do nothing now say so; Offline stops listing the area twice"
```

---

### Task 8: Names, and the rules doc (B2-B44)

Applied last, on the final strings. **Re-read `i18n.tsx` first**: the batch change added `day.batch.*` keys (e.g. "Add {n} days", "Add more") that name "day" and must follow the ski-day rename (B15), and Task 6 added keys of its own.

**Files:**
- Modify: `frontend/src/i18n.tsx`, `frontend/src/components/InfoSheet.tsx` (its inline text names "Heat map" and "Steepness"), `frontend/src/components/MoreSheet.tsx` only if a row needs a label key split
- Create: `docs/ux/rules.md`
- Modify: every test and smoke assertion that names an old string (`i18n.test.ts` `seg.of` and `legend.tapSegment`, `Legend.test.tsx`, `MoreSheet.test.tsx`, `SegmentSheet.test.tsx`, `DescentSheet.test.tsx`, `DaySheet.test.tsx`, `GroupSheet.test.tsx`, `LinkSheet.test.tsx`, `OfflineSheet.test.tsx`, `e2e/smoke.mjs` dialog names such as `{name: 'Route'}`, `'Map layers'`, `'Group'`, `'Továbbiak'`, `'Térképrétegek'`, `'Add your day'`)

**Interfaces:**
- Consumes: the keys of Tasks 1-7 (`pin.routeHere`, `route.bar.*`, `day.finish`, ...). `pin.routeHere` (B38), `day.addedN` plural (B21) and the Close label after success (B22) are done; do not redo them.
- Produces: the spec's names, by key. A row's label equals its sheet's title (naming rule 1), so each pair changes together.

- [ ] **Step 1: Write the failing tests first.** Add to `i18n.test.ts` one spot-check block asserting the EN and HU value of each key in the table below (this is the single place the new names are pinned; `it.each` over `[key, en, hu]`), plus `more rows and their sheets share a title`: `STRINGS[l]['more.route'] === STRINGS[l]['route.title']`, `more.group === live.title`, `more.link === link.title`, `more.day === day.title`, `more.offline === offline.title` for both languages. Run `npx vitest run src/i18n.test.ts`. Expected: FAIL.
- [ ] **Step 2: Change the strings** per this key map (EN | HU). Unlisted spec rows keep their names.

| Row | Key(s) | EN | HU |
|---|---|---|---|
| B2 | `layer.heat` | Popular runs | Népszerű pályák |
| B3 | `layer.sun` | Sun and shade | Napsütés |
| B4 | `layers.title` | Map view | Térképnézet |
| B5 | `more.title` | (keep) | Menü |
| B6 | `more.route`, `route.title` | Plan a route | Útvonaltervezés |
| B7 | `more.group`, `live.title` | Ski with friends | Síelés barátokkal |
| B8 | `live.start` | Share my location | Helyzetem megosztása |
| B9 | `live.offline` | No connection to group | Nincs kapcsolat a csoporttal |
| B11 | `offline.save` | Save for offline use · {mb} MB | Mentés offline használatra · {mb} MB |
| B12 | `more.link`, `link.title` | Share or open a link | Link megosztása vagy megnyitása |
| B13 | `link.shareView` | Share this map spot | Térképrészlet megosztása |
| B14 | `more.language` | Language · Nyelv | Nyelv · Language |
| B15 | `more.day`, `day.title` | Add your ski day | Síelős napod hozzáadása |
| B16 | `day.signIn.title` | Sign in to add your ski day | Jelentkezz be a síelős napod hozzáadásához |
| B17 | `day.mine` | Your ski days | Síelős napjaim |
| B18 | `day.pick` | Choose your recording (GPX) | Válaszd ki a felvételt (GPX) |
| B19 | `day.stat.steepest` | Steepest run (average) | Legmeredekebb lesiklás (átl.) |
| B20 | `day.stat.drop` | Vertical skied | Lesiklott szint |
| B23 | `day.signIn.passkey`, `day.signIn.create` | Continue with a passkey (Face ID, fingerprint or screen lock); Create a passkey (Face ID, fingerprint or screen lock) | Folytatás hozzáférési kulccsal (arc, ujjlenyomat vagy képernyőzár); Hozzáférési kulcs létrehozása (arc, ujjlenyomat vagy képernyőzár) |
| B24 | `sheet.title` | Recorded run | Rögzített lesiklás |
| B25 | `sheet.avg`, `seg.avg` / `sheet.max`, `seg.max` | Average steepness / Steepest part | Átlagos meredekség / Legmeredekebb rész |
| B26 | `seg.title`, `seg.of`, `legend.tapSegment` | Slope section (and "Slope section {k} of {n}", "Tap a slope section for its numbers") | Pályaszakasz (and "{k}. pályaszakasz / {n}", "Koppints egy pályaszakaszra a részletekért") |
| B27 | `seg.signed`, `seg.measured` | Marked grade / Measured | Kitáblázott / Mért |
| B28 | `seg.steeper`, `seg.steeper2` | {n} colours steeper than marked (use `countKey` for "1 colour") | {n} színnel meredekebb a kitáblázottnál |
| B29 | `seg.passes` | Based on {n} recorded runs | {n} rögzített lesiklás alapján |
| B30 | `legend.thin`, `seg.rough` | Few recorded runs (1–2) | Kevés rögzített lesiklás (1–2) |
| B31 | `legend.contours` | Contour lines every 5 m | (unchanged) |
| B32 | `route.blue`, `route.red` | Up to blue / Up to red | Kékig / Pirosig |
| B33 | `route.nolifts` | Avoid lifts | Felvonók nélkül |
| B34 | `follow.go` | Start | Indítás |
| B35 | `follow.stop` | End route | Útvonal vége |
| B37 | `pin.title` | Dropped pin | Kitűzött pont |
| B39 | `pin.label`, `pin.time` | Name / Time ("Time" stays; HU "Mikor") | Név / Mikor |
| B40 | `meet.set`, `meet.setting` | Set meeting point / Setting… | Találkozó kijelölése / Kijelölés… |
| B41 | `meet.clear` | End meeting point | Találkozó lezárása |
| B42 | `report.button` | Report a problem | Hiba jelzése |
| B43 | `owner.build`, `owner.rebuild` | Map update / Update the map now | (unchanged) |
| B44 | `sun.day.*` | done in Task 5 | done in Task 5 |

  Rows B1, B10, B36 keep their names. Help and About text that names a renamed thing is updated: `InfoSheet.tsx` `heatName` becomes "Popular runs" / "Népszerű pályák" and any inline "Sun" layer mention follows B3; the other passkey strings (`day.signIn.unsupported`, `day.signIn.noKey`) use "passkey" / "hozzáférési kulcs" consistently; `reports.segment` and any other string that says "segment"/"szakasz" for the 60 m piece becomes "slope section"/"pályaszakasz" (naming rule 3).
- [ ] **Step 3: Run** `npx vitest run`. Fix every failing assertion that names an old string by updating its expected text (do not delete the test). Run `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 4: Update `smoke.mjs`** for every renamed string (grep each old EN and HU value from the table, including `Továbbiak`, `Útvonal`, `Térképrétegek`, `Add your day`, `Group`, `Map layers`, `Route`, `Heat map`, and the day-sheet button names). Run `--only route`, `--only day`, `--only top`, `--only polish`: OK.
- [ ] **Step 5: Label fit.** In a browser at 375 px (or by the Task 9 scenario once it exists), check every renamed More row, sheet title and button in both languages; where one does not fit, shorten it keeping its verb and object and say which in the commit message.
- [ ] **Step 6: Write `docs/ux/rules.md`:** a title, a one-line pointer to the spec and the audit, then the 8 naming rules copied verbatim from audit lines 221-229, the 8 UX rules copied verbatim from audit lines 233-242, and a ninth UX rule appended: `9. **A sheet stack is at most two deep.** A third sheet replaces the one underneath the top; no navigation history beyond that.`
- [ ] **Step 7: Commit**

```bash
git add docs/ux/rules.md frontend/src/components/InfoSheet.tsx frontend/e2e/smoke.mjs frontend/src/i18n.test.ts frontend/src/components/Legend.test.tsx frontend/src/components/MoreSheet.test.tsx frontend/src/components/SegmentSheet.test.tsx frontend/src/components/DescentSheet.test.tsx frontend/src/components/DaySheet.test.tsx frontend/src/components/GroupSheet.test.tsx frontend/src/components/LinkSheet.test.tsx frontend/src/components/OfflineSheet.test.tsx
git add frontend/src/i18n.tsx
git commit -m "feat: one word per concept in English and Hungarian, and the UX rules written down"
```
(Add any further test file whose assertion step 3 changed, by explicit path.)

---

### Task 9: End-to-end check of the sequences

**Files:**
- Modify: `frontend/e2e/smoke.mjs` (header comment `--only` list, a new `sequencesScenario`, the dispatcher at ~lines 2487-2491 and the full run after `routeViewScenario`)

**Interfaces:**
- Consumes: the final strings (Task 8), the `route-bar`, `route-bar-open`, `route-bar-clear` testids (Task 3), existing helpers `openFromMore`, `planRoute`, `routePair`, `mapReady`, `freshContext`, `check`, `step`.
- Produces: `async function sequencesScenario(browser)` and the `--only sequences` key.

- [ ] **Step 1: Write the scenario**, at 375×812 with touch, following `routeViewScenario`'s setup (fresh context, load `${SITE}/#14/<KAPRUN>`, collect `pageerror`s, `check(errors.length === 0)` at the end). Each check below is a `step(...)` plus `check(...)`:
  - `More > Offline > Back lands on More`: open More, tap `more-offline`, `page.goBack()`; the `More` dialog is visible and the `Offline maps` dialog is gone; Back again leaves More and the map is bare (the page is still the app: `location.href` has not left the site).
  - `Run card > segment > Back lands on the run card` (only when `segTarget` exists): reuse `segmentSpot`/`descentPoint` as the existing segment scenario does; Back from the segment card shows the descent card.
  - `The route stays after its sheet closes` (only when `manifest.routes`): `planRoute`, wait for `ROUTE_SUMMARY`, press Escape; the `Plan a route` dialog is detached, `route-bar` is visible with the summary text, the map `route` source still has features; tap `route-bar-open`, the sheet is back with the inputs; Escape again then `route-bar-clear`: the bar is gone and the `route` source is empty.
  - `Back while picking keeps the sheet`: open Plan a route, tap the From field, wait for `From: Tap the map`, `page.goBack()`; the pick banner is gone and the `Plan a route` dialog is visible; a second `page.goBack()` closes the sheet and stays on the site.
  - `Focus lands in the sheet and returns` (D8): after opening More, `document.activeElement` is the dialog's `h2`; after closing with Escape, focus is back on the More button.
  - `Labels fit at 375 px` (anti-goal): with the language set to each of EN and HU, open More and Plan a route and assert every `[data-testid^=more-]` row, the sheet title and the footer buttons have `scrollWidth <= clientWidth` and `document.documentElement.scrollWidth <= innerWidth`.
- [ ] **Step 2: Hook it up:** add `else if (ONLY === 'sequences') { await sequencesScenario(browser); }`, call it in the full run after `routeViewScenario` (guarded by `manifest.routes` for the route checks inside), and add `sequences` to the header's `--only` list.
- [ ] **Step 3: Run** `node e2e/smoke.mjs --site <built site dir> --only sequences`. Expected: OK, no page errors. Then run the full `node e2e/smoke.mjs --site <built site dir>`. Expected: OK for every viewport and scenario.
- [ ] **Step 4: Run** `cd frontend && npx vitest run && npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit**

```bash
git add frontend/e2e/smoke.mjs
git commit -m "test: end-to-end check of the sheet sequences, the minimised route and label fit"
```
