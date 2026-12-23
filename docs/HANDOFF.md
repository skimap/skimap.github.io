# Handoff: branch claude/optimistic-goldberg-xro4ak (2026-12-23)

Pick up from here. Trust `git log` and this file over memory. **Blocks A and B are built, reviewed and pushed on this branch, and nothing of them is live**: they go live when the branch is merged and the day server on the VM is updated (see "When you are back at a computer"). Next is Block C, at "Next steps".

## State
- Branch: main d154b0c, then the design notes, Block A (`claude/tender-gates-nhn0ao`, pull request 35), then Block B (pull request 36). **Pull request 36 holds both blocks**, so merging it alone is enough.
- Block B's plan: `docs/superpowers/plans/2026-12-23-block-b-segments.md`. Design, results and figures: `docs/superpowers/specs/2026-12-22-junction-segments-design.md`.
- Checks at the end of Block B: pytest 1663 passed, 5 skipped, and the 2 known failures (`test_build_surface_on_real_tracks`, `test_build_vectors_smoke`: Mac binaries, "Exec format error"); vitest 2215 passed, 1 skipped; tsc clean.
- Smoke on the small local Kaprun site: viewport, chips, day, top, rotate, dayshow, polish, route, sequences, layout, routing and follow ran without a failure. Not run: sun, and offline beyond its first part (that site has only one resort).
- Stability gate (`tools/surface/check.py`, may fall 3 points at most): 73.1 % and 69.1 % with two seeds, against 67.3 % before Block B.
- Never tried for real, because it only works once merged: Block A's workflows, the nightly start from the VM, the map warnings on a phone, the undo against the real bucket; `day.reclean` with Block B's rules on the real days; a full tile build with Block B (a cloud container runs out of memory). Not tried on real devices: turning the map, the travel arrow.

## What Block B built
| Step | What it does now | Where |
|---|---|---|
| 7. Uphill in the day server | A run keeps its short rises, flat stretches and run-outs. Before, each small bump ended the run, and a short piece between two bumps was thrown away (the lone pair of segments at the top of Hochkar) | `day/clean.py` |
| 7. Uphill on the map | Short climbs are drawn grey-blue with their own card text, and routes count them | `ski_renderer`, `tools/surface/*`, `tools/edge_grades.py`, `tools/routes.py`, `frontend/src/map/style.ts` |
| 8. Pass counting | A segment counts the runs that really ski along it; steepness is height lost along its own line | `tools/surface/passes.py` |
| 8. Best cuts | Built and measured, **off**: no steadier than today's cuts | `tools/surface/cuts.py`, `best_cuts` |
| 9. Junctions | Segments are cut where runs meet or part, by where people ski and in which direction. A pass claims ground beside a line only as far as it runs parallel to it. Flat meeting places are "hubs" (average steepness only, no direction); a way skied in both directions is a "link" (steepness without a sign) | `tools/surface/junctions.py`, `segments.py` |
| 9. Stray bits | Bits of a segment that hang on by a corner or a narrow neck go to the neighbour | `segments.py` |
| 9. Direction | An arrow on the map and in the card shows the travel direction; ticks show the sideways tilt | `MapView`, the segment card, tile layer `arrows` |
| 9. Lift splits | Two slopes on either side of a drag lift that nobody crosses are cut along the lift | `tools/surface/divide.py`, `lift_splits` |
| 9. Studio count | Lists the Studio decisions that would no longer find their segment | `tools/surface/loose.py` |
| 6-9. Experiments | E1, E2, E5, E7 and E8 do not beat the plain rules. E9 is kept for the final score as a second opinion | the spec, `experiments/segments/` |

