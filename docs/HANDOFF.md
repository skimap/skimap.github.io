# Handoff: branch claude/clever-gates-kci1fs (2026-12-22)

Pick up from here. Trust `git log` and this file over memory. Everything built so far is merged into main (PRs 33 and 34); this branch is main d154b0c plus design notes only. No code of the new plan is written yet. Start at "Next steps".

## State
- **Studio redesign** and **map UI overhaul**: DONE. The whole-branch final review (opus, 6429e20..HEAD) ran here: "ready to merge with fixes". Both Important findings are fixed (see below). The deferred minors are listed under Rulings.
- **Europe-wide route planning** (plan `docs/superpowers/plans/2026-12-20-europe-routes.md`): DONE (R1 build, R2 app, R3 offline), each reviewed.
- **Faster tile build** (plan `docs/superpowers/plans/2026-12-20-faster-tile-build.md`): DONE (F1–F4), each reviewed. See "Tile build times".
- Checks: vitest all green, tsc clean, pytest green apart from the 2 known failures (`test_build_surface_on_real_tracks`, `test_build_vectors_smoke`: Mac binaries, "Exec format error").
- Smoke (`frontend/e2e/smoke.mjs`, never `--live`) passes in full on fresh local tiles, sun and offline included. See "Running the smoke test".

## What this session fixed and built
- **Shown day disappears when the Account window closes.** The real cause was the Reports tab: its Show drew the track under the modal with its own `useTrackView`, which erased the track when the tab unmounted. Fix (313c4e6), designed with the owner from a mockup ("Dock beside the map"):
  - ReportsPanel/ReportsSheet share SkiMap's single `useTrackView`.
  - On a laptop, Show docks Reports into a 420 px right `SidePanel` (no scrim, `chromeLayout` `dock` input). ⤢ goes back to the full window. Esc and Back undock first, then close. ✕ keeps the track and chip.
  - A pressed Show reads "Stop showing".
  - The shown-day chip has a way back ("Your days" / "Reports").
  - The track has a white casing (`day-preview-casing`), and other tracks dim (`MapView` `dim`).
  - 70722fb: the cached report list is forgotten when the sign-in ends.
- **Desktop route lost its Back entry** under a segment card at ≥1100 px. This was the real UI bug behind the desktop `routing` smoke failure. Fixed in 313c4e6 (RouteSheet `onTop`).
- **Smoke:** `dayshow` failed only on old tiles (no segstats `d`). Fresh tiles pass, and the "on screen" check now waits for the draw (3d0ffe3). Route points are now picked clear of the left route panel (5183854).
- **Europe routes:**
  - `tools/europe_routes.py` writes one content-addressed route file per OpenSkiMap area (`routes/eu/<sha1-16>.json`) plus the index `routes-eu.json` (manifest key `routeseu`). That is 3031 areas, about 50 s, at most about 93 kB gzipped per file.
  - Grades come from OpenSkiMap's 3D coordinates with `est = 1`; times come from the fitted speed model.
  - A run drawn uphill is reversed. Areas with tracks are skipped: `routes.json` covers them.
  - Upload happens before publish (missing keys only), and old files are pruned after it.
  - The app (`route/areaRoutes.ts`, `route/useRouteGraph.ts`) loads `routes.json`, the index and the files of the areas holding From and To (at most 2), merged.
  - Saving an area offline keeps the index and the area files that meet it.
- **Studio "Cut this jump"** now cuts at once and shows "Stretch cut out." with Undo (7ea5120). Before, it only marked the range, and the button stayed.

## Tile build times
Measured on the 4-core cloud container. Before this session a full local build took 50 min.

| stage | before | now |
|---|---|---|
| EU sun batch | 20 min (budget) | 0 with `--eu-minutes 0`; CI keeps the 20 min budget until every area is done |
| surface (35 areas) | 12.6–15.5 min, one core | 5.1 min with the default 3 workers (`--jobs N`) |
| sun.bin (tracked resorts) | 12 min, every build | only resorts whose runs changed; the rest come from `sun/v1/` in the bucket |
| everything else | about 3 min | unchanged |

