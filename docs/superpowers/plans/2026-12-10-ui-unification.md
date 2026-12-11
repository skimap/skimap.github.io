# One look for siterkep.hu Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every screen of the web app built from one token set and a few shared parts, in light and dark, with three map controls (Layers, Locate, More) and one status line.

**Architecture:** Tokens are CSS custom properties in `src/index.css` (light on `:root`, dark under `prefers-color-scheme: dark`) exposed as Tailwind theme names. Shared parts live in `src/ui/`. `BottomSheet` becomes the one sheet with a built-in header, sizes and footer. The top-bar buttons collapse into `MapControls` plus a `More` sheet; chips and banners render through one `StatusLine`. A source-scanning unit test keeps raw colours out of components.

**Tech Stack:** React 18, TypeScript, Tailwind 3, MapLibre, react-select, Vite, vitest (no jsdom: components are tested with `renderToStaticMarkup`), Playwright smoke at `frontend/e2e/smoke.mjs`.

**Spec:** `docs/superpowers/specs/2026-12-10-ui-unification-design.md`

## Global Constraints

- No new runtime or dev dependencies.
- Phones first: everything must work at 375–390 px wide; from 640 px (`sm:` / `useWide()`) the wide layout applies.
- Components never contain raw colours: no hex, no `rgb(`/`rgba(` literals, no Tailwind palette colour classes (`gray-`, `blue-`, `red-`, `green-`, `amber-`, `slate-`, `text-white`, `bg-white`, `text-black`, `bg-black`). Data colours (pistes, heat, sun, lifts) stay in `src/legend.ts` and `src/map/style.ts` and are passed as inline styles.
- Token values, type scale, radii and spacing exactly as in the spec's "Tokens" section.
- Every new string is added to both `hu` and `en` in `src/i18n.tsx`; sentence case in both.
- Map stays light in dark mode: nothing under `MapView`'s canvas or `map/style.ts` changes colour by appearance.
- Pinch zoom stays map-only: do not touch `ui/pageZoom.ts`, the viewport meta's `maximum-scale=1, user-scalable=no`, or `touch-action` in `index.css`.
- Ways out of every sheet: swipe down, Back, Escape, and the visible X (info sheets) or Cancel (task sheets). No sheet re-opens by itself.
- Tests: `cd frontend && npx vitest run`, `npx tsc --noEmit`, `npm run build`. Smoke: `cd frontend && node e2e/smoke.mjs --site /tmp/claude-0/s/548310603789/scratchpad/site-net` (never `--live`), then `rm -rf /tmp/skimap-e2e-*`; leave no servers running.
- Commits: stage files by explicit path only (never `git add -A`, `.` or a directory); end every message with
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_01KeF8sb4qbdJBdhaePyNKmQ`; push to `claude/clever-gates-kci1fs` after each commit.

## Review Focus

- Hungarian at 390 px: More rows, segmented controls (route mode, layers, sun days) and sheet titles must not overflow or wrap mid-word with the longer Hungarian labels. Owner: Task 4 and Task 6 (smoke runs a hu pass).
- Larger text (`--ts` 1.5): the top area (search, status line, controls) and an open sheet must not overlap or clip. Owner: Task 7.
- Back after opening from More: More → Route, then Back closes Route and leaves no sheet (More does not come back). Owner: Task 4 (`sheets.test.ts`).
- Following a route while opening Layers or More: closing them shows the follow bar again, Back order unchanged. Owner: Task 4 (`sheets.test.ts`).
- No live server (`VITE_LIVE_URL` unset): More has no Group row, status line never shows group items, nothing else moves. Owner: Task 4 (unit test on `moreRows`).

---

### Task 1: Tokens, text scale and the colour guard

**Files:**
- Modify: `frontend/src/index.css`, `frontend/tailwind.config.js`, `frontend/index.html`, `frontend/src/main.tsx`
- Create: `frontend/src/ui/textScale.ts`, `frontend/src/ui/textScale.test.ts`, `frontend/src/ui/colourGuard.ts`, `frontend/src/ui/colourGuard.test.ts`, `frontend/src/ui/migrated.ts`

**Interfaces:**
- Produces: Tailwind colour names `surface`, `surface-2`, `ink`, `ink-2`, `ink-3`, `separator`, `field-border`, `accent`, `accent-text`, `accent-tint`, `danger`, `warn`, `ok`, `mine`, `live`, `on-live`, `on-live-2` (each `var(--<name>)`); box shadow `sheet` (`0 -2px 12px var(--scrim-shadow)`) and `control` (`0 2px 8px var(--scrim-shadow)`); font sizes `title`, `headline`, `body`, `callout`, `subhead`, `footnote`, `caption`, `metric`, `metric-sm` with the spec's size/line pairs, each size written `calc(var(--ts) * Npx)` and line height `calc(var(--ts) * Mpx)`; radii `sm` 8px, `btn` 12px, `tile` 14px, `sheet` 20px.
- Produces: `textScaleFrom(px: number): number` (px/17 clamped to [1, 2]; non-finite → 1); `installTextScale(doc: Document): () => void` (adds a hidden probe styled `font: -apple-system-body`, sets `--ts` on `doc.documentElement`, re-reads on `visibilitychange` to visible, returns an uninstall function).
- Produces: `findRawColours(source: string): string[]` (each offending match: hex `#rgb/#rrggbb/#rrggbbaa`, `rgb(`/`rgba(`, and the palette classes listed in Global Constraints); `MIGRATED: string[]` in `ui/migrated.ts`, paths relative to `frontend/src`, starting with `['ui/textScale.ts', 'ui/colourGuard.ts']`.

