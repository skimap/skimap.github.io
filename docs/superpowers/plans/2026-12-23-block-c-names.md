# Block C, step 11: slope and lift names

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** the map writes the names of slopes and lifts along their lines, each with its own switch.

**Architecture:** two symbol layers and one thin line layer over the `names` layer that `europe.pmtiles` already carries (Block A; the contract is in the docstring of `tools/europe.py`). Two switches in the Layers panel, remembered on the device.

**Tech Stack:** React + TypeScript, MapLibre style layers.

**Spec:** `docs/superpowers/specs/2026-12-22-map-rotation-names-design.md`, "Decisions: names".

## Global Constraints
- Phones first (375 px), laptop from 640 px. Touch targets at least 44 px.
- Every user-facing string in hu and en in `frontend/src/i18n.tsx`. Colours from tokens or the map's own colour constants (`frontend/src/legend.ts`), none written inline elsewhere. No new dependencies.
- Slopes from zoom 14, lifts from zoom 13. Text along the line; names that would overlap are left out by MapLibre (no `text-allow-overlap`).
- Both switches start on and are remembered on the device. The Studio map does not change.
- Tests are pure functions and static markup (no DOM test environment). Test first.

## Review Focus
1. The live map still has tiles without a `names` layer (before the first build): no error on screen, no crash, the switches do nothing.
2. A name in Cyrillic or Greek, or with ő and ű: it is drawn, also offline in a saved area.
3. The map is turned upside down: names stay readable (`text-keep-upright`).
4. localStorage is blocked or holds nonsense: both names on.
5. A day or a report is shown, or a slope section is selected: names step back and never cover the shown line's own colours more than the other layers do.

---

### Task 1: The layers and the switches

**Files:**
- Create: `frontend/src/map/names.ts` (the layers, the stored choice), `frontend/src/map/names.test.ts`
- Modify: `frontend/src/map/style.ts` (`buildStyle` takes `names`), `frontend/src/map/style.test.ts`, `frontend/src/components/MapView.tsx`, `frontend/src/components/SkiMap.tsx`, `frontend/src/components/Legend.tsx` + test, `frontend/src/legend.ts` (colour constants), `frontend/src/i18n.tsx`, `frontend/src/offline/areas.ts` (glyph ranges)

**Interfaces (produces):**
```ts
export interface NamesShown { runs: boolean; lifts: boolean }
export const NAMES_ON: NamesShown                       // both true
export function storedNames(raw: string | null): NamesShown      // anything unreadable gives NAMES_ON
export function nameLayers(shown: NamesShown, light: boolean, dimmed: boolean): LayerSpecification[]   // 'lift-lines', 'run-names', 'lift-names'
export function namesPaint(dimmed: boolean): Record<'lift-lines' | 'run-names' | 'lift-names', [string, number]>
```
- `localStorage` key `skimap.names`, value `{"runs":true,"lifts":true}`.
- `buildStyle(..., names: NamesShown = NAMES_ON)` as the last parameter. The live map changes visibility with `setLayoutProperty` and the fade with `setPaintProperty` (as `MapView` does for the other layers); it does not rebuild the style.
- `lift-lines`: source `europe`, source-layer `names`, `kind` = `lift`, minzoom 13, thin solid grey (`LIFT_COLOR` or a lighter constant beside it, about 1 px at zoom 14), under the dashed estimate lines and every track, so a lift with a recorded ride keeps its dashed look on top. It follows the "Lift names" switch.
- `run-names` / `lift-names`: `symbol-placement: line`, `text-field` the `name`, font stack `['Noto Sans Medium']`, size about 12 at zoom 14 growing to 14 at zoom 17, `text-max-angle` 35, `text-keep-upright`, a white halo of 1.5 px, dark ink for slopes and the lift grey (darkened to at least 4.5:1 on snow) for lifts. Runs with a name over 40 characters are cut by the data, not here: do nothing.
- Order: above every track, surface and arrow layer, below the place names of the basemap (so a village name wins a place) and so below the route's own layers, which are added on top later.
- Shown in the piste and sun views, hidden in the heat view. `dimmed` (a day, a report, a selected descent's highlight or a selected section, the same condition the wash fades on, plus a selected section) puts them at 0.35 opacity.
- The Layers sheet (phone) and the open legend panel (laptop) get two `SwitchRow`s: `names.runs` "Slope names" / "Pályanevek", `names.lifts` "Lift names" / "Liftek nevei". They are shown only in views that draw names and only when `manifest.europe` exists.
- Offline: `GLYPH_RANGES` for `Noto Sans Medium` also gets `880-1023` (Greek) and `1024-1279` (Cyrillic).

- [ ] **Step 1: failing tests**: layer order and zooms; both switches off -> three layers `visibility: none`; only lifts off -> `lift-lines` and `lift-names` none, `run-names` visible; heat view -> none visible; `storedNames(null | '{' | '{"runs":0}' | '{"runs":false,"lifts":true}')`; no `europe` in the manifest -> none of the layers; the two switches in the sheet's markup with their state; hu and en strings.
- [ ] **Step 2: see them fail. Step 3: implement. Step 4: full vitest and tsc. Step 5: commit** (`Map: slope and lift names, each with its own switch`).

### Task 2: The smoke test reads the names

**Files:** Modify `frontend/e2e/smoke.mjs`

- [ ] **Step 1:** a step `names` (also run with `--only names`) at 390x844 and 1280x800: at Kaprun, zoom 15, wait for rendered features of `run-names` and `lift-names`; turn the map by 120 degrees and check they are still there; switch each kind off in the Layers panel (phone: the sheet; laptop: the legend panel), check its features are gone and the other's are not, reload and check the choice is remembered; switch both on again. Skipped with a printed line when the site's tiles have no `names` layer. It saves one screenshot per size.
- [ ] **Step 2:** run it on the controller's site, `rm -rf /tmp/skimap-e2e-*`, commit (`Smoke: slope and lift names`).
