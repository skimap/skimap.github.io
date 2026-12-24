# UX Block B (a better slope card) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tapping a slope keeps it in sight, names it clearly, and offers the way there as the main button.

**Architecture:** A tap hands its point along with the id. `SkiMap` keeps that point: it is where "Route here" leads and what a small hook keeps clear of the open card with one `panBy`. The card reports its own box. Map padding stays the business of `LocateControl` alone.

**Tech Stack:** React 18, TypeScript, Tailwind tokens, MapLibre GL 5.24, vitest.

**Spec:** `docs/superpowers/specs/2026-12-24-ux-review-changes-design.md`, part B. Start from Block A: both change `SegmentSheet.tsx`.

## Global Constraints

- Phones first (375 px); laptop from 640 px. Touch targets 44 px on phones.
- Every user-facing string goes in hu and en in `frontend/src/i18n.tsx`, in the exact words given here. Colours in components come from tokens, or inline from `legend.ts`. No new dependencies.
- `docs/ux/rules.md` holds: "ski day", "run", "recorded run" and "slope section" each keep one meaning; no silent no-ops.
- Component tests render with `renderToStaticMarkup`, so behaviour lives in pure functions that are tested, and taps are checked in `frontend/e2e/smoke.mjs`.
- Stage by explicit path. Never stage `ski_renderer/target`. Never commit a GPX file. Never use R2 credentials or upload.
- Never run the smoke test with `--live`; run `rm -rf /tmp/skimap-e2e-*` after every smoke run.
- Checks before every commit: `cd frontend && ./node_modules/.bin/vitest run`; `./node_modules/.bin/tsc --noEmit -p tsconfig.json` then `rm -f tsconfig*.tsbuildinfo`.
- End every commit message with the attribution lines the session gives.

## Review Focus

1. The person drags the map while the card is still loading: the map must not jump back when the card grows. (Task 3)
2. A small phone held sideways (568x320) leaves no free band above the card: no endless or wild sliding. (Task 3)
3. The report window covers the card and closes again: the opened "Ski days here" row and the shown track are still there. (Task 4)
4. A map without route files (`routes` missing) shows no dead button. (Task 2)
5. A run name with a digit in it ("18 · Märchenwald", "Cir", "4er") must not become "Run 4er". (Task 1)

---

### Task 1: Names and dates

**Files:**
- Create: `frontend/src/map/runTitle.ts`, `frontend/src/map/runTitle.test.ts`
- Modify: `frontend/src/components/SegmentSheet.tsx`, `frontend/src/components/EstimateSheet.tsx`, `frontend/src/i18n.tsx` and the two sheets' tests

**Interfaces:** Produces `runTitle(name: string, t: (k: StringKey) => string): string`.

Digits only use `seg.runNo` (hu `{n}. pálya`, en `Run {n}`); one to three digits and one letter use `seg.runCode` (hu `{n} pálya`, en `Run {n}`); anything else is returned as it is. `segmentTitle` and `estimateTitle` use it for their name. `SegmentTracks` writes `formatDate(r.date, lang) ?? t('seg.trackUndated')`.

- [ ] **Step 1: Failing tests:** in hu/en: `'2'` gives `2. pálya`/`Run 2`; `'8b'` gives `8b pálya`/`Run 8b`; `'18 · Märchenwald'`, `'Cir'`, `'4er'`, `'Hang'`, `''` come back unchanged. `segmentTitle({...BASE, run: '2'}, hu)` is `2. pálya`. A track dated `2025-02-14` in English shows `14 February 2025` and not `2025-02-14`; two tracks of one date still get their short ids.
- [ ] **Step 2:** See them fail. **Step 3:** Implement. **Step 4:** Full checks. **Step 5: Commit** (`Slope cards: "Run 2" for a bare number, one way to write dates`).

### Task 2: "Route here" on the slope cards

**Files:**
- Modify: `frontend/src/components/MapView.tsx`, `SkiMap.tsx`, `SegmentSheet.tsx`, `DescentSheet.tsx`, `EstimateSheet.tsx`, their tests, `frontend/e2e/smoke.mjs`
- Create: `frontend/src/components/RouteHereButton.tsx`