- [ ] **Step 1: Write failing tests**
  - `textScale.test.ts`: `textScaleFrom(17)` is 1; `textScaleFrom(25.5)` is 1.5; `textScaleFrom(16)` is 1; `textScaleFrom(40)` is 2; `textScaleFrom(NaN)` is 1.
  - `colourGuard.test.ts`: `findRawColours('className="text-[#4a5263]"')` has length 1; `findRawColours("bg-gray-100 text-blue-600")` has length 2; `findRawColours('bg-surface text-ink-2 rounded-btn')` is empty; `findRawColours("style={{background: c}}")` is empty; and the guard test: for every path in `MIGRATED`, reading `src/<path>` with `fs` gives `findRawColours` = `[]`.
- [ ] **Step 2: Run** `cd frontend && npx vitest run src/ui` — Expected: FAIL (modules missing).
- [ ] **Step 3: Implement**
  - `index.css`: `:root { color-scheme: light dark; --ts: 1; ... }` with every light token from the spec table and `--scrim-shadow`; `@media (prefers-color-scheme: dark) { :root { ...dark values } }`; `@keyframes sheet-in` (translateY(100%) → 0, 300 ms ease-out) as class `sheet-enter`, and `@media (prefers-reduced-motion: reduce) { .sheet-enter { animation: none } }`; a `.glass` class (surface at 92% via `color-mix(in srgb, var(--surface) 92%, transparent)` plus `backdrop-filter: blur(20px)`), solid `var(--surface)` under `@media (prefers-reduced-transparency: reduce)` and where `backdrop-filter` is unsupported; restyle the MapLibre attribution rules to `var(--surface)`/`var(--ink)`/`var(--scrim-shadow)`; `body { font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: var(--ink) }`.
  - `tailwind.config.js`: the names above in `theme.extend`.
  - `index.html`: replace the single theme-color with `<meta name="theme-color" media="(prefers-color-scheme: light)" content="#ffffff">` and dark `#1c2331`; keep the viewport meta exactly.
  - `main.tsx`: call `installTextScale(document)` next to `blockPageZoom()`.
  - Check the dark pairs with `node /root/.claude/skills/apple-design/scripts/contrast.mjs` (read its usage first): ink, ink-2, ink-3, accent-text, danger, warn, ok on surface and surface-2 in dark; ink-3 must reach 4.5:1 on surface, field-border 3:1 on surface. Adjust failing dark values and put the final numbers in the commit message body.