## What Block A built
| Step | What it does now | Where |
|---|---|---|
| 1. Build speed S1, S8 | Only the nightly builds new European sun. The day server starts it at 02:17 UTC; GitHub's own late schedule does nothing when the map is under 12 h old | `tools/build_gate.py`, `day/nightly.py`, `tiles.yml` |
| 1b. "The map is old" | One push to the owner when the map is over 26 h old or the last build failed, one when it works again | `day/mapwatch.py`, `push-config.js` |
| 2. Resort list from the tracks | A ski area is "tracked" when tracks lie on its runs. 53 areas instead of 35 circles; Hochkar joins by itself with its first track | `tools/tracked_areas.py` |
| 3. Check before publishing | A build that loses a resort, over 20 % of a resort's slopes or over 10 % of the descents stops, and the old map stays. Hidden, binned and deleted tracks do not count. `accept_changes` lets it through | `tools/publish_check.py` |
| 3b. Undo | Three builds are kept. "Back to the previous map" in the Studio (owner and editor), or the workflow of that name. Automatic builds pause until "Update the map now" | `tools/undo_build.py`, `undo.yml`, `day/builds.py`, `studio/MapBuild.tsx` |
| 4. Partly tracked slopes | An official slope is dashed only where no track covers it. Nearly blank official line fell from 72.5 to 1.5 km. `europe.pmtiles` shrank from 67.6 to 38.9 MB. The `names` layer is in the tiles, not drawn yet (step 11) | `tools/clip_runs.py`, `tools/europe_names.py`; the layer contract is in the docstring of `tools/europe.py` |
| 5. Turning the map | Two fingers on a phone, right-drag or Ctrl-drag on a laptop; a compass turns it back | `map/bearing.ts`, `CompassButton.tsx` |
| 6. E0 | See the next section | `experiments/segments/e0/` |

## The E0 test set
- Phone page (private): https://claude.ai/artifact/4rPfoUnUoLjVRWcD5V3Az9
- 77 places and 20 days. **The owner answered all 97 on 2026-12-23**; the answers are in `answers.json`. 60 of 69 firm drafted places were confirmed. In the days, the usual mistake is a lift drafted as "rise" (37 stretches).
- **Still open, so the final score stays open:**
  1. A second person answers 15 places, on the owner's phone (the page is private): tap **?**, then "I am the second person".
  2. Days 10, 11, 16 and 17 are marked wrong without a marked stretch, and day 1 is "not sure". Tap the wrong stretches on the page, or leave them: such a day is not scored.
- A session reads new answers with the tool `mcp__claude-artifacts__db_list` (slug `1f30d4ba-80c4-412b-8e83-ba631bd2b346`, collection `answers`), saves the listing to a file, and runs `python3 experiments/segments/e0/tally.py FILE`.
- Block B read the answers and tuned on them, but did **not** run the final score: it can be done once only, and needs the second person's answers. `python experiments/segments/final.py` scores the shipped junctions and E1, E2, E9 in one go.
- Tune on Hochkar and Kreischberg and the 10 "tune" days only. Kaprun, Nassfeld and the other 10 days are for the one final score.

## When you are back at a computer
In this order. Steps 1 to 4 belong together.

1. **Count the Studio decisions that would come loose, before merging.** The new segments are cut in other places, and a decision finds its segment by overlap. With a pretended "accept" on every live segment, 79 % would come loose; how many real decisions that means depends on what you have set. Nothing is deleted: such decisions stand as "lost" in the Studio. In the repo on this branch, in bash or zsh, with Rust, Python and tippecanoe; fill in the first line (`DAY_URL` is the repository variable on GitHub, `DAY_EXPORT_TOKEN` is in `/etc/skimap-day.env` on the VM). It uploads nothing and can take an hour or more:
   ```
   (
     set -eo pipefail
     export DAY_URL='PASTE_DAY_URL' DAY_EXPORT_TOKEN='PASTE_TOKEN'
     pip install -r requirements-tiles.txt -r requirements.txt
     CARGO_TARGET_DIR=/tmp/rtarget cargo build --release --manifest-path ski_renderer/Cargo.toml
     mkdir -p build/old
     rm -f build/fetch.out
     GITHUB_OUTPUT=build/fetch.out python -m tools.fetch_day
     grep -qx source=live build/fetch.out || { echo "STOP: no live day export"; exit 1; }
     curl -sf -o build/old/latest.json https://tiles.siterkep.hu/latest.json
     for k in studio:studio.json segstats:segments.json; do
       p=$(python -c "import json,sys; print(json.load(open('build/old/latest.json'))[sys.argv[1]])" "${k%:*}")
       curl -sf -o "build/old/${k#*:}" "https://tiles.siterkep.hu/$p"
     done
     SKIMAP_GPX_DIR=build/gpx python merge.py --html-only
     python tools/fetch_runs.py --gpx build/gpx
     python tools/fetch_lifts.py
     python -m tools.build_tiles --input build/gpx --local build/local --work build/loose --skip-basemap --eu-minutes 0 --jobs 1 --renderer /tmp/rtarget/release/ski_renderer
     python -m tools.surface.loose build/day/decisions.json build/old/studio.json build/loose/surface/drawn_segments.geojsonl > build/loose.txt
     grep -v '^ ' build/loose.txt
   )
   ```
   The printed lines give each resort and the total; `build/loose.txt` names every decision. If too much would be lost, do not merge: ask Claude for a rule that carries decisions over. `build/gpx` and `build/day` hold visitors' tracks: keep them on your computer. If `git status` shows `ski_renderer/Cargo.lock` changed, put it back with `git checkout -- ski_renderer/Cargo.lock`.