**Interfaces:**
- `MapView`: `onSegment(id: string | null, at: LatLon | null)`, `onDescent(d: number | null, at: LatLon | null)`, `onEstimate?(e: Estimate | null, at: LatLon | null)`, `at` being the tapped point as `[lat, lon]`, null with a null first argument.
- `SkiMap`: state `tapAt: LatLon | null` (set by those three and by `dropPin`; Task 3 uses it), and `routeTo(at: LatLon)`, which does what `routeFromMe` does today; `routeFromMe` calls it.
- `RouteHereButton({onRouteHere}: {onRouteHere?: () => void})`: `<Button full>` with `pin.routeHere`, or null without the callback. The three sheets take `onRouteHere?: () => void` and pass it as `BottomSheet`'s `footer`. The footer is left out (undefined) without the callback, while the numbers load, and after an error.
- `SkiMap` passes `onRouteHere` only when `hasRoutes(manifest) && tapAt`.

- [ ] **Step 1: Failing tests:** `RouteHereButton` renders `Útvonal ide` with a callback and nothing without one. Export a `cardFooter(ready: boolean, onRouteHere?: () => void)` from the same file and test: ready with callback gives an element, not ready or no callback gives `undefined`.
- [ ] **Step 2:** See them fail. **Step 3:** Implement.
- [ ] **Step 4: Smoke step** (extend the segment card step near line 1501, both sizes): on the card, press "Route here"; the route window opens with its end set to within 30 m of the tapped point; closing it shows the slope card again. Check the button is at least 44 px high.
- [ ] **Step 5:** Full checks. **Commit** (`Slope cards: Route here`).

### Task 3: The tapped place stays in view

**Files:**
- Create: `frontend/src/map/keepInView.ts`, `frontend/src/map/keepInView.test.ts`, `frontend/src/components/useKeepInView.ts`
- Modify: `frontend/src/components/BottomSheet.tsx`, the three slope sheets and `PinCard.tsx` (hand `onBox` through), `SkiMap.tsx`, `frontend/e2e/smoke.mjs`

**Interfaces:**
- `BottomSheet` gains `onBox?: (box: SheetBox | null) => void` with `interface SheetBox {left: number; top: number; width: number}` (exported from `map/keepInView.ts`): called once open, on every size change (`ResizeObserver`, as `useBarHeight`), and with null on close. The opening animation moves the sheet with a transform, so take `top` from the parent's height minus `offsetHeight` and the CSS bottom, not from `getBoundingClientRect` during it.
- `KEEP_MARGIN = 72`; `panFor(p: {x: number; y: number}, view: {w: number; h: number}, sheet: SheetBox, topInset: number): [number, number] | null`, the `panBy` offset or null when nothing needs to move.
- `useKeepInView(map: maplibregl.Map | null, at: LatLon | null, box: SheetBox | null, o: {topInset: number; off: boolean}): void`.

`panFor`: when the sheet is as wide as the view (phone), only y counts: the free band goes from `topInset + 72` to `sheet.top - 72`. Outside it, move to the nearer edge; when the band is empty, move to the middle between `topInset` and `sheet.top`. When the sheet is narrower (laptop), only x counts, and only for a point lower than `sheet.top - 72`: beyond `sheet.left - 72`, move to it.

`useKeepInView`: runs `panFor` for a new `at` and again when the box changes, until the first `dragstart`, `zoomstart` or `rotatestart` that has an `originalEvent`; a new `at` arms it again. Does nothing while `off`. It calls `map.panBy(offset, {duration: 250})`. `SkiMap` passes `off: following`, and `topInset` 120 on phones and 72 from 640 px.

- [ ] **Step 1: Failing tests**