- [ ] **Step 4: Run** `npx vitest run && npx tsc --noEmit && npm run build` — Expected: all pass.
- [ ] **Step 5: Commit** "feat(ui): colour, type and radius tokens with dark values, text that follows the phone's size, and a raw-colour guard".

### Task 2: Shared parts

**Files:**
- Create in `frontend/src/ui/`: `Button.tsx`, `Segmented.tsx`, `SwitchRow.tsx`, `StatTile.tsx`, `List.tsx`, `field.ts`, `icons.tsx`, and `parts.test.tsx`
- Modify: `frontend/src/ui/migrated.ts` (add every new file)

**Interfaces:**
- Consumes: Task 1 Tailwind names.
- Produces:
  - `type ButtonVariant = 'primary' | 'secondary' | 'destructive' | 'destructive-confirm' | 'plain'`; `buttonClass(variant: ButtonVariant, opts?: {full?: boolean; small?: boolean}): string` (full = `w-full min-h-[50px]`, small = `min-h-[44px] px-4`; all get `rounded-btn font-semibold text-body`, an `active:` pressed state, `disabled:opacity-40 disabled:cursor-default`, and `focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent`); `Button(props: ButtonHTMLAttributes & {variant?: ButtonVariant; full?: boolean; small?: boolean})` defaulting to `type="button"`, `variant="primary"`.
  - `IconButton({label, onClick, children, variant?: 'sheet' | 'map', pressed?: boolean})`: 44 px; `sheet` = round on surface-2, `map` = transparent inside a `.glass` group; `aria-label` and `title` = label.
  - `Segmented<T extends string>({options: {value: T; label: string}[], value: T, onChange: (v: T) => void, label: string})`: `role="radiogroup"` with `aria-label`, each option a `<button role="radio" aria-checked>`; equal widths (`flex-1 min-w-0`), 44 px, track `bg-surface-2 rounded-btn p-[2px]`, selected `bg-surface text-ink shadow-control rounded-full`, labels truncate with ellipsis rather than wrap.
  - `SwitchRow({label, checked, onChange, detail?: string})`: a `<button role="switch" aria-checked>` row, 44 px min, label left, a 51×31 track right (accent when on, separator when off).
  - `StatTile({label, value, unit?, swatch?: string})`: `bg-surface-2 rounded-tile`, label `text-subhead text-ink-2`, value `text-metric tabular-nums`, swatch as inline style.
  - `ListGroup({label?: string, children})` (optional section label in footnote 600 uppercase, then a `bg-surface-2 rounded-tile` list with separators); `ListRow({icon?: ReactNode, title: string, value?: string, chevron?: boolean, onClick?: () => void, tone?: 'default' | 'accent' | 'danger', testId?: string})` (a `<button>` when `onClick`, else a `<div>`; 44 px min; title headline-weight body text).
  - `fieldClass: string` (16 px text, 44 px tall, `border border-field-border rounded-btn bg-surface text-ink`, focus ring as buttons, placeholder `placeholder:text-ink-3`).
  - `icons.tsx`: 24-grid, 2 px stroke, `stroke="currentColor"`, round caps/joins, each `({size = 22}) => JSX`: `LayersIcon`, `LocateIcon`, `LocateFilledIcon`, `MoreIcon`, `CloseIcon`, `RouteIcon`, `GroupIcon`, `OfflineIcon`, `LinkIcon`, `LanguageIcon`, `InfoIcon`, `ChevronIcon`, `StopIcon`. All `aria-hidden="true"`.
- [ ] **Step 1: Write failing tests** in `parts.test.tsx` with `renderToStaticMarkup`: `buttonClass('primary')` contains `bg-accent` and `focus-visible:outline`; `Button` renders `type="button"`; `Segmented` with 3 options and value `b` renders `role="radiogroup"`, three `role="radio"` and exactly one `aria-checked="true"` on the `b` option; `SwitchRow checked` renders `role="switch"` and `aria-checked="true"`; `StatTile` renders its value inside an element with `tabular-nums`; `ListRow` with `onClick` renders a `<button` and without renders no `<button`; `IconButton label="Close"` renders `aria-label="Close"`; and `findRawColours` of each new file's source is empty (covered by the guard once `migrated.ts` lists them).
- [ ] **Step 2: Run** `npx vitest run src/ui` — Expected: FAIL.
- [ ] **Step 3: Implement** the files with the signatures above.
- [ ] **Step 4: Run** `npx vitest run && npx tsc --noEmit` — Expected: pass.
- [ ] **Step 5: Commit** "feat(ui): shared button, segmented control, switch row, stat tile, list rows, field and icons".