2. **Merge pull request 36** on GitHub (it holds Block A too; then close 35 if GitHub has not). The merge starts a map build. If that build stops at "Check before publishing", that is no harm: the old map stays, and step 4 runs it again.
3. **Update the day server**, on the VM, only after the merge (it needs the new workflows on main):
   ```
   sudo git -C /opt/skimap-src fetch --depth 1 origin main
   sudo git -C /opt/skimap-src reset --hard FETCH_HEAD
   sudo rsync -a --delete /opt/skimap-src/live/ /opt/skimap-live/live/
   sudo rsync -a --delete /opt/skimap-src/day/ /opt/skimap-live/day/
   sudo systemctl restart skimap-live skimap-day
   curl -s http://127.0.0.1:8787/health; echo; curl -s http://127.0.0.1:8788/day/health; echo
   ```
   Both lines must print `ok`. Then check that the GitHub token is set (prints 1; 0 means follow "The build button" in `docs/setup-day.md`):
   ```
   sudo grep -c '^DAY_GITHUB_TOKEN=.' /etc/skimap-day.env
   ```
4. **Clean the stored days again, then start one build.** This joins runs that were cut at small bumps and brings back uphill stretches, run-outs and runs near the base, at Hochkar too. First the dry run, which changes nothing; then the real one:
   ```
   RUN='set -a; . /etc/skimap-day.env; set +a; cd /opt/skimap-live && sudo -E -u skimap python3 -m day.reclean'
   sudo bash -c "$RUN --dry-run"
   sudo bash -c "$RUN"
   ```
   Look through the lines it lists before the real run. The real run prints its number N; `sudo bash -c "$RUN --revert N"` puts everything back. Then siterkep.hu → Account → **Update the map now**: until that build is done, some re-cleaned runs are missing from the map. If it stops at the check, open the run on GitHub, look at the table of resorts, and if the losses are meant: Actions → *Build and publish tiles* → Run workflow, with a short reason in `accept_changes` (the reason is public: name nobody).
5. **On your phone**: open the site, accept the app update, and see that Account → **Notify me of new uploads and map problems** is on. Without the update, a map warning would read "someone added a day".
6. **Look at it** (5 minutes): the arrows and the joined runs at Hochkar; turn the map with two fingers on the phone and with a right-drag on the laptop; Hochkar and one partly tracked resort (dashes only where nobody skied); in the Studio, "Map from …" and **Back to the previous map** above the list (there from the first build after the merge; no need to press it).
7. **The next morning**: Account shows a build from about 02:17 UTC (03:17 at home in winter).
8. **Backup restore test**, on the homeserver. It works on a copy and changes nothing:
   ```
   T=$(sudo mktemp -d /srv/skimap-backups/.restore-test-XXXX)
   sudo cp -a /srv/skimap-backups/latest/. "$T"/
   sudo python3 - "$T" <<'PY'
   import glob, gzip, json, sqlite3, sys
   d = sys.argv[1]
   db = sqlite3.connect(f"{d}/day.db")
   count = lambda t: db.execute(f"select count(*) from {t}").fetchone()[0]
   print("database:", db.execute("pragma integrity_check").fetchone()[0])
   print("uploads:", count("uploads"), "of", json.load(open(f"{d}/SNAPSHOT.json"))["uploads"], " tracks:", count("tracks"))
   for f in sorted(glob.glob(f"{d}/originals/*.gpx.gz"))[:2]:
       print(f.rsplit("/", 1)[1], gzip.open(f, "rt").read().count("<trkpt"), "points")
   PY
   sudo rm -rf "$T"
   ```
   (Copy the block with the copy button on GitHub: with the indent, `PY` is not seen as the end.) Good: `database: ok`, the two upload numbers are equal, and both files have points.
