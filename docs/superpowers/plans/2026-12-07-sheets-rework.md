# Sheets and Popups Rework Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One sheet at a time (the route kept underneath), info as a sheet, the dropdown above everything, 16 px inputs, and a sheet for opening pasted links.

**Architecture:** A pure state module (`frontend/src/components/sheets.ts`) decides which sheet is on top and whether a route is underneath. SkiMap drives every sheet's `open` from it. RouteSheet gains `covered`: its panel is hidden while the route stays drawn. A link parser (`frontend/src/route/links.ts`) turns pasted text into an invite, a shared link or a view.

**Tech Stack:** React 18 + TypeScript, Tailwind, react-select, MapLibre, Vitest, Playwright smoke (frontend/e2e/smoke.mjs).

**Spec:** docs/superpowers/specs/2026-12-07-sheets-rework-design.md

## Global Constraints

- Phones first: check every change at 375 × 667.
- Sheet heights use `dvh`: 60dvh normally, 85dvh for the info sheet. Bottom padding includes `env(safe-area-inset-bottom)`.
- Resort dropdown menu: portalled to `document.body`, z-index 1500.
- Every `<input>` and `<textarea>` renders at 16 px or more.
- Copy in both languages (frontend/src/i18n.tsx, hu and en).
- Commit trailer:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01KeF8sb4qbdJBdhaePyNKmQ
  ```
- Verification: `cd frontend && npx vitest run && npx tsc --noEmit && npm run build`.

## Review Focus

1. **A segment is tapped while a route is open**: the planner hides, the route line stays, and closing the segment card brings the planner back with its A/B intact. Tested in Task 2 (smoke) and Task 1 (state).
2. **Back button with a covered route**: the first back closes the card, the second closes the planner, and the map never navigates away. Tested in Task 2 (smoke).
3. **A pasted link with whitespace, a different origin (www, http) or only a hash** still opens; text that is not a link is refused with the message. Tested in Task 4.
4. **Clipboard read refused or unavailable** (Firefox, iOS before a gesture): the Paste button is hidden or fails silently and typing still works. Tested in Task 4.
5. **Opening an invite while already in a group**: the join card shows, as for an invite link today, and nothing is lost before the person confirms. Tested in Task 4.

---

### Task 1: Sheet state module

**Files:**
- Create: `frontend/src/components/sheets.ts`
- Test: `frontend/src/components/sheets.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type SheetId = 'route' | 'segment' | 'descent' | 'pin' | 'offline' | 'group' | 'join' | 'info' | 'link'
  export interface Sheets { top: SheetId | null; route: boolean }
  export const NO_SHEETS: Sheets
  export function openSheet(s: Sheets, id: SheetId): Sheets
  export function closeSheet(s: Sheets, id: SheetId): Sheets
  export function isOpen(s: Sheets, id: SheetId): boolean
  export function routeCovered(s: Sheets): boolean
  ```
  `isOpen(s, 'route')` is true only when the route is on top. `routeCovered` is `s.route && s.top !== 'route'`.

- [ ] **Step 1: Write the failing tests** in `sheets.test.ts`:
  - `openSheet(NO_SHEETS, 'route')` → `{top: 'route', route: true}`.
  - Opening 'segment' over that → `{top: 'segment', route: true}`; `routeCovered` true; `isOpen(s, 'route')` false.
  - `closeSheet(that, 'segment')` → `{top: 'route', route: true}`.
  - Opening 'offline' over a segment that covers a route → `{top: 'offline', route: true}`; closing it → top 'route'.
  - Opening 'pin' over the route → `{top: 'pin', route: false}` (dropping a pin ends the route, as today).
  - `closeSheet({top: 'route', route: true}, 'route')` → NO_SHEETS.
  - `closeSheet({top: 'segment', route: true}, 'route')` → `{top: 'segment', route: false}`.
  - Closing a sheet that is not on top changes nothing.
  - Without a route: opening 'descent' then 'segment' → top 'segment'; closing it → NO_SHEETS.
- [ ] **Step 2:** Run `cd frontend && npx vitest run src/components/sheets.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement `sheets.ts` to the interface above.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit: `git commit -m "Sheets: one state for which sheet is on top, the route kept underneath"`.

### Task 2: SkiMap drives every sheet from the state; RouteSheet `covered`

**Files:**
- Modify: `frontend/src/components/SkiMap.tsx`, `frontend/src/components/RouteSheet.tsx`, `frontend/src/components/GroupControl.tsx` (useLive)
- Test: `frontend/src/components/RouteSheet.test.tsx`, `frontend/e2e/smoke.mjs`