### Task 3: One sheet

**Files:**
- Modify: `frontend/src/components/BottomSheet.tsx`, `frontend/src/components/BottomSheet.test.tsx`, `frontend/src/ui/sheetDrag.ts`, `frontend/src/ui/sheetDrag.test.ts`, every caller of `BottomSheet`: `DescentSheet.tsx`, `SegmentSheet.tsx`, `RouteSheet.tsx`, `GroupSheet.tsx`, `LinkSheet.tsx`, `OfflineSheet.tsx`, `PinCard.tsx`, `MeetSetCard.tsx`, `InfoSheet.tsx`, `SunSheet.tsx`, `Legend.tsx`; `frontend/src/i18n.tsx`; `frontend/src/ui/migrated.ts`

**Interfaces:**
- Consumes: Task 2 `IconButton`, `CloseIcon`, `buttonClass`.
- Produces: `BottomSheet(props: {open: boolean; onClose: () => void; title: string; subtitle?: ReactNode; kind?: 'info' | 'task'; cancelLabel?: string; size?: 'card' | 'resizable'; footer?: ReactNode; lift?: number; children?: ReactNode})`. `title` is the visible `<h2>` (text-title) and the dialog's `aria-label`. `kind='info'` (default): trailing `IconButton` X labelled `t('sheet.close')`. `kind='task'`: a leading plain button `cancelLabel ?? t('sheet.cancel')` calling `onClose`, no X. `size='card'` (default): max 60% (minus lift) as today, no grabber. `size='resizable'`: grabber (36×5, `bg-separator`, a `<button aria-label={t('sheet.resize')}>` 44 px tall hit area) and two detents, medium `50dvh` (with `vh` fallback) and large `85dvh`; it opens at medium. `footer` renders in a pinned area at the bottom of the sheet with the safe-area padding (the body scrolls above it). The `label` and `tall` props are removed. The sheet gets class `sheet-enter`, `bg-surface text-ink rounded-t-sheet shadow-sheet`, side padding 16 px; from 640 px it stays the 380 px floating card bottom right (detents do not apply there: max 85%).
- Produces: `detentAfterDrag(detent: 'medium' | 'large', dy: number, sheetHeight: number, velocity: number): 'medium' | 'large' | 'close'` in `ui/sheetDrag.ts` (dy < 0 means up): from medium, an upward drag past 15% of the height or upward velocity above 0.5 px/ms → large; a downward release that `releaseCloses` accepts → close; from large, a downward drag past 15% or downward velocity above 0.5 → medium (never straight to close); otherwise unchanged.
- New i18n keys: `sheet.cancel` (Mégse / Cancel), `sheet.resize` (Méret váltása / Resize).

- [ ] **Step 1: Write failing tests**
  - `sheetDrag.test.ts`: `detentAfterDrag('medium', -200, 400, 0)` → `'large'`; `detentAfterDrag('medium', -20, 400, -0.8)` → `'large'`; `detentAfterDrag('large', 100, 700, 0)` → `'medium'`; `detentAfterDrag('large', 600, 700, 2)` → `'medium'`; `detentAfterDrag('medium', 300, 400, 0)` → `'close'`; `detentAfterDrag('medium', 10, 400, 0)` → `'medium'`.
  - `BottomSheet.test.tsx` (replace the `tall` tests): `title="Route"` renders `<h2` containing `Route` and `aria-label="Route"`; default renders a button `aria-label="Close"` and no `Cancel`; `kind="task"` renders `Cancel` and no `aria-label="Close"`; `size="resizable"` renders `aria-label="Resize"` and `max-h-[50dvh]`; default renders no `aria-label="Resize"`; `footer={<b>go</b>}` renders `go` after the body; existing lift and safe-area tests keep passing with the new padding values updated.
