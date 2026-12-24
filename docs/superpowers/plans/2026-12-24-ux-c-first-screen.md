# UX Block C (a first screen that explains itself) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A newcomer sees recorded resorts, one sentence that says what this is, and a map that is not covered by its own key.

**Architecture:** The opening camera is a bounding box given to MapLibre at construction. Whether the key starts open is a pure rule in `barLayout.ts`. The welcome sentence is one more kind of the status line, last in its order, so it can never cover something that matters.

**Tech Stack:** React 18, TypeScript, MapLibre GL 5.24, vitest.

**Spec:** `docs/superpowers/specs/2026-12-24-ux-review-changes-design.md`, part C.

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

1. A link to a pin, a route, a group or a view opens exactly there, without the welcome sentence. (Tasks 1, 3)
2. Storage is blocked (private window): the app starts, and the sentence can still be closed for this visit. (Task 3)
3. A phone turned sideways and back, or a laptop window made narrow: the key the person opened or closed stays as they left it. (Task 2)
4. A link with a broken zoom (`#12.5.3/…`, `#25/…`) still falls back to the opening view and never throws. (Task 1)
5. With the search route button gone, planning a route is still reachable on every phone screen, and the smoke test finds it. (Task 4)

---

### Task 1: The opening view, and links with a zoom like 12.5

**Files:**
- Modify: `frontend/src/components/MapView.tsx`, `frontend/src/map/hash.ts`, `frontend/src/components/barLayout.ts`
- Test: `frontend/src/map/hash.test.ts`, `frontend/src/components/barLayout.test.ts`

**Interfaces:**
- `MapView` drops `DEFAULT_VIEW` for `OPENING_BOUNDS: [[number, number], [number, number]] = [[9.7, 46.4], [14.2, 47.6]]` (24 of the 35 recorded resorts) and passes, without a view in the address, `bounds: OPENING_BOUNDS, fitBoundsOptions: {maxZoom: 6.5, padding: openingPadding(innerWidth, innerHeight)}`.
- `barLayout.ts` produces `legendStartsOpen(w: number, h: number): boolean` (`w >= 1024 && h >= 700`) and `openingPadding(w: number, h: number): {top: number; right: number; bottom: number; left: number}`: `{top: 60, right: 20, bottom: 40, left: 300}` when the key starts open, else `{top: 60, right: 10, bottom: 80, left: 10}`.
- `parseHash` accepts a zoom with decimals and keeps it (`zoom: 12.5`); more than 19 is still null. `hashFor` still writes whole numbers. `isSameView` compares through `hashFor`, so it needs no change.

- [ ] **Step 1: Failing tests:** `parseHash('#12.5/47.2/12.69')` gives `{zoom: 12.5, center: [47.2, 12.69], layer: undefined}`; `'#12.5.3/47.2/12.69'`, `'#25/47.2/12.69'`, `'#19.5/47.2/12.69'`, `'#/47.2/12.69'` give null. `legendStartsOpen`: 1440x900 and 1024x768 true; 844x390, 768x1024, 1280x600, 390x844 false. `openingPadding(1440, 900).left` is 300, `openingPadding(390, 844).left` is 10.
- [ ] **Step 2:** See them fail. **Step 3:** Implement.
- [ ] **Step 4:** Smoke: at 390x844 and 1280x800 with no address part, Kaprun `[12.69, 47.2]` and Ischgl `[10.32, 46.98]` project inside the canvas, and at 1280x800 right of the key's right edge. `#12.5/47.2/12.69` centres there. Full checks.
- [ ] **Step 5: Commit** (`Start: opens on the recorded Alpine resorts; links may carry a zoom like 12.5`).

### Task 2: The key starts closed where it would cover the map

**Files:** Modify `frontend/src/components/Legend.tsx`; test `frontend/src/components/Legend.test.tsx`

