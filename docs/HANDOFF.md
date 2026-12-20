# Handoff: branch claude/clever-gates-kci1fs (2026-12-20)

Pick up from here. Trust `git log` and this file over memory.

## State
- **Studio redesign** (plan `docs/superpowers/plans/2026-12-19-studio-redesign.md`): DONE, final-reviewed (opus) and pushed.
- **Map UI overhaul** (plan `docs/superpowers/plans/2026-12-20-map-ui-overhaul.md`):
  - Tasks 0–7 are done. Each was task-reviewed and fixed until its review was clean, then pushed. The last pushed commit is 43468ca.
  - Task 8 (real-size check, smoke update, docs) is PARTIAL. See "Next steps".
  - The whole-branch final review has NOT run yet.
- Branch merges cleanly into main (checked with `git merge-base --is-ancestor origin/main HEAD` after every push).
- Checks at 43468ca:
  - vitest: 2028 passed, 1 skipped
  - tsc: clean
  - pytest: 1135 passed, plus 2 known failures (`test_build_surface_on_real_tracks`, `test_build_vectors_smoke`: Mac binaries, "Exec format error")

## What the map overhaul built (for orientation)
- **Shells:**
  - `ui/Modal.tsx`, `ui/SidePanel.tsx`, `ui/Popover.tsx`, `ui/useAnchorRect.ts`
  - `ui/useWindowFocus.ts` (Esc closes only the top window, focus restore)
  - BottomSheet `size="full"`
- **Layout model:** `components/chromeLayout.ts` decides panels, widths, offsets, the bottom bar and the top bar. Route and friends sit side by side only from 1100 px.
- **Sheet state:** `components/sheets.ts` is the single source of truth. It has wide-aware `routeOpen`/`routeCovered` and an `openSheet` `wideNarrow` option.
- **Chrome:**
  - laptop `Toolbar` (Add your ski day, Ski with friends, Location, ⋯, Account)
  - phone `SearchRow` (search + Account) and `BottomBar` (Route, Add day, Friends, More)
  - the ⋯ menu is link / offline / language / about only
  - the Layers button is gone
- **Windows:**
  - `AccountWindow` (tabs; Studio tab only for editors, using the `/day/me` editor field)
  - "Your ski days" (`day/daysModel.ts`, `DayTiles`, `TrackSketch`, `ShownDayChip`)
  - route left panel / phone `RouteCard` (4 chips)
  - friends Popover → right panel
- **Server:** `uploads_of` returns km, status and sketch. `POST /day/uploads/<id>/hide` hides an upload, and hidden uploads are left out of the export.

## HIGH PRIORITY bug: route planning works only in resorts with uploaded tracks
- **Cause (confirmed):** `tools/fetch_lifts.py` and `tools/fetch_runs.py` keep only the lifts and runs near the ski areas in `frontend/public/map_data.json`. That is 35 areas, all with tracks. `tools/build_tiles.py` builds one `routes.json` from those two files (`tools/routes.py` `build_routes`). The ~Europe-wide OpenSkiMap areas, which the europe stage writes to `eu_runs.geojsonl`, never reach the router, so no route can be found there.
- **Fix direction (not started):**
  - Build routes per ski area for every European area: `routes/<areaId>.json` from the OpenSkiMap runs + lifts of that area. A single file for all of Europe would be far too large for a phone.
  - Without phone tracks, ski times come from the DEM/estimate speed model (`est = 1`).
  - List the files in the manifest. The app loads the file of the area the From/To points are in (`frontend/src/route/graph.ts`).
  - Keep the tracked-area build as is.
  - Cheaper partial step: also keep the runs and lifts of the owner's priority areas. Both fetch scripts can match OpenSkiMap's `skiAreas` id against `build/priority.json` (written by `tools/fetch_day.py`, so the workflow must run it before the fetch steps). The router must then be checked on an area with no tracks.
  - Needs a short plan first: lifts for all of Europe (fetch_lifts radius), file size per area, how the app picks the area, and offline saving of route files.

## Bug: a day shown from the Account window disappears
Reported by the owner. In the Account window ("Your ski days" tab), clicking a day tile zooms the map to it, but the day is hidden when the window closes.