9. **In the Studio**: go through the decisions marked "lost"; and cut the GPS jump at the start of archive track `2023-12-09b.gpx` (descent 1896). It is why a lift looked like a light-blue run.
## Built before (2026-12-20 to 22, all on main)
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
- **Older state, all DONE and on main:** Studio redesign, map UI overhaul, Europe-wide route planning, faster tile build.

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
- A full build may run out of memory in a cloud container. The compass was tested on a small site of 11 Kaprun tracks with the Europe stage left out.

## Next steps (in order)
Approved by the owner on 2026-12-22. The owner expects a big day: about twice the usual limit and a limit reset. Still, finish, review and push each step before the next, so a stop at any point leaves the branch mergeable.
Work on from branch `claude/optimistic-goldberg-xro4ak`. The notes are in `docs/superpowers/specs/2026-12-22-*.md`; write a plan per block with writing-plans.

**Blocks A (steps 1 to 5) and B (steps 6 to 9) are done**, see above. Do not wait for the merge: Block C builds on this branch.
- Pictures and questions must be readable on a phone, until the owner says they are back at a computer. Add new computer work to "When you are back at a computer", in order, with exact commands.

**Notes from Block B for Block C**
- Build speed S5 comes first among the build steps: Block B's junctions raised the largest worker's memory (4.6 to 5.3 GB measured), and E8's open half needs it.
- E8's open half: "a cut that exists stays until under 50 % of the rounds want it" (`vote_keep`) needs the last build's cuts. It could keep segments, and with them Studio decisions, steady from build to build. If it does not help, delete `best_cuts` and `vote` from `cuts.py`.
- Gate runs (`tools/surface/check.py`): only from a frozen worktree (`git worktree add --detach`), at most two at a time (about 6 GB each); two runs of the same code differ by about 2 points between seeds.
- Hochkar has no archive file. `experiments/segments/hochkar/` has the scripts that cut and draw it from the public tiles.
- The spec asks for before/after pictures of 3 resorts before the live build. The owner has seen Hochkar only.
- At Hochkar, a gap of 143 m in the north east stays on every picture made here: it lies between parts 8 and 9 of one stored day that is only on the server. `day.reclean` should join them (a rebuilt flat like it joins in 9 of 9 tries).
- One area that fails still stops the whole build (the old map stays, and the owner gets the push). Making a failed area keep its last segments would be safer.
- `studio.json` carries `unsure` (possible junctions); the Studio does not show it yet.
- The clip limits (30 and 60 m) were measured on the new segments and stay. The table is in the spec.

**Block C: the rest**
10. Offline for all of Europe and sun data. Notes: `offline-europe`. Build speed S4 first.
11. Slope and lift names: drawing and the two switches (the data comes from step 4).
12. Build speed S5 (first), S2, S3, S6, S7, S9 to S11. S12 only if many sun areas are still open.
13. "Your day is on the map" and freshness on the card. Remaining experiments (E3, E4 only if needed; E6, E11, E10, E12, E13).

**What the owner has to do:** the list "When you are back at a computer"; the second person's 15 places in the E0 test set, and the wrong stretches of days 10, 11, 16 and 17.

Other candidates:
- The deferred minors under Rulings.
- Caching the surface per area: it depends on points, runs, lifts and decisions, so the key needs care.