- Each stage prints `stage <name>: <s>s`.
- 4 surface workers peaked at 12.5 GB summed RSS, so the default is 3, which peaked at 10.8 GB with the largest single worker at 6 GB. On a smaller machine use `--jobs 1` or `--jobs 2`.
- The surface outputs are byte-identical to the serial build on the real 35 areas. segments.pmtiles is the exception: tippecanoe writes different bytes for identical input on every run, while its decoded tiles are identical.

## Running the smoke test locally (cloud session)
The tile build needs things a fresh container lacks:
- `pip install -r requirements.txt -r requirements-tiles.txt`, and `apt-get install tippecanoe`.
- A Linux renderer: `cd ski_renderer && CARGO_TARGET_DIR=/tmp/rtarget cargo build --release`, passed with `--renderer`. The tracked `ski_renderer/target` holds Mac binaries; never stage it.
- `python merge.py --html-only` (writes `frontend/public/map_data.json`), then `python tools/fetch_lifts.py` and `python tools/fetch_runs.py`.
- `python -m tools.build_tiles --local DIR --skip-basemap --work WORK --renderer /tmp/rtarget/release/ski_renderer --eu-minutes 0` (`--eu-minutes 0` skips new European sun and terrain shading, about 20 min, and still publishes what DIR already caches; each stage prints its time).
- `cd frontend && node e2e/smoke.mjs --site DIR [--only X]`, then `rm -rf /tmp/skimap-e2e-*`.
- Never `--live`.

## Next steps (in order)
Approved by the owner on 2026-12-22. The owner expects a big day: about twice the usual limit and a limit reset. Still, finish, review and push each step before the next, so a stop at any point leaves the branch mergeable.
Work on branch `claude/clever-gates-kci1fs`. The notes are in `docs/superpowers/specs/2026-12-22-*.md`; write a plan per block with writing-plans.

**The first day (2026-12-23) the owner is skiing, with a phone only.** Merging, the VM, the reclean and the backup test wait until the owner is at a computer again.
- Build, review and push everything on the branch; nothing goes live. Do not wait for a merge between steps, and do not ask for anything that needs a computer.
- S1, S8, the new safety check and "undo" only work once merged: test them locally or with a dry run and say so in the report.
- Pictures (Hochkar) and questions must be readable on a phone. Make the E0 test set a phone page with big Yes / No / Not sure buttons, one place at a time. Until it is corrected, tune on the draft and leave the final score open.
- Collect all computer work in one list, "When you are back at a computer", in the order to do it, with exact commands.

**Block A: quick wins**
1. Build speed S1 (European sun only at night) and S8 (the VM starts the nightly; today it really starts around 08:00 to 09:00 UTC), with the "map is old" warning. Notes: `build-speed-round-2`, `safety-and-freshness` 3.
2. Segmenting task 0: the resort list from the tracks. Notes: `junction-segments`.
3. Check before publishing, and undo. Notes: `safety-and-freshness` 1 and 2.
4. Segmenting task 1: partly tracked slopes, together with the data of the `names` layer (one contract for `tools/europe.py`).
5. Map rotation and the compass. Notes: `map-rotation-names`.

**Block B: segmenting** (`junction-segments`)
6. E0, the test set: draft it early, so the owner can correct it while block A is built.
7. Task 2, uphill in the day server. Then E5 and E7, then task 3.
8. Task 4 (best cuts; its penalty is set again after task 6) and task 5 (pass counting). First Hochkar before/after picture.
9. E1, E2, E9, then E8; then task 6 (junctions, direction, flat hubs) and task 7 (lift splits). Hochkar pictures after each. Stability gate before going live. Build speed S5 before E8 goes live.