Expected: the window closes, and the day stays drawn with the StatusLine chip ("<date> · <resort>" ✕) until the person clears it.

Code:
- `frontend/src/components/SkiMap.tsx` (~425–436): `trackOn`, `daysOpen`, the effect `if (daysOpen) setTrackOn(false)`, and `showDay`, which closes 'day' and 'account'.
- `frontend/src/components/useTrackView.ts`: async `toggle`, `showPreview`.
- `DaySheet.tsx` `useDayFlow` and `DaysPanel`: they draw with the same `showPreview` (`frontend/src/day/preview.ts`).
- `useBackClose.ts`: closing from code pops the history entry.

Suspects:
- A shared preview layer, removed by the day flow's cleanup or unmount.
- The history pop on close re-triggering a clear.
- `accountTab` staying 'days'.

Reproduce it first with Playwright (smoke `--only dayshow`), then fix it test-first. Check the laptop window and the phone sheet.

## Next steps (in order)
1. Finish Task 8. **Done so far:**
   - 15773ff and 7562440 move the smoke test to the new chrome and add a `--only layout` real-size scenario, which passes at 390, 640, 1024 and 1440 px.
   - `follow` passes. `routing` passes on phones.
   - The docs are updated (e614b48).

   **Left:**
   - `dayshow` fails: `seg-tracks` never shows on the old tile set.
   - Desktop `routing` fails at "segment over a route": the route panel now stays beside the segment card on laptops.
   - Investigate both: is it the UI or the old tiles?
   - Not run: `sun`, `offline` and the full smoke run, which needs fresh tiles.

   Original brief, for reference: Brief: `.superpowers/sdd/2026-12-20-map-ui-overhaul/task-8-brief.md`. The report so far is `task-8-report.md` in the same folder, if present. Check `git status` and `git log` for its uncommitted or new work.
   - Update `frontend/e2e/smoke.mjs`: it still drives the removed ⋯ rows `more-route`, `more-group` and friends.
   - Screenshot and check 390×844, 640×800, 1024×768 and 1440×900 with no page scroll and no overlaps.
   - Update the docs that mention the old menu or the "Map view" button.
   - Add one line to `docs/SETUP-TODO.md`: redeploy the day server.
   - Rules: never run smoke with `--live`, then `rm -rf /tmp/skimap-e2e-*`. Never stage `ski_renderer/target` (restore it with `git checkout --`).
2. Final whole-branch review of the map overhaul. Use the most capable model, on the range `6429e20..HEAD`, with the plan's Review Focus. Fix Critical/Important findings test-first, in one wave.
3. Push. Every commit ends with the session trailer lines (see earlier commits).

## Owner to-dos (not agent work)
- Do a manual browser pass of the Studio at 1280×720, and of the new map UI on a phone and a laptop.
- Merge the branch.
- Redeploy the day server on the VM (new days fields, hide endpoint, studio changes).
- Run `python -m day.reclean --dry-run`, then `python -m day.reclean`.
- Cut the GPS jump at the start of archive track `2023-12-09b.gpx` (descent 1896) in the Studio. It is why a lift looked like a light-blue run.