```ts
const phone = {w: 390, h: 844}, card = {left: 0, top: 338, width: 390};
const wide = {w: 1280, h: 800}, side = {left: 892, top: 300, width: 380};
it.each([
    [{x: 200, y: 398}, phone, card, 120, [0, 132]],     // the slope the review tapped
    [{x: 200, y: 200}, phone, card, 120, null],
    [{x: 200, y: 130}, phone, card, 120, [0, -62]],
    [{x: 200, y: 250}, {w: 568, h: 320}, {left: 0, top: 128, width: 568}, 120, [0, 126]],   // no free band: the middle, 124
    [{x: 1000, y: 500}, wide, side, 72, [180, 0]],
    [{x: 1000, y: 200}, wide, side, 72, null],          // above the card
    [{x: 500, y: 500}, wide, side, 72, null],
])('%o', (p, view, sheet, top, want) => expect(panFor(p, view, sheet, top)).toEqual(want));
```
- [ ] **Step 2:** See them fail. **Step 3:** Implement the function, the prop and the hook.
- [ ] **Step 4: Smoke** (390x844 and 1280x800): tap a slope section low on the screen; once the card has settled, the tapped point projected again is above the card's top (phone) or left of it (laptop). Then drag the map by 150 px with the card open and open "Ski days here" or wait for the card to change: the centre stays where the drag left it.
- [ ] **Step 5:** Full checks. **Commit** (`Map: the tapped slope stays in view above its card`).

### Task 4: Ski days and reporting at the end, folded

**Files:**
- Modify: `frontend/src/components/SegmentSheet.tsx`, `DescentSheet.tsx`, `frontend/src/i18n.tsx`, their tests, `frontend/e2e/smoke.mjs` (lines near 2985 and 3181–3254)

**Interfaces:** `SegmentTracks` gains `open: boolean` and `onOpen: (open: boolean) => void`; `SegmentSheet` holds that state. String `seg.daysHere`: hu `Síelős napok itt`, en `Ski days here`; `seg.tracks` goes.

Rules: the row is a button of at least 44 px with `aria-expanded`, the label, the number of ski days (`tracks.length`) and `ChevronIcon` turned by 90° when open. The list is in the page only while open. It closes when another section is opened, not when the report window covers the card (`kept`), and never while one of its tracks is shown on the map. It stays the last thing in the card. In `DescentBody`, "Report this ski day" becomes `variant="plain"`, still last.

- [ ] **Step 1: Failing tests:** closed: the markup has `Síelős napok itt`, `3` and `aria-expanded="false"`, and no `STRINGS.hu['seg.trackShow']`; open: the rows with Show and Report as today; no tracks: nothing. Move the state rule into `keepsOpen(o: {sameSection: boolean; kept: boolean; showing: boolean}): boolean` and test its cases: another section false, covered true, showing true.
- [ ] **Step 2:** See them fail. **Step 3:** Implement. **Step 4:** In the smoke test, open the row before pressing Show or Report, and after the report window closes check the row is still open. Run those steps. Full checks. **Step 5: Commit** (`Slope card: ski days and reporting in one closed row at the end`).

### Task 5: Black samples show on dark

**Files:** Modify `frontend/src/ui/StatTile.tsx`, `frontend/src/components/Legend.tsx`; tests `frontend/src/ui/parts.test.tsx`, `frontend/src/components/Legend.test.tsx`

**Interfaces:** Produces `SWATCH_RING = 'shadow-[0_0_0_1px_var(--field-border)]'`, exported from `StatTile.tsx`. Used on the tile's sample, on the eight cells of `PisteBar`, on the laptop key's samples and on both `MiniStrip` forms. `--field-border` already meets 3:1 on the surfaces (`tokens.test.ts`).

- [ ] **Step 1: Failing tests:** the markup of a `StatTile` with a sample, and of `LayersSheet` and `Legend` in the piste layer, contains `SWATCH_RING` (eight times in `PisteBar`).
- [ ] **Step 2:** See them fail. **Step 3:** Implement. **Step 4:** Look at the slope card and the key in dark and light at 390 px, twice the pixel density. Full checks. **Step 5: Commit** (`Colour samples: a thin ring, so black shows on dark`).