- [ ] **Step 2: Run** `npx vitest run src/components/BottomSheet.test.tsx src/ui/sheetDrag.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `BottomSheet` and `detentAfterDrag`. Drag handling: the existing pull-to-close logic starts on the grabber and header always, and on the body only when it is scrolled to the top; a resizable sheet passes the release to `detentAfterDrag`, a card sheet keeps `releaseCloses`. Tapping the grabber toggles medium/large. Then update every caller: delete its own title `<h2>`/header row and its `pr-12`/`pr-14` spacing, pass `title`, and pass `kind="task"` for `PinCard` (when editable), `MeetSetCard` and the join card; `size="resizable"` for `InfoSheet`, `RouteSheet`, `GroupSheet`, `OfflineSheet`. Each caller's existing tests are updated only where they asserted the removed header markup. Add `components/BottomSheet.tsx` and `ui/sheetDrag.ts` to `MIGRATED`.
- [ ] **Step 4: Run** `npx vitest run && npx tsc --noEmit && npm run build` — Expected: pass.
- [ ] **Step 5: Commit** "feat(ui): one sheet with a built-in header, task and info kinds, card and resizable sizes, and a pinned footer".

### Task 4: Three map controls, the More and Layers sheets, and one status line

**Files:**
- Create: `frontend/src/components/MapControls.tsx`, `frontend/src/components/MoreSheet.tsx`, `frontend/src/components/MoreSheet.test.tsx`, `frontend/src/components/StatusLine.tsx`, `frontend/src/components/StatusLine.test.tsx`
- Modify: `frontend/src/components/sheets.ts`, `frontend/src/components/sheets.test.ts`, `frontend/src/components/SkiMap.tsx`, `frontend/src/components/Legend.tsx`, `frontend/src/components/LocateControl.tsx`, `frontend/src/components/OfflineChip.tsx`, `frontend/src/components/GroupChip.tsx`, `frontend/src/components/MeetBanner.tsx`, `frontend/src/i18n.tsx`, `frontend/e2e/smoke.mjs`, `frontend/src/ui/migrated.ts`
- Delete: `frontend/src/components/RouteControl.tsx`, `frontend/src/components/OfflineControl.tsx`, `frontend/src/components/GroupControl.tsx` (keep any non-button export it has by moving it to where it is used), and the `ShareControl`, `LangControl`, `InfoControl` functions in `SkiMap.tsx`

**Interfaces:**
- Consumes: Tasks 1–3.
- Produces:
  - `SheetId` gains `'more' | 'layers'`; `openSheet`/`closeSheet`/`backTarget` treat them like any other sheet (no special cases needed; the tests prove it).
  - `MapControls({onLayers, onMore, locate: ReactNode})`: one `.glass rounded-btn shadow-control` vertical group (horizontal from 640 px) of three 44 px `IconButton variant="map"`: Layers (`t('layers.title')`), the locate element passed in, More (`t('more.title')`), with 1 px `bg-separator` lines between; `data-testid="map-controls"`.
  - `type MoreRowId = 'route' | 'group' | 'offline' | 'link' | 'language' | 'about'`; `moreRows(o: {routes: boolean; live: boolean}): MoreRowId[]` returns, in this order, route (if routes), group (if live), offline, link, language, about.
  - `MoreSheet({open, onClose, rows: MoreRowId[], groupValue?: string, offlineValue?: string, onRow: (id: MoreRowId) => void})`: a card `BottomSheet` titled `t('more.title')` with one `ListGroup` of `ListRow`s (icon, label, value, chevron; Language shows the current language name as its value and switches language on tap without closing; every other row calls `onRow`, and `SkiMap` closes More by opening the chosen sheet, which replaces it). Each row has `testId` `more-<id>`.
  - `type StatusItem = {kind: 'meet'} | {kind: 'invite'} | {kind: 'group'} | {kind: 'offline'} | {kind: 'toast'; key: StringKey}`; `pickStatus(s: {toast: StringKey | null; meet: boolean; invite: boolean; group: boolean; offline: boolean}): StatusItem | null` with priority toast > meet > invite > group > offline.
  - `StatusLine({item, children})`: renders nothing for `null`; otherwise a `.glass rounded-btn shadow-control` strip, min 44 px, inside the top area's flex column (no absolute top offsets), max width `calc(100% - 56px)` on phones so it never runs under the controls; the content for each kind is the existing chip or banner body (MeetBanner keeps "Route there" and dismiss; GroupChip; OfflineChip; the invite renders `t('live.joinPending')` and opens the join card on tap; the toast renders its text with `role="status"`).
  - Layers: `Legend` no longer owns a sheet. On phones it renders a compact key bar at the bottom left (`.glass`, 44 px: the current layer name plus a mini colour strip for piste, gradient for heat, swatches for sun) that calls `onOpenLayers`; a new `LayersSheet` (in `Legend.tsx`) is a card `BottomSheet` titled `t('layers.title')` with a `Segmented` of the available layers (labels `LAYER_LABELS`) above the key for the chosen layer (the existing `PisteBar`/`SurfaceKeys`/`SunKey`/`HeatKey`). From 640 px the bottom-left panel stays, its layer buttons replaced by the same `Segmented` and its ⓘ/▾ toggle by an `IconButton` with `InfoIcon`/`ChevronIcon`. `Legend` props become `{layer, onLayerChange, hasHeat, hasSun?, hasSurface?, lift?, onOpenLayers: () => void}` plus exported `LayersSheet({open, onClose, layer, onLayerChange, hasHeat, hasSun, hasSurface})`.
  - `SkiMap`: top area = a flex column at `top-[calc(0.5rem+env(safe-area-inset-top))]`: row 1 the search; row 2 the `StatusLine` (left) and `MapControls` (right, aligned top). Opening Layers/More uses `show('layers')` / `show('more')`. The join card's auto-return effect (`joinCovered`) is removed: a pending invite shows as the `invite` status item instead, and `show('join')` still happens once when an invite first arrives. The toast moves into the status line.
  - New i18n keys (both languages): `layers.title` (Térképrétegek / Map layers), `more.title` (Továbbiak / More), `more.route` (Útvonal / Route), `more.group` (Csoport / Group), `more.offline` (Offline térképek / Offline maps), `more.link` (Link megosztása vagy megnyitása / Share or open a link), `more.language` (Nyelv / Language), `more.about` (A siterkep.hu-ról / About siterkep.hu), `more.sharing` (Megosztás / Sharing), `more.notSaved` (Nincs mentve / Not saved), `live.joinPending` (Meghívó vár / Invite waiting). `about` changes to the `more.about` text.
- [ ] **Step 1: Write failing tests**
  - `sheets.test.ts`: from `NO_SHEETS`, `openSheet(·,'more')` then `openSheet(·,'route')` gives `top: 'route'`, and `closeSheet(·,'route')` gives `top: null` (More does not return); with `{top: null, route: true, follow: true}`, `openSheet(·,'layers')` then `closeSheet(·,'layers')` gives back `{top: null, route: true, follow: true}`, and `backTarget` of the state with Layers open is `'close-top'`.
  - `MoreSheet.test.tsx`: `moreRows({routes: true, live: false})` equals `['route','offline','link','language','about']`; `moreRows({routes: false, live: true})` equals `['group','offline','link','language','about']`; rendering `MoreSheet` with all rows contains `data-testid="more-route"` and the title `More`.
  - `StatusLine.test.tsx`: `pickStatus` returns `toast` over everything, `meet` over `invite`, `group` over `offline`, and `null` when all are false; `StatusLine` with `null` renders `''`; its markup contains no `top-[calc(` (no hard-coded offset).
- [ ] **Step 2: Run** `npx vitest run src/components` — Expected: the new tests FAIL.
- [ ] **Step 3: Implement** as specified; `LocateControl` renders an `IconButton variant="map"` with `LocateIcon`/`LocateFilledIcon` so it fits inside `MapControls`. Restyle the moved chip and banner bodies with tokens. Add every file touched here to `MIGRATED`.
- [ ] **Step 4: Update the smoke test**: add `async function openFromMore(page, rowTestId)` that clicks `getByRole('button', {name: 'More'})` then `getByTestId(rowTestId)`; replace every direct click on the removed top-bar buttons ('Route', 'Offline maps', 'About Skimap', the links button `data-testid="links"`, the group button, the language button) with it; rename 'About Skimap' to 'About siterkep.hu'; replace legend-button steps with the `Map layers` flow. Keep every existing check's meaning.
- [ ] **Step 5: Run** `npx vitest run && npx tsc --noEmit && npm run build`, then the smoke (Global Constraints). Expected: all pass. If the smoke fails only on its first run after a build, run it once more and report both results.
- [ ] **Step 6: Commit** "feat(ui): three map controls, More and Layers sheets, and one status line instead of seven buttons and stacked chips".

### Task 5: Restyle the information screens

**Files:**
- Modify: `DescentSheet.tsx`, `SegmentSheet.tsx`, `InfoSheet.tsx`, `Legend.tsx` (keys only), `SunPanel.tsx`, `SunSheet.tsx`, `FollowBar.tsx`, `FollowLayer.tsx`, `SkiAreaSelector.tsx`, their existing tests where they assert old classes, `frontend/src/i18n.tsx`, `frontend/src/ui/migrated.ts`

**Interfaces:**
- Consumes: Tasks 1–4.
- Produces (behaviour unchanged, look unified):
  - Descent and Segment sheets: their local `Stat`/`Tile` components are replaced by `StatTile`; colours from tokens; error text `text-danger`; secondary text `text-ink-2`.
  - InfoSheet: title from `more.about`; body as `ListGroup`s (what the map shows; credits; privacy), text body/subhead sizes only; links `text-accent-text underline`; no `text-gray-*`/`text-blue-*`; the privacy link opens in a new tab (`target="_blank" rel="noopener"`) so the installed app is not left.
  - Sun panel: its own surface becomes `bg-surface shadow-sheet rounded-t-sheet` (phone) with tokens; the day buttons become a `Segmented`; strip tick labels use `text-caption` (12 px minimum). Sun sheet uses tokens.
  - Follow bar: `bg-live text-on-live`, secondary line `text-on-live-2`, main line `text-metric-sm`, the stop button an `IconButton`-sized 48 px target with `StopIcon` and an `active:` state.
  - Resort search: react-select `styles` use `var(--surface)`, `var(--ink)`, `var(--ink-3)` (placeholder), `var(--field-border)`, `var(--surface-2)` (focused option), `var(--accent-tint)` (selected), radius 12, 44 px min height, 16 px text; the menu follows dark mode.
- [ ] **Step 1: Write failing tests**: add each file above to `MIGRATED` first; the colour guard test now FAILS on them. Add `DescentSheet` markup test: contains `tabular-nums` and no `text-[28px]`; `FollowBar` markup contains `bg-live`; `SunPanel` markup contains `role="radiogroup"`.
- [ ] **Step 2: Run** `npx vitest run` — Expected: FAIL on the guard and the new assertions.
- [ ] **Step 3: Implement** the restyles.
- [ ] **Step 4: Run** `npx vitest run && npx tsc --noEmit && npm run build` — Expected: pass.
- [ ] **Step 5: Commit** "feat(ui): run cards, about, sun, follow bar and search on the shared tokens and parts".

### Task 6: Restyle the task screens

**Files:**
- Modify: `RouteSheet.tsx`, `LinkSheet.tsx`, `OfflineSheet.tsx`, `PinCard.tsx`, `MeetSetCard.tsx`, `MeetCard.tsx`, `GroupSheet.tsx`, `MeetBanner.tsx`, `GroupChip.tsx`, `OfflineChip.tsx`, `SkiMap.tsx` (any remaining raw colours), `controls.ts` (delete if unused), their tests where they assert old classes, `frontend/src/i18n.tsx`, `frontend/src/ui/migrated.ts`

**Interfaces:**
- Consumes: Tasks 1–5.
- Produces:
  - Every local `BUTTON`/`QUIET`/`FIELD`/`SELECT` constant is deleted; buttons use `Button`/`buttonClass` with the variant matching their role: the one main action per sheet is `primary` (Go, Save offline, Start sharing, Set meeting point, Join, Open); Share/Invite/Route from me are `secondary`; Stop sharing, Delete saved map and Clear meeting point are `destructive` with their existing inline confirm step using `destructive-confirm`; Cancel/Not now are `plain`. Inputs use `fieldClass`.
  - Route sheet: the mode buttons become a `Segmented` (labels from the existing mode keys); "No lifts" becomes a `SwitchRow`; From/To keep their behaviour with field styling; the Go button moves into the sheet `footer`.
  - Disabled primary buttons that start disabled (Open in Link sheet, Start in Group sheet) show a one-line `text-subhead text-ink-3` reason under them using existing or new keys `link.needLink` (Először illessz be egy linket / Paste a link first) and `live.needName` (Először adj meg egy nevet / Enter a name first).
  - Pin card: `kind="task"` when editable, its actions in the footer; Meet set card: `kind="task"`, Set in the footer.
  - After this task `MIGRATED` lists every non-test `.ts`/`.tsx` under `src/components` and `src/ui`.
- [ ] **Step 1: Write failing tests**: add the files to `MIGRATED` (guard FAILS); `RouteSheet` body markup contains `role="radiogroup"` and `role="switch"`; `LinkSheet` with an empty field renders the `Paste a link first` reason.
- [ ] **Step 2: Run** `npx vitest run` — Expected: FAIL.
- [ ] **Step 3: Implement** the restyles.
- [ ] **Step 4: Run** `npx vitest run && npx tsc --noEmit && npm run build`, then the smoke once (and in Hungarian: if the smoke has no Hungarian pass, add one that opens More, the Route sheet and the Layers sheet with `lang=hu` and checks each segmented option's `scrollWidth <= clientWidth + 1` and no More row text wraps beyond two lines). Expected: pass.
- [ ] **Step 5: Commit** "feat(ui): route, links, offline, pin, meeting point and group sheets on the shared tokens and parts".

### Task 7: Whole-app checks: dark, larger text, and the guard over everything

**Files:**
- Modify: `frontend/src/ui/colourGuard.test.ts`, `frontend/e2e/smoke.mjs`
- Delete: `frontend/src/ui/migrated.ts` (the guard now walks the folders)

**Interfaces:**
- Consumes: everything above.
- Produces: the guard test walks every non-test `.ts`/`.tsx` under `src/components` and `src/ui` and asserts `findRawColours` is empty for each; the smoke gains a dark pass and a large-text pass.
- [ ] **Step 1: Change the guard** to walk the folders; run `npx vitest run src/ui/colourGuard.test.ts` — Expected: PASS (if it fails, fix the offending file, not the guard).
- [ ] **Step 2: Add smoke steps**
  - Dark: a context with `colorScheme: 'dark'`; open More and the Route sheet; check the dialog's computed background is the dark surface `rgb(28, 35, 49)` and the body text colour is the dark ink; check the map canvas is visible and the `.maplibregl-canvas` container background did not change.
  - Larger text: set `document.documentElement.style.setProperty('--ts','1.5')` at 390×844; check the bounding boxes of the search, the status line (when shown: trigger the offline item by going offline as the existing offline steps do) and `[data-testid=map-controls]` do not overlap each other; open the Route sheet and check its title is fully visible (not clipped) and its footer button is inside the viewport.
  - Screenshots for the owner at deviceScaleFactor 2, 390×844, light and dark: map at rest, More sheet, Route sheet, Layers sheet, run card; saved to `/tmp/claude-0/s/548310603789/scratchpad/ui-final/`.
- [ ] **Step 3: Run** `npx vitest run && npx tsc --noEmit && npm run build`, then the smoke. Expected: pass.
- [ ] **Step 4: Commit** "test(ui): guard every component against raw colours, and smoke the dark and large-text layouts".