## Rulings made on the owner's behalf
### Studio redesign
Ruling: 5b creates timelineModel.ts with classes()/focusFeatures(); Task 6 adds speeds/jumps/xToIndex/indexToX to it — plan order runs 5b first — cost if wrong: trivial merge.
Task 0: Ruling: along-track 300 m end cut (step 3a) stays inside resorts — brief names only the radius erase (3b) — cost if wrong: ~300 m lost at each day end.
Task 1: Ruling: "outside" = >20% points beyond 5 km box + 2 km round centre (resorts have no bbox); "fast" p95 excludes jump steps — sensible, no bbox data — cost if wrong: warning thresholds retuned later.
Task 1: Ruling: re-reviewer's "stale warn on pre-fix databases" needs no migration — the warn column is new in c2c5806 and never deployed, so every live row starts null — cost if wrong: none.
Task 2: Ruling: Unsorted chip stays = not bin && !checked — plan says '"unsorted" (New) files' and filter key is 'new'; server's per-resort "new" count is the same set — cost if wrong: chip count includes map-state unchecked tracks.
Task 2: Ruling: Approved chip = checked (any state but bin); Official chip = source==='archive' (plan line 39) — cost if wrong: chip relabel.
Task 2: Ruling: accept without a DOM interaction test for the anchor wiring — repo has no jsdom/testing-library and the plan forbids new deps; pure-function test + clickSelect shape assertions cover it — cost if wrong: wiring regression goes unnoticed until manual use.
Task 3: Ruling: km column gets filled — server computes km in the same pass as warnings and caches it with them — mockup shows km; an empty 56 px gutter wastes the list — cost if wrong: small extra server work.
Task 4: Ruling: >500 clean files → one confirm approves the first 500 (dialog says so) — keeps one confirm/one Undo row per batch and the 500 cap — cost if wrong: a second click for big resorts.
Task 5b: implementer af6c23ce947f8b71f, 0d5811c. Ruling: wiring into ResortView + renderer's 40 m min-run merge belong to this task (owner sees the result; brief says 'same as the renderer') — sent back before review — cost: one extra round.
Task 7: Ruling: controller fixed the three wording lines directly (391ecc6) — each is a verbatim correction the reviewer specified; resuming an implementer costs more than the edit — cost if wrong: none (docs only, checked against reviewer's code citations).
Final: Ruling: filter/search change prunes the selection to visible rows; bar acts only on what it shows — Review Focus 4; cost if wrong: re-select after switching chips.
Final: re-review of fix wave: 6/7 fixed; residual Important: reclean unsafe path writes tracks.edits=null. Ruling: load-bearing data safety before a one-shot live run → one targeted fix by the same fixer (not a second wave) — cost: one small round.

### Map overhaul (rulings and deferred minors, from the ledger)
Ruling: Task 4 renders a placeholder slot for the days tab (the existing YourDays/DaySheet body); Task 5 swaps in the tiles body — keeps each task shippable — cost if wrong: small rewire.
Ruling: "Tonight" = uploaded today (server local date) since build time isn't recorded; user Hide is a separate uploads.user_hidden flag so visitors can't undo a studio hide — cost if wrong: label/semantics tweak.
Task 0: complete (no commit — cause is data: GPS jump at the start of archive 2023-12-09b.gpx, descent 1896; editor cuts it in the studio). Ruling: no task review for an evidence-only finding with no code change — report has coordinates and ruled-out causes — cost if wrong: none to code.
Task 0: minor (deferred): build_tiles has no jump filter; a server-side speed split could be its own task.
Task 2: minor (deferred): SidePanel bottom-0 ignores bottom safe area; Modal tablist lacks tabpanel and holds an <a>; tests markup-only (no Esc/focus/outside-click behaviour tests); Done 44px phone size unverified
Ruling: panels at 640–1024 px — chromeLayout gains optional viewportWidth; each SidePanel gets an explicit width = min(420, viewport-16) alone, min(420, floor(viewport/2)-8) when both open; offsets = width+16 — keeps the 420 design on laptops, never overlaps — cost if wrong: narrower panels on small laptops.
Task 2: minor (deferred): each open window's keydown listener calls windows.escape(), so the top close runs N times per Esc (closes idempotent today); one module-level listener would fix it
Ruling: Task 3 buttons call existing show(id) paths until Tasks 4–7 move windows into shells; owner Reports leave ⋯ (Account row + ?review=1 remain); day/friends/route buttons hidden when feature disabled — cost if wrong: one more wiring pass.
Ruling: interim Legend/Toolbar offset on wide screens while route/group are still bottom cards is accepted until Tasks 6–7 — branch is pushed mid-plan only — cost if wrong: a merge mid-plan shows a stray shift.
Task 3: minor (deferred): BottomBar <nav> aria-label; unused accountInitial/accountRowValue; SunSheet lift lacks safe-area; no SkiMap wiring tests
Task 3: minor (deferred): SearchRow onClick wiring and wide-screen exclusion not pinned by tests; 375 px fit not browser-verified (Task 8 Playwright check covers it)
Ruling: Task 4 — editor flag from existing /day/me editor field via useDaySession; day-flow sign-in keeps SignInSheet until Task 5; days tab placeholder until Task 5 — cost if wrong: small rewiring in Task 5.
Ruling: no Studio row in the phone Account sheet — the Studio is laptop-first — cost if wrong: one row later.
Task 4: minor (deferred): useAccountState me() lacks a dayEnabled() guard (runs only with window open + token)
Ruling: Task 5 — one shared YourDaysBody for the wide day Modal, the Account days tab and the phone full sheet; wide day-flow sign-in renders inside the day window; map preview stays drawn under the window — cost if wrong: preview hidden behind the window until it closes.
Task 5: minor (deferred): phone sheet title "Add your ski day" vs day.mine; pr-12 squeezes sketch; double refresh at batch end; DaySheet ~480 lines; delete confirm cramped in 2-col tiles
Ruling: phone preview — DaySheet drops from full to resizable (medium detent) while checking/preview so the map shows — matches the old behaviour — cost if wrong: one more size switch.
Ruling: shown-day dismiss — a small dismissible chip in the StatusLine ("<date> · ✕"), like OfflineChip/GroupChip — no new corner clutter — cost if wrong: chip wording.
Task 6: minor (deferred): Account unreachable on phones while route card shows (returns after ‹); no tests for card height/fit padding/top-bar overflow; eslint-disable on fitBounds effect
Ruling: mode chips — one row of 4 chips: Fastest / Up to blue / Up to red single-select + No lifts as an aria-pressed toggle chip (keeps the existing noLifts combination); row may scroll horizontally at 375 — matches approved design — cost if wrong: chip wording.
Ruling: route + friends together on wide — the route panel stays open while 'group' (and small cards like pin/segment) are on top; only Modals cover it; phones keep one-window behaviour (opening Friends minimises route) — Review Focus 2 — cost if wrong: an extra state flag in sheets.ts.
Task 6: minor (deferred): with pin over friends over route, RouteBar hidden until the stack unwinds (route kept)
Ruling: route + friends side by side only when viewportWidth >= 1100; below that a laptop behaves like a phone for this case (opening Friends minimises the route to its bar) — two 420 px panels plus a usable top bar need ~1100 px — cost if wrong: narrow-laptop users switch between route and friends.
Ruling: below 1100 px small cards (pin/segment/…) also cover the route panel like phones; top-bar gap 12 px — a 420 panel + 380 card overlap at 640 — cost if wrong: route panel hidden under a card on small laptops.
Task 6: minor (deferred): under 1100 px, Friends opened over route-over-pin drops the pin from the stack
Task 7: minor (deferred): MeetSetCard on top unmounts the panel until it closes; no toggle/null-anchor/focus hand-off tests
Task 7: minor (deferred): fallback anchor ignores an open right panel (unreachable while the Toolbar is mounted); resolveAnchor casts a plain object to DOMRect

## Records
- SDD ledgers (git-ignored, local only): `.superpowers/sdd/2026-12-19-studio-redesign/`, `.superpowers/sdd/2026-12-20-map-ui-overhaul/` (progress.md, briefs, reports, reviews).
- Process used: subagent-driven-development. Per task: sonnet implementer → sonnet review → fix rounds → haiku/sonnet re-review → push.

## Skills a fresh session needs
Check first with `ls ~/.claude/skills/` and the session's skill list. The master prompt below relies on these.

| Skill | Used for | Where it comes from |
|---|---|---|
| `subagent-driven-development` | running the remaining work as tasks, each reviewed | user skill in `~/.claude/skills/`. Its scripts must be there: `scripts/sdd-workspace`, `task-brief`, `review-package` |
| `executing-plans` | inline execution of small fixes (`scripts/task-start`, `task-done`) | user skill in `~/.claude/skills/` |
| `writing-plans` | the plan for Europe-wide route planning | user skill |
| `brainstorming` | design for Europe-wide route planning, before the plan | user skill |
| `test-driven-development` | every fix, red then green | user skill |
| `requesting-code-review` | the final whole-branch review (`code-reviewer.md` template) | user skill |
| `superpowers:systematic-debugging` | the shown-day bug, the dayshow and desktop routing smoke failures | superpowers plugin |
| `superpowers:verification-before-completion` | before saying anything is done or pushing | superpowers plugin |
| `superpowers:finishing-a-development-branch` | the end of the branch | superpowers plugin |
| `graphify` | answering "where is X" questions cheaply, to save tokens | `https://github.com/Graphify-Labs/graphify`, installed by the cloud environment's setup script into `~/.claude/skills/graphify/` |
| `apple-design` (optional) | a UI check of the new chrome on phones | user skill |

Not skills, but needed:
- Playwright and Chromium come pre-installed in cloud sessions. Don't run `playwright install`.
- The SDD templates `.superpowers/sdd/implementer-instructions.md` and `reviewer-instructions.md`, and the ledgers, are git-ignored. A fresh clone won't have them. Use the skill's own `implementer-prompt.md` and `task-reviewer-prompt.md` instead, and start a new ledger with `sdd-workspace`.
- If a user skill is missing, the superpowers plugin has a skill of the same name (for example `superpowers:subagent-driven-development`). Use that one.

## Master prompt (paste into a fresh session to finish everything)

```
You are continuing work on branch claude/clever-gates-kci1fs of skimap/skimap.github.io: a ski map PWA. The frontend is React + TS + Tailwind + MapLibre in frontend/; there is a Python stdlib + sqlite day server in day/ and build tools in tools/. Read docs/HANDOFF.md first: it is the source of truth. Trust git log over memory.

Rules:
- Phones first (375 px); laptop from 640 px.
- Every user-facing string goes in hu and en in frontend/src/i18n.tsx. Colours come from tokens only. No new dependencies.
- Stage by explicit path. Never stage ski_renderer/target (restore it with `git checkout --`).
- Never use R2 credentials or upload anything. Never run the smoke test with --live, and run `rm -rf /tmp/skimap-e2e-*` after every smoke run.
- Never suggest stopping nginx on the VM.
- Commits end with the session trailer used in earlier commits. Push only reviewed, green commits. Check `git merge-base --is-ancestor origin/main HEAD` before each push; if main moved, merge it in.
- Checks:
  - `cd frontend && ./node_modules/.bin/vitest run`
  - `./node_modules/.bin/tsc --noEmit -p tsconfig.json`, then `rm -f tsconfig*.tsbuildinfo`
  - `python -m pytest -q`: 2 known failures, Mac binaries, "Exec format error"
- Use the superpowers skills: systematic-debugging for bugs, writing-plans for new work, and subagent-driven-development to execute (sonnet implementer and reviewer, haiku for small re-reviews, opus for final reviews; never run implementers in parallel).

Do these in order. Use one task review per item.
1. Bug: a day shown from the Account window disappears when the window closes (HANDOFF "Bug" section). Reproduce it, then fix it test-first.
2. Finish map overhaul Task 8 (HANDOFF "Next steps" 1): investigate and fix the failing smoke scenarios `dayshow` and desktop `routing` ("segment over a route"), deciding whether the UI or the old test tiles are at fault. List what cannot run here (sun, offline).
3. Final whole-branch review of the map UI overhaul. Use opus, on the range 6429e20..HEAD, with the Review Focus in docs/superpowers/plans/2026-12-20-map-ui-overhaul.md. Fix Critical/Important findings test-first, in one wave. Give the reviewer the deferred minors and rulings listed in HANDOFF.
4. HIGH PRIORITY: route planning works only in resorts with uploaded tracks (HANDOFF section). Write a short plan (per-area route files for every European OpenSkiMap area; a cheaper first step is the owner's priority areas), then build it with reviews.
5. Update docs/HANDOFF.md to match the new state, and docs/SETUP-TODO.md if the owner has new steps. Push.

End with a short report for the owner: what changed, rulings made, deferred minors, and owner to-dos (deploy the day server on the VM, run day.reclean --dry-run then live, browser check on a phone and a laptop, cut the GPS jump in 2023-12-09b.gpx).
```