## Rulings made on the owner's behalf
### Block B (2026-12-23)
Each with what it costs if wrong.
- No final E0 score yet: no second answers, five days unusable. Cost: E9 stays an experiment.
- The day server says "lift" only for a climb of 12 m or more that is slow for 2 minutes, or 8 m or more that is straight and steady for 40 s; otherwise it keeps the climb. Cost: a short magic carpet may look like skiing uphill.
- A run joined by `day.reclean` is hidden when any of its old parts was hidden. Cost: a visible part may vanish until it is shown again.
- A rise is drawn from 2.5 m and 25 m; a short bump also needs other passes that climb there. Cost: a counter-slope skied once keeps the slope colour.
- Average steepness is height lost along the segment's centre line, like the official figure. It was 1.3 points less steady than the mean over all cells (noise is about 2). Cost: one switch back.
- Greedy cuts stay; best cuts and voting are off (see the spec). Cost: some dead code until Block C.
- Flat hubs show only their average steepness and no direction; links show theirs without a sign. A cell is claimed less the less parallel a pass runs (owner's wish). Cost: thin side arms where a pass wanders off.
- Splitting side-by-side slopes further was tried and left out: it split 0 of 1982, or broke "two lines with crossovers are one slope". Cost: two close lines with a strip under 20 m between them stay one segment.
- A lift splits a slope when both sides are at least 12 m wide on average and skied for 120 m, one pass is enough. Cost: a thin one-track segment beside a lift.
- Bits whose neighbour touches them no more than their own neck stay: moving them only swaps who has the stray bit. Cost: a few remain.
- Decisions keep the overlap rule (0.5 to match, 0.8 to stay accepted). Cost: accepts to redo, see step 1.
- The Direction row also shows on old tiles. Cost: none.

Deferred minors:
- **Day server:** a published part can end just under 30 m after its run-out. Copies of a track are found by exact position only.
- **Segments:** ground skied both ways counts only passes in its own direction unless it is a link. A run's "of n" number includes its hubs. A segment whose counted passes give no steepness can still be flattened over a confirmed climb. The six-pass minimum of the vote is per stretch, not per bin. A large flat base with a crossing can take in a long flat two-way path beside it. Trunk cells in a junction can read up to 0.06 of sideways tilt too much. A pass that starts where a line ends counts as parallel.
- **Map:** a slope that turns inside a hook of over 30 m can keep its tilt ticks. Small uphill arrows pointing south-west look like an L. An app that has not updated yet shows a rise as an outline without colour.
- **Tests:** best cuts with a climb and with pass weights, and the seed of `check.py`, have no test of their own. The card's wrap test only checks that "truncate" is gone. `test_fetch_day.py` sometimes fails to collect under xdist. The smoke's `day` part has a race in its dark round when the machine is busy.
- **Tools:** `loose.py` matches again for every loose decision (slow with thousands). `divide.py` measures the longest path of a piece again on every pass. `e5_kalman.py`'s comment "nan: not counted" is wrong.
- **Day cleaning:** a Studio cut that reaches a run's edge is extended by `day.reclean` up to the next stored run, so nothing beside it is published; a cut beside a stored run that cannot be found again keeps the whole upload hidden. Both are listed in the dry run.
- **Machine:** one test of the GPX reader (`test_two_concurrent_parses`) failed once while other heavy jobs ran, and passed alone. `tiles.yml` runs pytest before each build, so a very slow runner could stop one.

### Block A (2026-12-23)
Each with what it costs if wrong.
- "The map is old" warns at 26 h, not 24: a nightly ten minutes later than the last would alarm. Cost: the warning comes two hours later.
- "Built in the last 12 hours" is read from the public map, not from GitHub's list of runs. Cost: none.
- A failure notice closes only when a newer map is live, not when some run ends well. Cost: it can stay open until the next real build.
- Undo pauses builds started by a merge too, until the owner presses "Update the map now". Cost: one tap.
- `undo.yml` waits in its own queue, not behind a running build; a build checks again right before it publishes. Cost: a race of seconds.
- The publish check ignores a loss under 300 m per resort. Cost: one or two lost segments go unnoticed.
- The nightly timer runs inside the day server, not as a separate service. Cost: none.
- A run belongs to its smallest ski area only, or Dolomiti Superski would pull in whole regions. Cost: parts of a linked resort nobody skied show Europe data only.
- The random id of a deleted track is kept for 60 days (`gone_parts`), so a deletion never stops a build. Cost: one small table.
- Untracked gaps from 30 m are dashed, not 60: 60 left 6.7 km blank, 30 leaves 1.5. Cost: a few more short dashes.
- 14.1 km of dashes lie within 25 m of a drawn segment (the design hoped for under 10): they are 40 to 60 m ways from one segment to the next. Cost: a few short dashes near segment ends, until Block B's new cuts.
- The E0 page hides the drafted answer, so it does not lead people. The owner's answers are committed; they hold no personal data. Cost: none.
- `day.reclean` waits for Block B's step 7, so one run does both. Cost: runs near the base stay missing some days longer.

Deferred minors:
- **Build and nightly:** if GitHub's reply to the start is lost, a second nightly may start. A run that decided not to build shows as "Done" in Account and still redeploys the pages. A merge that replaces a waiting nightly drops that night's European sun. The server looks at the ten newest runs only.
- **Undo:** after an undo, an automatic run refused by the pause ends red, so "the last map update failed" may come once. After an undo, runs that were trimmed or hidden by editing a day in the studio since then show until the next build; whole days that were hidden or deleted do not. If the undo workflow itself fails, the Studio still says the map comes back in a few minutes. Publishing from a computer at the same moment as GitHub can clash with the clean-up. If an undo's very last write fails, the live build stays marked as taken back.
- **Publish check:** segments without a resort are compared in 0.2 degree cells, and one near an edge may stop a build. So may emptying the bin of an archive track, or a deletion older than 60 days. `accept_changes` lets it through; the app does not say so, only GitHub and `docs/setup-r2.md` do.
- **Resort list:** runs drawn as areas do not count towards a ski area's size. `fetch_lifts.py` run alone uses the last `tracked_areas.json`.
- **Partly tracked slopes:** European sun computed before this lacks the partly tracked runs until it is recomputed (goes with build speed S9). The id of a filled short gap is picked by unmerged length.
- **Code:** `get_meta`/`set_meta` sit under the accounts comment in `day/store.py`. Some "stage failed" warnings of `tools/build_tiles.py` print the error text into the public build log.
### 2026-12-20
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
- The SDD ledgers are git-ignored and gone with their containers. What mattered from them is under Rulings.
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

## Master prompt for Block C (paste into a fresh session)

```
First run: git fetch origin claude/optimistic-goldberg-xro4ak
Continue from that branch, not from main: Blocks A and B may not be merged yet.
(If git log origin/main already holds "surface: count the studio decisions that would come loose", start from main instead.)
If you must work on another branch, start it from that one.

Read docs/HANDOFF.md first: it is the source of truth. Do ONLY Block C (steps 10 to 13 of "Next steps", designs: docs/superpowers/specs/2026-12-22-{offline-europe,map-rotation-names,build-speed-round-2,safety-and-freshness,junction-segments}-design.md).
Write a plan per step with writing-plans, then build it with subagent-driven-development: sonnet implementer and reviewer, haiku for small re-reviews, opus for the final review, one task review per task. Decide open questions yourself, write each ruling down, and do not stop between tasks.
Start by reading my new E0 answers (HANDOFF, "The E0 test set"); if the second person has answered, run the final score once.
Unless I say I am at a computer, follow the phone rules: nothing goes live, no question that needs a computer, pictures and pages readable on a phone. Send me a phone-size picture after each step I can see on the map.

Rules:
- Never commit a GPX file. Files I attach are only for testing.
- Phones first (375 px); laptop from 640 px. Every user-facing string goes in hu and en in frontend/src/i18n.tsx. Colours come from tokens only. No new dependencies.
- day/ must not import tools/.
- Stage by explicit path. Never stage ski_renderer/target (restore it with `git checkout --`).
- Never use R2 credentials or upload anything. Never run the smoke test with --live, and run `rm -rf /tmp/skimap-e2e-*` after every smoke run.
- Never suggest stopping nginx on the VM.
- Commits end with the session trailer. Push only reviewed, green commits. Check `git merge-base --is-ancestor origin/main HEAD` before each push; if main moved, merge it in.
- Checks: in frontend/ `./node_modules/.bin/vitest run` and `./node_modules/.bin/tsc --noEmit -p tsconfig.json`, then `rm -f tsconfig*.tsbuildinfo`; `python -m pytest -q` (2 known failures, Mac binaries, "Exec format error").

When Block C is done: update docs/HANDOFF.md, push, and end with a short report (what changed, rulings, deferred minors, what I have to do) and what is left, including the branch name.
```