**Block C: the rest**
10. Offline for all of Europe and sun data. Notes: `offline-europe`. Build speed S4 first.
11. Slope and lift names: drawing and the two switches (the data comes from step 4).
12. Build speed S2, S3, S6, S7, S9 to S11. S12 only if many sun areas are still open.
13. "Your day is on the map" and freshness on the card. Remaining experiments (E3, E4 only if needed; E6, E11, E10, E12, E13).

**What the owner has to do:** correct the E0 test set (15 places marked by two people); update the day server on the VM once steps 1, 3 and 7 are merged, then run `day.reclean` (dry run first), which restores the uphill stretches; the backup restore test; optionally attach a few own Hochkar GPX files.

Other candidates:
- The deferred minors under Rulings.
- Caching the surface per area: it depends on points, runs, lifts and decisions, so the key needs care.

## Owner to-dos (not agent work)
- Redeploy the day server on the VM (days fields, hide endpoint, studio changes).
- Run `python -m day.reclean --dry-run`, then `python -m day.reclean`.
- Browser check on a phone and a laptop: Account → Your days / Reports → Show (the dock), route planning in an area with no tracks, the Studio at 1280×720.
- In the Studio, cut the GPS jump at the start of archive track `2023-12-09b.gpx` (descent 1896). It is why a lift looked like a light-blue run.
- Merge the branch. The first tiles build after the merge uploads the 3031 area route files once (about 100 MB raw).

## Rulings made on the owner's behalf
### This session (2026-12-20)
- Ruling: Reports Show docks beside the map on laptops (owner's choice from the mockup); phones keep the sheet, which shrinks so the map shows.
- Ruling: no test for forgetting the cached report list on sign-out (70722fb): two one-line resets, trivial.
- Ruling: Europe routes skip the "priority areas first" step: the full build takes about 50 s.
- Ruling: Europe routes take grades from OpenSkiMap's coordinate heights (`est = 1`), not the terrain model; tracked areas get no area file; files are content-addressed so unchanged areas are never re-uploaded; at most 2 area files load.
- Ruling: no hook test for the route graph's memo fix (3f87ce6): the repo has no DOM test environment and no new dependencies are allowed.
- Ruling: "Cut this jump" saves at once (no second press); Undo in the notice takes it back. Any unsaved trim in the draft is saved with it, as the existing Cut button does.
- Deferred minors from the final review: `uploads_of` recomputes km/sketch for every upload under the lock and ignores studio edits; DayTiles "Show again" is a no-op for editor-hidden days; chromeLayout: friends panel then Route hides the friends panel; Toolbar maxWidth may ignore the left panel at 640–670 px (unverified); GroupSheet has a redundant useBackClose; a 401 in the days tab may drop Account from `previous` (unverified); `_today()` is UTC where the plan says local date.
- Deferred minors from the fix wave: re-docking via the chip does not refit; the chip label for a reported row is the plain date or target id.
- Ruling (build speed): a sun block built without its canopy, because the source was unreachable or does not cover the place, is cached with a date and retried after 7 days, in both sun.bin and sun-eu.bin. This covers both cases at the cost of one retry a week. A failed retry keeps the old block. A stale block found after the EU budget is spent stays in the output. A run with no canopy at all reuses a terrain-only block whatever its age.
- Ruling (build speed): the default is 3 surface workers, not 4 (memory, see "Tile build times"). The surface is not cached per area this round.
- Deferred minors from build speed: a resort whose `build_resort` returns None is rebuilt every build (rare); a future-dated `terrain_only` marker counts as young; the `needs_fork` tests also run on macOS, where fork is available but not the default.
- Deferred minors from Europe routes: a run in two areas lands in one area file only; one failed area file fails the whole graph (a partial graph would be kinder); `routes.json` failing fails everything (as before); offline prune deletes area files fetched online but never saved (refetched next time); the area files' size is not in the offline size estimate.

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

## Master prompt (paste into a fresh session to continue)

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

Do the "Next steps" in docs/HANDOFF.md in order, one task review per task, then update HANDOFF and push. End with a short report for the owner: what changed, rulings made, deferred minors, and the owner to-dos from HANDOFF.
```
