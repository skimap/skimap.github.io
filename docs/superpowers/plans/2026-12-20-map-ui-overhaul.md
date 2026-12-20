# Main map UI overhaul Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Clear the cluttered corners of the main map. Account, Add your ski day, Ski with friends and Plan a route each get their own button and a window that fits the device: big windows and side panels on a laptop, full-screen and bottom sheets on an iPhone.

**Architecture:** Keep the current sheet state machine (`components/sheets.ts`) as the single source of "what is open". Add a small set of presentation shells: `Modal`, `SidePanel` and `Popover` for wide screens, and the existing `BottomSheet` (plus a full-screen size) for phones. Each feature's existing `*Body` component is rendered inside whichever shell the width picks. The breakpoint stays at 640 px (`useWide()`). Pure functions decide the layout and are unit tested. Rendering is tested with `renderToStaticMarkup`; the repo has no jsdom.

**Tech Stack:** React 18, TypeScript, Tailwind tokens, MapLibre; Python stdlib + sqlite day server (`day/`).

**Spec:** The approved layout canvas "Map UI overhaul: layout plan" (artifact https://claude.ai/artifact/DbkKueXeGwq8nQ9vi8oNRZ, page "Main map", 15 frames, decisions in its `open` sticky). The owner approved it on 2026-12-20 ("Approved, go with your proposals"; "These mockups are fire. Please build everything."). The Design summary below transcribes it, so implementers never need the canvas.

## Design summary (from the approved canvas)

**Laptop (≥ 640 px wide)**
- **Top left:** the search box, with a route button inside it at the right end. While the route panel is open, the search hides.
- **Top right:** one row of buttons: **Add your ski day**, **Ski with friends**, **Location**, a round **Account** button showing the person's initial (or a person icon when signed out), and **⋯**.
  - The ⋯ menu holds only: Share or open a link, Offline maps, Language · Nyelv, About siterkep.hu.
  - The "Map view" (layers) button is removed.
- **Bottom left:** the layers card stays as it is: Steepness / Popular runs / Sun and shade, plus the key. **Bottom right is empty.**
- **Account:** a centred window, 1200×800 (clamped to the viewport minus 32 px each side), over a dimmed map. It closes with ✕, Esc or a click outside.
  - Left tabs: **Profile and sign-in**, **Your ski days**, **Reports to check** (owner only, with a count), **Studio ↗** (editors and owners; opens `/studio/` in a new tab), **Sign out**.
  - The Profile tab has these cards: Sign-in methods (passkey count, Google linked, Add a passkey); Your ski days (Add your ski day, See all); Account ID with Copy; and Danger zone with Delete my account.
  - **Signed out:** the window shows the sign-in content inside it (Continue with a passkey, Continue with Google, Create a passkey, privacy line).
- **Your ski days (Add your ski day):** the same window size, titled "Your ski days".
  - At the top, a drop zone: "Drop GPX files here, up to 100 at once, or Choose files". The existing pick → check → preview → add flow and batch flow run inside it.
  - Filters: search; Season; resort; status chips **All / On the map / Tonight / Hidden** with counts; sort "Newest first" / "Oldest first".
  - Tiles in a 4-column grid. Each tile shows a track sketch, the date, the resort, "N descents · X km" and a status pill.
  - Clicking a tile shows that day on the map: the window closes and the existing track view is used. A tile's ⋯ menu has **Hide from map** / **Show on map again** and **Delete**.
- **Plan a route:** a full-height panel on the left, 420 px wide. It holds From/To with a swap button, the mode chips (Fastest / Up to blue / Up to red / No lifts), the summary "18 min · 2 lifts · arrive 10:42", the step list (Walk / Lift / Ski), and Share route / Share my arrival.
  - While it is open, the layers card moves to the right of the panel.
  - Closing it keeps the existing minimised RouteBar.
- **Ski with friends, not sharing:** a 420 px popover anchored under its button. It holds the explanation, Your name, Share my location, an "or" divider, "Got an invite? Paste it", and Join.
- **Ski with friends, sharing:** a full-height panel on the right, 420 px wide, titled "Sharing with N". It holds the meeting-point card (Route me there / End meeting point), the member list with ETAs, Meet here, Invite friends and Stop sharing.
  - The top-right buttons sit to the left of the panel.
  - The Friends button shows a green dot and the count.

**iPhone (< 640 px)**
- **Top:** the search bar, with the round Account button beside it. The Location button sits below them on the right.
- **Bottom left:** the layers chip. Tapping it opens the Layers sheet (segment control, colour scale, key: measured, estimated (OpenSkiMap), lifts).
- **Floating bottom bar:** **Route**, **Add day**, **Friends**, **More**. More opens a sheet with Share or open a link, Offline maps, Language and About.
- **Account:** a full-screen sheet with grouped sections and Done. Signed out, it shows the sign-in sheet content.
- **Add day:** a full-screen sheet holding Choose GPX files, search, a horizontally scrolling chip row, and 2-column tiles.
- **Route:** a From/To card at the top, plus a bottom sheet with the steps. The bottom bar hides; ‹ in the card brings it back and minimises the route.
- **Friends:** not sharing, a half-height sheet. Sharing, a tall sheet that drags down to a strip.

## Global Constraints

- Every user-facing string goes in hu and en in `frontend/src/i18n.tsx`. Removing or renaming a key also updates the NAMES table in `i18n.test.ts` and the unused-key test. Copy is plain and never names how the app works inside.
- No new npm or pip dependencies.
- Colours come from tokens only (`ui/colourGuard.test.ts`). No raw hex in components.
- Phones first: every screen must work at 375 px. The laptop layout applies from 640 px (`useWide()`); nothing may overflow at 640–1024 px.
- Control sizes: phone targets ≥ 44×44 px, laptop ≥ 28×28 px. Every icon-only button has an aria-label.
- The visible windows keep the existing behaviour: Esc closes, the back button closes (`useBackClose`), and focus moves in and is restored. A Modal traps focus.
- Only one primary window is open at a time; `sheets.ts` stays the single source of truth.
- Visitor GPX never goes into the public bucket. New server fields come from the day server only.

## Review Focus

1. **Width between 640 and 1024 px (a small laptop or a tablet in landscape):** the top-right button row, the 420 px panels and the 1200 px window must fit without overlap or page scroll. The window clamps to the viewport.
2. **A route panel and a friends panel open at once on a laptop:** left and right panels must not cover each other's controls. The layers card and the top-right row move out of both.
3. **Signed out:** clicking Add your ski day or Account must show sign-in inside the window. After signing in, the person lands back where they started, with a picked GPX still kept.
4. **The back button and Esc in nested flows:** popover → panel when sharing starts; Account → Your ski days tab → tile → map. Each step back returns one level.
5. **Old links and URL hashes** (`?review=1`, invite links, route links, layer hash) still open the right window in the new shells.

---

### Task 0: Find the straight light-blue line NW of Mátraszentistván

**Files:** investigation first; then the smallest fix in `frontend/src/map/style.ts`, `tools/europe.py` or the renderer input, whichever owns the bug.

At z16 around 47.9228 N 19.8706 E, a long straight light-blue line runs north-west from the village. Light blue is steepness class 0 (`PISTE_COLORS[0]`).

- [ ] **Step 1:** Using superpowers:systematic-debugging, find which source draws it. Candidates:
  - the `tracks` pieces (a lift piece reaching the piste layer, or a GPS jump in an uploaded or archive track)
  - the Europe/OpenSkiMap layer (a lift or a straight OpenSkiMap run classed as easy)

  Use the local build data (`build/tiles/tracks/points.csv`, the archive GPX under the repo, `tools/europe.py` inputs). Network access to openskidata.org is allowed; nothing may be uploaded.
- [ ] **Step 2:** Write the cause in the task report.
  - If it is a code bug, add a failing test that reproduces it (e.g. in `map/style.test.ts` or `tests/test_europe.py`), fix it, and run the suites.
  - If it is bad data in one track (a GPS jump), do not change code: name the track file so the editor can cut it in the studio.
- [ ] **Step 3:** Commit (or no commit if the cause is data only).

### Task 1: Server — richer "Your ski days" rows and hiding your own day

**Files:**
- Modify: `day/store.py` (`uploads_of`, schema migration, new `set_user_hidden`), `day/server.py` (route), and the export query in `export_stream` (exclude user-hidden uploads)
- Test: `tests/test_day_store.py`, `tests/test_day_server.py`

**Interfaces:**
- Produces `GET /day/uploads` rows as `{id, added, season, parts, resort, km: number, status: 'map'|'tonight'|'hidden', sketch: [[lon, lat], ...]}`:
  - `km` is the total length of the kept parts, one decimal.
  - `sketch` is all parts joined and thinned to at most 48 points (uniform stride), so a tile can draw the day's shape.
  - `status`: `hidden` if `uploads.user_hidden = 1` or every part has `hidden = 1`. Otherwise `tonight` if `added` is today (the server's local date), because the nightly build has not picked it up yet. Otherwise `map`.
- Produces `POST /day/uploads/<id>/hide` with body `{"hidden": true|false}`. It sets `uploads.user_hidden` for the caller's own upload and returns `{"ok": true}`.
  - 403 `forbidden` for someone else's upload; 404 `not_found` if missing.
  - It never touches `parts.hidden`, so a person cannot un-hide what an editor hid.
- `export_stream` skips uploads with `user_hidden = 1`.

- [ ] **Step 1: Failing tests:**
  - `test_uploads_rows_carry_km_status_and_sketch`: one upload with two parts → km equals the sum of part lengths (one decimal), sketch has ≤ 48 points, status `tonight` for today and `map` for an older date
  - `test_user_hide_is_own_only_and_reversible`: owner of the upload hides → status `hidden`, export skips it; unhide → back; another account → 403
  - `test_editor_hidden_parts_stay_hidden_after_user_unhide`: all parts hidden by studio, user unhides → still `hidden`, still not exported
  - `test_user_hidden_migration_on_old_db`: an old DB without the column opens and lists uploads
- [ ] **Step 2:** Implement and run `python -m pytest -q` (two known unrelated failures).
- [ ] **Step 3:** Commit.

### Task 2: Shells and layout model

**Files:**
- Create: `frontend/src/ui/Modal.tsx`, `frontend/src/ui/SidePanel.tsx`, `frontend/src/ui/Popover.tsx`, `frontend/src/components/chromeLayout.ts`
- Modify: `frontend/src/components/BottomSheet.tsx` (add `size="full"`: full-screen on phones, with Done)
- Test: `ui/Modal.test.tsx`, `ui/SidePanel.test.tsx`, `ui/Popover.test.tsx`, `components/chromeLayout.test.ts`, `BottomSheet.test.tsx`

**Interfaces:**
- `Modal({open, onClose, title, tabs?, children, testId})`:
  - 1200×800, clamped with `min(1200px, 100vw - 64px)` × `min(800px, 100dvh - 64px)`, over a dim scrim
  - closes with ✕, Esc or a scrim click; focus trapped; `useBackClose`
  - `tabs?: {id, label, count?, href?}[]` with `activeTab` and `onTab` renders the left tab column
- `SidePanel({open, side: 'left'|'right', title, onClose, children, footer?})`: full height under the safe area, 420 px wide, scrolls inside itself.
- `Popover({open, anchor: DOMRect | null, onClose, title, children})`: 420 px wide, placed under the anchor and clamped inside the viewport; Esc or an outside click closes it.
- `chromeLayout(input: {wide: boolean, top: SheetId | null, route: 'open'|'min'|'none', sharing: boolean}): {leftPanel: 'route'|null, rightPanel: 'group'|null, modal: 'account'|'day'|null, popover: 'group'|null, searchHidden: boolean, bottomBar: boolean, layersOffset: number, toolbarOffset: number}`
  - wide + route open → `leftPanel: 'route'`, `searchHidden`, `layersOffset: 420 + 16`
  - wide + group + sharing → `rightPanel: 'group'`, `toolbarOffset: 420 + 16`
  - wide + group + not sharing → `popover: 'group'`
  - wide + account/day/signIn-for-account → `modal`
  - phone → no panels, `bottomBar` true unless the route is open

- [ ] **Step 1: Failing tests** for each `chromeLayout` case above (including route and sharing together: both panels, offsets on both sides), Modal markup (tabs, a count chip, an `href` tab rendered as a link with `target=_blank` and `rel=noopener`), and the BottomSheet `full` size class.
- [ ] **Step 2:** Implement, run vitest and tsc.
- [ ] **Step 3:** Commit.

### Task 3: New top chrome: toolbar, account button, phone bottom bar, slimmer ⋯ menu

**Files:**
- Create: `frontend/src/components/Toolbar.tsx` (laptop top-right row), `frontend/src/components/BottomBar.tsx` (phone), `frontend/src/components/AccountButton.tsx`
- Modify: `SkiMap.tsx` (mount by `chromeLayout`), `MapControls.tsx` (remove the Layers button; on phones only Location remains under the search), `SkiAreaSelector.tsx` (route button inside the field), `MoreSheet.tsx` (`moreRows` returns only link, offline, language, about), `Legend.tsx` (honour `layersOffset`), `i18n.tsx`
- Test: `Toolbar.test.tsx`, `BottomBar.test.tsx`, `AccountButton.test.tsx`, `MoreSheet.test.tsx`, `i18n.test.ts`

**Interfaces:**
- Consumes `chromeLayout` (Task 2) and `useDaySession()`, `useLive()`.
- `AccountButton({signedIn, initial, onClick})`: a round button with an aria-label (`account.open`, "Account").
- `Toolbar({onDay, onGroup, onAccount, onMore, locate, sharing: {count: number} | null})` and `BottomBar({onRoute, onDay, onGroup, onMore, sharingCount})`. The green dot plus count shows when sharing.
- Button labels (en / hu):
  - "Add your ski day" / existing `more.day` hu
  - "Ski with friends" / existing group title hu
  - phone short labels "Route", "Add day", "Friends", "More", with hu counterparts in the house style

- [ ] **Step 1: Failing tests:**
  - `moreRows` gives exactly `['link', 'offline', 'language', 'about']`
  - no element with testId `layers` in MapControls
  - the Toolbar shows the dot and count when sharing
  - the BottomBar is hidden when `chromeLayout(...).bottomBar` is false
  - the search renders a route button with an aria-label
- [ ] **Step 2:** Implement. Old entry points (pin "Route here", meet "Route me there", GroupChip, OfflineChip, `?review=1`) keep calling `show(id)`. Run vitest and tsc.
- [ ] **Step 3:** Commit.

### Task 4: Account window

**Files:**
- Create: `frontend/src/components/AccountWindow.tsx`
- Modify: `AccountSheet.tsx` (split `AccountBody` into per-tab pieces reused by both), `SignInSheet.tsx` (export `SignInBody`), `SkiMap.tsx`, `i18n.tsx`
- Test: `AccountWindow.test.tsx`, `AccountSheet.test.tsx`

**Interfaces:**
- `AccountWindow({open, onClose, session, tab, onTab, ...})` uses `Modal` when wide.
- On phones, `AccountSheet` becomes a `BottomSheet size="full"` with grouped sections.
- Tabs:
  - `profile`
  - `days`: renders the Task 5 body
  - `reports`: owner only, count from `reportCount`, renders `ReportsBody`
  - `studio`: editors and owners, `href: '/studio/'`
  - `signout`: an action, not a tab
- Signed out, the same window renders `SignInBody`. After sign-in it stays on the tab the person wanted.

- [ ] **Step 1: Failing tests:**
  - signed-out markup has the passkey button and no tabs
  - an owner sees Reports with a count
  - a plain user sees no Reports and no Studio
  - an editor sees Studio
  - Sign out calls `signOut`
  - Reports opened via `?review=1` selects the reports tab
- [ ] **Step 2:** Implement, run vitest and tsc.
- [ ] **Step 3:** Commit.

### Task 5: Your ski days window: drop zone, filters, tiles

**Files:**
- Create: `frontend/src/day/daysModel.ts`, `frontend/src/components/DayTiles.tsx`, `frontend/src/components/TrackSketch.tsx`
- Modify: `DaySheet.tsx` (its pick/preview/batch flow becomes `DayAddBody`, rendered in the drop zone area; `YourDays` is replaced by the tiles), `day/client.ts` (`MyUpload` gains `km`, `status`, `sketch`; new `hideUpload(token, id, hidden)`), `SkiMap.tsx`, `i18n.tsx`
- Test: `day/daysModel.test.ts`, `DayTiles.test.tsx`, `TrackSketch.test.tsx`, `DaySheet.test.tsx`

**Interfaces:**
- Consumes Task 1 rows and `Modal` / `BottomSheet size="full"` (Task 2).
- `filterDays(days, {query, season, resort, status: 'all'|'map'|'tonight'|'hidden', sort: 'new'|'old'})`, `dayCounts(days) → Record<status, number>`, `seasonsOf(days)` and `resortsOf(days)` in `daysModel.ts`.
- `TrackSketch({sketch, size})`: an inline SVG polyline, projected and fitted to the box, stroke from a token class.
- Drop zone: drag-and-drop plus "Choose files", up to 100 at once. This is the existing batch limit, with no limit for editors and owners as today.
- A tile click calls `onShowDay(id)`: the window closes and the existing `useTrackView` / `uploadTrack` path draws the day.
- Tile ⋯ menu: Hide from map / Show on map again (`hideUpload`) and Delete (existing confirm).

- [ ] **Step 1: Failing tests:**
  - `filterDays` by each status, season, resort and query, and both sort orders
  - `dayCounts`
  - `TrackSketch` with 0, 1 and 48 points (no NaN in the path)
  - the tile shows "N descents · X km" and the right status pill text
  - the drop zone text, and an empty state with no days
- [ ] **Step 2:** Implement. Laptop: 4-column grid (3 below 1100 px). Phone: 2 columns and a horizontally scrolling chip row. Run vitest and tsc.
- [ ] **Step 3:** Commit.

### Task 6: Route as a left panel (laptop) and a top card + sheet (phone)

**Files:**
- Modify: `RouteSheet.tsx` (render `RouteBody` in `SidePanel side="left"` when wide; on phones split into `RouteCard` at the top and the steps in the resizable sheet), `SkiMap.tsx`, `Legend.tsx` (offset), `i18n.tsx`
- Test: `RouteSheet.test.tsx`, `chromeLayout.test.ts`

- [ ] **Step 1: Failing tests:**
  - wide markup renders the panel with From/To, swap, chips, summary and steps
  - phone markup renders the top card with a back (‹) button and the steps sheet
  - the back button minimises to RouteBar
  - the search is hidden while the panel is open (`chromeLayout`)
- [ ] **Step 2:** Implement, run vitest and tsc.
- [ ] **Step 3:** Commit.

### Task 7: Ski with friends: popover, then the right panel

**Files:**
- Modify: `GroupSheet.tsx` (`GroupBody` in `Popover` when wide and not sharing; in `SidePanel side="right"` when wide and sharing; phone: half-height `card` sheet when not sharing, resizable when sharing), `Toolbar.tsx` (anchor rect), `SkiMap.tsx`, `i18n.tsx`
- Test: `GroupSheet.test.tsx`

- [ ] **Step 1: Failing tests:**
  - not sharing + wide → popover markup with name field, Share my location, "or", and paste invite + Join
  - sharing + wide → panel titled "Sharing with N", with the meeting card, members, Meet here, Invite and Stop
  - starting to share switches from the popover to the panel without closing
- [ ] **Step 2:** Implement, run vitest and tsc.
- [ ] **Step 3:** Commit.

### Task 8: Check at real sizes, docs

**Files:**
- Modify: `e2e/smoke.mjs` (if it covers the old buttons), `docs/` user-facing notes if any mention the old menu, and `docs/SETUP-TODO.md` (nothing to do on the VM except deploying the day server for Task 1)

- [ ] **Step 1:** With the pre-installed Playwright + Chromium against the Vite dev server (the day API mocked), take screenshots at 390×844, 640×800, 1024×768 and 1440×900 of:
  - the map
  - Account (signed in and signed out)
  - Your ski days
  - the route panel
  - friends (popover and panel)
  - route and friends together

  Check: no page scroll, no overlaps, Esc and back work. Fix what fails (test first where a pure function is at fault).
- [ ] **Step 2:** Update e2e and docs. Run every suite once.
- [ ] **Step 3:** Commit.