**Interfaces:**
- Consumes: Task 1's module.
- Produces:
  - `RouteSheet` prop `covered: boolean`. When true, no panel renders and the back-closer is not attached (`useBackClose(open && !covered, onClose)`); drawing and state are unchanged.
  - The useLive hook exposes `startJoin(group: string): void`, which sets `joining` the way an invite link does today. Task 4 uses it.

- [ ] **Step 1: Write the failing unit test** in `RouteSheet.test.tsx`: rendered with `open` and `covered`, no element with role dialog and label `route.title` is present. Rendered with `open` only, it is present.
- [ ] **Step 2:** Run `npx vitest run src/components/RouteSheet.test.tsx`. Expected: FAIL.
- [ ] **Step 3:** Add `covered` to RouteSheet.
- [ ] **Step 4:** Replace these in SkiMap with one `useState<Sheets>`:
  - the booleans and ids that open sheets (`routeOpen`, `offlineOpen`, `isInfoOpen`, live `sheetOpen` and join visibility);
  - the pin presence, the selected descent and the segment that open their sheets.

  Keep `selected`, `segment` and `pin` as data, and open/close via `openSheet`/`closeSheet`:
  - Selecting a descent or a segment opens 'descent' / 'segment'; closing clears the id.
  - Dropping a pin opens 'pin'.
  - The group sheet opens 'group', and the join card opens 'join' when `live.joining` becomes non-null.
  - `RouteSheet open={sheets.route} covered={routeCovered(sheets)}`.
  - `Legend covered` is true whenever any sheet is on top.