**Interfaces:** Consumes `legendStartsOpen` from Task 1, once, as the initial value of `open`. Later size changes never touch `open`.

While closed, the card shows `<MiniStrip layer={layer}/>` before the button that opens it, so the key can be found. The strip sits inside that button, whose label stays `legend.show`; the button's hit area is at least 44 px.

- [ ] **Step 1: Failing tests** (the test's `matchMedia` stub says wide; stub `innerWidth` and `innerHeight`): at 1440x900 the markup has `STRINGS.hu['legend.contours']`; at 844x390 and 768x1024 it has not, and has the strip and `STRINGS.hu['legend.show']`.
- [ ] **Step 2:** See them fail. **Step 3:** Implement. **Step 4:** `grep -n "legend" frontend/e2e/smoke.mjs`: steps that expect the open key on a tablet size open it first. Look at 844x390, 768x1024 and 1440x900. Full checks. **Step 5: Commit** (`Colour key: starts closed on small screens`).

### Task 3: One sentence, once

**Files:**
- Create: `frontend/src/welcome.ts`, `frontend/src/welcome.test.ts`
- Modify: `frontend/src/components/StatusLine.tsx` + test, `frontend/src/components/SkiMap.tsx`, `frontend/src/i18n.tsx`, `frontend/e2e/smoke.mjs`

**Interfaces:**
- `WELCOMED_KEY = 'skimap.welcomed'`; `shouldWelcome(seen: string | null, url: {search: string; hash: string}): boolean` (true only when `seen` is null and both parts are empty); `markWelcomed(): void` (stores `'1'`; storage errors are swallowed).
- `pickStatus` gains `welcome?: boolean`, after `offline`: `{kind: 'welcome'}`. `WelcomeLine({text, onClose}: {text: string; onClose: () => void})`: the text on up to three lines and an X `IconButton` with the label `sheet.close`.
- `welcome.text`: hu `Nézd meg, milyen meredekek valójában a sípályák, felvett síelős napok alapján. Válassz egy síterepet!`, en `See how steep ski slopes really are, from recorded ski days. Pick a ski area to start.`

`SkiMap` works `shouldWelcome` out once, from the address before anything rewrites it (beside `opening`). The line goes and `markWelcomed` runs when: the X is pressed, a ski area is chosen in the search, or a `moveend` finds the map at zoom 10 or closer. Until one of these happens it comes back on the next visit.

- [ ] **Step 1: Failing tests:** `shouldWelcome(null, {search: '', hash: ''})` true; with `'1'`, with `'?pin=47.2,12.69'`, with `'#14/47.2/12.69'` false. `pickStatus({..., offline: true, welcome: true})` is offline; with only `welcome` it is `{kind: 'welcome'}`. `markWelcomed` does not throw when `localStorage.setItem` throws. `WelcomeLine` holds the text and a button named `Bezárás`.
- [ ] **Step 2:** See them fail. **Step 3:** Implement.
- [ ] **Step 4: Smoke step `welcome`** (390x844, 844x390 and 1280x800): a first visit shows it, nothing overlaps the map controls, the X hides it, and after a reload it stays away; a first visit to `#14/…` never shows it. Full checks.
- [ ] **Step 5: Commit** (`Start: one sentence that says what the map shows, once`).

### Task 4: One route button on phones

**Files:** Modify `frontend/src/components/SkiMap.tsx`, `frontend/e2e/smoke.mjs` if a phone step uses `search-route`

- [ ] **Step 1:** In the smoke test's phone checks, add: `search-route` is absent at 390x844 and `bottom-route` is there and opens "Plan a route"; at 1280x800 `search-route` is there. Run: the first fails.
- [ ] **Step 2:** `onRoute={wide && hasRoutes(manifest) ? openRoute : undefined}`.
- [ ] **Step 3:** The smoke step passes; `rm -rf /tmp/skimap-e2e-*`. Full checks. **Commit** (`Phones: one route button, in the bottom bar`).