- [ ] **Step 5: Smoke assertions** in `frontend/e2e/smoke.mjs`, phone and desktop:
  - With a route computed, tap the segment target. The route sheet dialog is gone and the segment sheet is visible. The map still has the route layer (`map.getSource` for the route is non-empty, using the smoke's existing route check).
  - Press back once. The segment sheet closes and the route sheet is back with the same A/B labels.
  - Press back again. The route sheet closes and `page.url()` stays on the site.
  - At no point are two `section[role=dialog]` elements visible at once (assert after each step).
- [ ] **Step 6:** Run vitest, tsc, build, then `node e2e/smoke.mjs --site <local site> --out <shots>`. Expected: PASS up to the pre-existing locate step.

  Known: the phone "locate" step fails on main too, so it is not a regression. Report it by name if it fails.
- [ ] **Step 7:** Commit: `git commit -m "Sheets: one at a time, a covered route stays drawn under the card"`.

### Task 3: Info as a sheet; dvh heights; dropdown portal; 16 px inputs

**Files:**
- Create: `frontend/src/components/InfoSheet.tsx` (content moved from InfoModal.tsx, which is deleted)
- Modify: `frontend/src/components/BottomSheet.tsx`, `frontend/src/components/SkiAreaSelector.tsx`, `frontend/src/components/SkiMap.tsx`, every component with an `<input>` (`grep -rn "<input" frontend/src/components`)
- Test: `frontend/src/components/BottomSheet.test.tsx` (create if missing), `frontend/e2e/smoke.mjs`

**Interfaces:**
- Produces: `BottomSheet` prop `tall?: boolean`. Its classes:
  - `max-h-[60dvh]`, or `max-h-[85dvh]` with `tall`;
  - bottom padding `pb-[calc(18px+env(safe-area-inset-bottom))]`.

- [ ] **Step 1: Failing unit test** (render to static markup):
  - BottomSheet open carries `max-h-[60dvh]` and the safe-area padding class;
  - with `tall` it carries `max-h-[85dvh]`;
  - InfoSheet open renders a `section[role=dialog]` with the about title.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement:
  - InfoSheet uses BottomSheet with `tall`, keeping the current content; the info button opens 'info'.
  - SkiAreaSelector:
    - `menuPortalTarget={document.body}`, `menuPosition="fixed"`;
    - `styles.menuPortal` zIndex 1500;
    - control and input font-size 16px (replace `text-sm` with `text-base`).
  - Every input: `text-[16px]` (or `text-base`).
- [ ] **Step 4: Smoke assertions:**
  - **Phone, info.** Open info: the sheet's bounding box lies within the viewport and its close button is clickable (`elementFromPoint` at its centre is the button or inside it).
  - **Phone, dropdown.** Open the dropdown when the offline chip is shown. Make the chip show by saving an area first if the scenario allows; otherwise check against the group chip in `--live`, or against the top-bar buttons. At the centre of the first menu option, `elementFromPoint` is inside the menu.
  - **Inputs.** Every visible `input` across the scenarios has a computed `font-size` ≥ 16 px.
- [ ] **Step 5:** Run vitest, tsc, build and smoke. Expected: PASS (locate as noted).
- [ ] **Step 6:** Commit: `git commit -m "Info as a sheet, sheet heights by visible screen, dropdown above chips, 16 px inputs"`.

### Task 4: Link sheet — open any pasted siterkep.hu link

**Files:**
- Create: `frontend/src/route/links.ts`, `frontend/src/components/LinkSheet.tsx`
- Modify: `frontend/src/components/SkiMap.tsx` (ShareControl opens 'link'; apply a parsed link), `frontend/src/components/GroupSheet.tsx` (a "Got an invite? Paste it" button in the start state), `frontend/src/i18n.tsx`
- Test: `frontend/src/route/links.test.ts`, `frontend/src/components/LinkSheet.test.tsx`, `frontend/e2e/smoke.mjs`

**Interfaces:**
- Consumes:
  - `parseShared(search)` and `initialFromLink` from `route/share.ts`;
  - `parseInvite(search)` from `live/invite.ts`;
  - `parseHash(hash)` from `map/hash.ts`;
  - `useLive().startJoin` (Task 2).
- Produces:
  ```ts
  export type PastedLink =
    | {kind: 'invite'; group: string}
    | {kind: 'shared'; link: SharedLink}
    | {kind: 'view'; hash: string}
  export function parsePastedLink(text: string): PastedLink | null
  ```
  - The text is trimmed; it may be a full URL on any origin, a URL with no scheme, or a bare `#…` / `?…`.
  - The order is: invite, then shared, then a view hash that `parseHash` accepts.

- [ ] **Step 1: Failing tests** in `links.test.ts`:
  - `parsePastedLink('  https://siterkep.hu/?group=AAAAAAAAAAAAAAAAAAAAAA#14/47.2/12.69 ')` → invite `AAAAAAAAAAAAAAAAAAAAAA`.
  - `siterkep.hu/?group=…` without a scheme parses the same way.
  - A pin link built by `sharedUrl(base, {kind: 'pin', …}, hash)` round-trips to `kind: 'shared'`, as does a route link.
  - `'#15/47.20500/12.69000'` → view.
  - `'hello'` → null, `''` → null, and `'https://example.com/'` → null.
- [ ] **Step 2: Failing component test** in `LinkSheet.test.tsx`:
  - With `navigator.clipboard.readText` undefined, no Paste button renders, and the input and Open button do.
  - Opening unrecognised text shows `link.invalid`.
- [ ] **Step 3:** Run both. Expected: FAIL.
- [ ] **Step 4:** Implement `links.ts` and `LinkSheet`. LinkSheet props: `open`, `onClose`, `onShareView: () => void`, `onOpen: (l: PastedLink) => void`.
  - Paste calls `navigator.clipboard.readText()` and fills the field; a rejection is ignored.
  - In SkiMap, `onOpen`:
    - invite → `live.startJoin(group)`, which opens 'join';
    - shared → the same handling the page-load link gets (pin → pin card and fly; route → RouteSheet with a new key and `initial`, opening 'route');
    - view → `map.jumpTo` from the parsed hash.
  - The sheet closes after a successful open.
- [ ] **Step 5:** Add i18n keys to both languages:
  - `link.title` "Linkek" / "Links"
  - `link.shareView` "Nézet megosztása" / "Share this view"
  - `link.open` "Link megnyitása" / "Open a link"
  - `link.placeholder` "Illeszd be a kapott linket" / "Paste a link someone sent you"
  - `link.paste` "Beillesztés" / "Paste"
  - `link.go` "Megnyitás" / "Open"
  - `link.invalid` "Ez nem siterkep.hu link" / "This is not a siterkep.hu link"
  - `live.pasteInvite` "Kaptál meghívót? Illeszd be" / "Got an invite? Paste it"
- [ ] **Step 6: Smoke:**
  - Desktop: open the link sheet, type a pin link for Kaprun, and press Open. The pin card shows.
  - In `--live`: player B pastes A's invite through the link sheet instead of `goto`, and the join card shows.
- [ ] **Step 7:** Run vitest, tsc, build and smoke. Expected: PASS.
- [ ] **Step 8:** Commit: `git commit -m "Links sheet: share the view or open a pasted invite, pin, route or view link"`.
