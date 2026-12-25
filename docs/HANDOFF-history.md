# The history of the project until 24 December 2026

> Moved here from HANDOFF.md. It is a record, not the current state: what stands now is in [HANDOFF.md](HANDOFF.md).

Pick up from here. Trust `git log` and this file over memory. **UX A, B, C, the calmer map (UX D, tasks 1 and 2), the look pass and the three things the owner asked for on 24 December are merged (pull requests 39 to 48). UX E is under way:** the owner asked for a third cut, one long film that shows everything; scenes 1 to 4 are approved, and the whole film (2 min 20 s) is with the owner (`video/lejto/README.md`). UX D, tasks 3 and 4, are not started.

The names repeat: "Block A, B, C" further down are the map engine's blocks, done on 23 December. The new ones are called **UX A to UX E** here.

## Start here
1. Pull requests 43 to 52 are merged. Number 52 (24 December) brought the whole third cut, "Hol találkozzunk?", the way not taken in grey, the missing runs on every ski area's page, the end of a false "Offline", and a tapped slope without recordings outlined on the map. **The long film is approved ("The big film is good") and the only video**: the owner saw four short clips on 24 December ("These weren't as good. Just keep the big film") and dropped them, and the pictures for the groups too. The map build of 24 December is out, and the live page of Hochkar says what the film says (25, 17, 8); `resort` was filmed again from it (`--size 1620x4050`).
2. Read the design: `docs/superpowers/specs/2026-12-24-ux-review-changes-design.md` (short, what changes and why), then only the plan of the block you build.
3. One block per session and per pull request, in this order. After each merge, look at the live site before you start the next.

| Order | Block | Plan in `docs/superpowers/plans/` | How to run it | Stops for the owner |
|---|---|---|---|---|
| 1 | UX A. Make it trustworthy. **Built** | `2026-12-24-ux-a-trust.md` | one session, one review at the end | nothing left |
| 2 | UX B. A better slope card. **Built** | `2026-12-24-ux-b-slope-card.md` | the same | no |
| 3 | UX C. A first screen that explains itself. **Built** | `2026-12-24-ux-c-first-screen.md` | the same | no |
| 4 | UX D, tasks 1 and 2. The calmer map. **Built** | `2026-12-24-ux-d-calmer-map.md` | the same | looks at the pictures in the pull request |
| 5 | UX E. The showcase video, in Hungarian. **Under way**, see State | `2026-12-24-ux-e-video.md` | one session that can talk to the owner | seven times, marked **OWNER** |
| any time | UX D, task 3; then task 4 at least 7 days after task 3 is live | the same as 4 | task 4 changes the map build: a review after every task | no |

A prompt for the background map in two files (its first half, any time):

```
Read docs/HANDOFF.md and build UX Block D, task 3, from docs/superpowers/plans/2026-12-24-ux-d-calmer-map.md.
Use the executing-plans skill. Open a pull request when it is done; do not merge it.
```

For UX E, the next in the order, use this one:

```
Read docs/HANDOFF.md and run UX Block E from docs/superpowers/plans/2026-12-24-ux-e-video.md with me.
Check first that UX A, B, C and the calmer map are live. Use the HyperFrames skill for the video.
New graphical ideas are welcome, animations too: put them on the list of task 4. Never misrepresent
the project: what could look better is improved in the app first, and filmed after.
```

## What the owner decided (24 December)
- All four review blocks are wanted, and after them the video for social media and Facebook groups, to gather more recorded ski days.
- **The calmer map**, in the owner's words: "preserve the original segment coloring, but hide the runs behind them, remove height lines, etc." The picture it was judged by is `docs/superpowers/specs/2026-12-24-calm-map-chosen.webp`. The "etc." was read as: dividing lines and direction arrows go too; flat dashes, names, lifts and official lines stay. The owner has seen the picture and raised no objection, but has not said "yes" to each of these. **Later the same day: "I want the height lines back"**, after using the live map. They are on the public map again, with their line in the colour key, but "a little less": one every 10 m, thicker every 50 m (the build has one every 5 m, and the Studio draws them all); the dividing lines, the arrows and the recorded lines behind a section stay off.
- The white stripes on slopes with few recordings stay for now. Without the lines they stand out more. Taking them out needs a map build (`tools/surface/export.py`, `STRIPE_*`); the owner has not decided.
- For the video: new graphical ideas are welcome, the project must not be misrepresented, and what could look better is improved before it is filmed.

## State
- **UX E, after the first cut** (the entry about its beginning is below):
  - The first cut, "Kéknek jelölik" (36 s, two shapes), was sent to the owner. The project is in `video/`; footage, recordings and rendered files are never committed.
  - The owner then asked for the recorded ski areas, the sun and the group features in the film, and for new things: **a switch that prefers sunny slopes** in the route planner, **a page for every recorded ski area**, and **"Síterepeim"**, a map of one's own ski areas with a picture to share. Design: `docs/superpowers/specs/2026-12-24-sunny-routes-ski-areas-design.md`; plan: `docs/superpowers/plans/2026-12-24-sunny-routes-ski-areas.md`. All three are merged with pull request 45.
  - The pages need `resorts.json`, a new file of the map build (`tools/resorts.py`). The first build with it ran on 24 December; 55 areas have a page.
  - **The second cut is made** (44 s, two shapes): the sun, the sunny way, a meeting point, "Síterepeim" and the names of the recorded areas came in; the blue-only route went out. `video/SPEC.md` has the scenes, `video/REVIEW.md` the truth check. The weather service refused the filming machine that day, so the app says "Nincs előrejelzés" in the sun scenes; filmed again on another day they could show a forecast, and then `Open-Meteo` joins the credits.
  - **The forecast comes from our own server** (`live/forecast.py`): one ask per ski area an hour for everyone, at every ski area; phones ask Open-Meteo themselves when it cannot answer. It works only after the owner has updated the server (`docs/setup-live.md`, "Updating the server": all `.py` files, not just `server.py`).
  - **A meeting point is set with a tap** since pull request 48 (Barátok, "Találkozó kiválasztása a térképen"). Chromium does not send the small moves of a finger that an iPhone does; `iosHold` and `iosTap` in `frontend/e2e/smoke.mjs` do.
  - The owner gave recordings from five ski areas (Hochkar, Fanningberg, Piancavallo, Kitzsteinhorn, Klippitztörl) and said they may be shown. They stay out of the repository.
- **UX A is merged** (pull request 39). Its last step, the privacy notice, is live with pull request 46: the owner answered the ten questions on 24 December (`docs/privacy/2026-12-24-draft.md` lists the answers).
- **UX E is under way** (pull requests 43 and 44 are merged). Tasks 1 to 5 are done; the owner picked the story "Kéknek jelölik" on 24 December. **The film is cut in both shapes** (`video/SPEC.md` says how it looks and how to make it again, `video/REVIEW.md` checks it against the live map, `video/POST.md` has the texts). Left: the owner watches the draft and says yes, also to Hochkar being named in it; the new privacy notice goes live; then the numbers are read again on the day of posting, and the owner posts.
  - **Pull request 45 mends a blank page**: a shared route link broke the site when the map's style came late (`RouteSheet.tsx`). Merge it before anybody shares the film.
  - The owner picked the first eight of `docs/ux/2026-12-24-look-pass.md`; they are live, how is at the end of that file.
  - **The style of the film: a presentation, in the manner of umbrelOS 2.0's launch but not a copy of it** (the owner, 24 December); what that means for us is in `video/SHOTS.md`, with the sound: music and sounds are made by `video/sound.py`, no licence needed.
  - **A ski day is drawn in the steepness colours of the map** (the owner, 24 December), and the map steps back behind it, also before the day is added (`frontend/src/day/steepness.ts`; keep it in step with `classify` and `run_ranges` of the renderer).
  - `video/film.mjs` films a shot frame by frame with the page's clock stopped; `video/shots.mjs` says what each opens and taps. The shots `friends` and `add` need a build against the servers that `video/local_servers.py` starts on this machine (its first lines say how), so nothing reaches the live ones.
  - The owner gave a recording of their own for the `add` shot (Hochkar, 23 December); it stays out of the repository. Still needed: a clear yes that its place may show in the film (the date does not); one GPX file exported from Slopes, so that Slopes can join the help; the privacy draft's answers, before any post.
  - The smoke test of two phones in a group (`node e2e/smoke.mjs --live`) stops at "Bence joins", on `main` (528b0f4) too: it taps the bottom bar while the join card lies over it, and later steps are out of date as well. Not repaired.
- **The calmer map is built** (pull request 42; UX D, tasks 1 and 2). Pictures against the live tiles: `docs/superpowers/specs/2026-12-24-calm-map-built.webp`. What a later session should know:
  - `segment-ground`, a snow-coloured fill in the shape of the slope sections, lies right under the steepness colours and covers **everything** below it: the recorded runs, and the recorded lift rides (the wide grey dashes) too.
  - **A lift's line stays in one piece across the slopes** (the owner, 24 December: "The lift line should definitely stay"). On the public map `lift-lines` lies above the steepness colours, darker and a little wider than in the Studio, so that it reads on them.
  - `buildStyle(..., detail = true)` gives the old look with dividing lines, arrows and the recorded lines. Only the Studio asks for it; a snapshot (`map/__snapshots__/style.test.ts.snap`) holds it still.
  - A tapped recorded run is now drawn on top of the sections, and their colours fade. When a slope section is opened over the run's card, the run steps back until that card returns (`litDescent` in `components/sheets.ts`).
  - The white stripes where recordings are few stand out more now, as expected. Whether they stay is still the owner's to decide.
- **UX C is merged** (pull request 41): the opening view, the closed colour key, the welcome sentence and one route button on phones. The date of a ski day came with it, asked for by the owner. What a later session should know:
  - The welcome sentence is stored as seen in `skimap.welcomed`. A picture or a film of a first visit needs an empty browser; one that should not have it sets that key, or opens a link with a place in it.
  - The key starts closed below 1024 px of width or 700 px of height. A smoke step that needs its rows on a small screen opens it first.
  - **Dates of ski days.** Somebody saw today's date on an old recording: the tiles showed the day of adding, without saying so. Now the app shows the date read from the file before adding, lets the person correct it, and shows that date afterwards. The day server keeps it (`uploads.date`, filled in for older uploads when it starts). **Until the owner updates the day server on the VM, a corrected date is not kept**: the app says so after adding, and the tiles say "Added ..." with the day of adding.
  - The date can be corrected only before adding. A day that is up already with a wrong date must be deleted and added again, as a single file: among several files the phone still remembers it as added (`day/sentMemory.ts`, left for later).
  - **The meeting point's name could not be typed on an iPhone** (reported by the owner). Two causes, both fixed: another sheet opening over "Meet here" threw the draft away, and the sheet's drag cancelled taps with a slightly rolling finger. Reproduced in Chromium only; the owner should try it on a real iPhone.
- **UX B is merged** (pull request 40), all five tasks. What a later session should know:
  - `SkiMap` keeps the tapped point of each slope card (`taps`), not one for all as the plan said: with one, Back from a second card would have led "Route here" to the wrong slope.
  - The slide that keeps the tapped slope in view is `createKeeper` in `frontend/src/map/keepInView.ts`. It waits 300 ms after the tap, because sliding sooner would put a double tap's zoom in the wrong place. It runs for one tap, while that card stays on top, and ends for good at the person's first move of the map or when the app flies or jumps elsewhere.
  - A tap on a slope now moves the map, so a smoke step that taps the same slope twice must ask where it is (`placeAt`, `spotOf`).
  - Closing "Ski days here" by hand also takes the shown track off the map, so none is left there without its Hide button.
- Before UX A, `main` was d1e59ac: the map engine's Block C is merged (pull request 37), and the live map is build `20261223-2301-d1e59ac`. **Not known from here:** whether the day server on the VM was updated after that merge (step 2 of "When you are back at a computer"). UX E needs it.
- The review is a private page of the owner: https://claude.ai/artifact/SL1NGKP9ixdKKp9R2SpsqA (13 findings with pictures).

## Found on the way
- **The white map is the worst of the findings.** 3 of about 150 requests for a piece of the background map got the whole 712 MB file; one such answer to the first request left the map white until a reload. UX A asks again; the file in two parts (UX D, tasks 3 and 4) is the cure.
- The live page has no description and no preview picture for shared links, the app never says how to get a GPX file, and signing in is likely to fail in Facebook's own browser (Google refuses it there; for passkeys there are only reports, not tried by us). UX E, tasks 1 and 2, before the video is posted.
- Zooms in the style are one less than in the address bar.

## Traps for a cloud session
- Reachable: siterkep.hu, tiles.siterkep.hu, GitHub, npm, Google Fonts. **Refused on 24 December:** live.siterkep.hu (friends and ski days), api.open-meteo.com (the forecast), slopes.helpscoutdocs.com and support.strava.com (help on GPX files). UX E needs the last three: the owner can allow them in the environment's settings, or the session asks.
- Pictures of the live site: Playwright with `--use-gl=swiftshader --enable-webgl --ignore-gpu-blocklist`, service workers blocked, and every request other than GET refused, so nothing is ever sent. The map is at `window.__map`. Wait 6 to 9 seconds.
- The HyperFrames skill was not installed in the planning session and is in neither the owner's skills nor the plugin list. UX E, task 5, says how to get it. Its files were read on GitHub on 24 December (version 0.10.67); nothing was run.
- How to run the smoke test is below, under "Running the smoke test locally".

## What only the owner can do
1. Start "Build and publish tiles" on `main` (Run workflow, not Re-run of the failed one): pull request 46 changed only a test, which starts no build. 38 to 46 are merged.
2. Update the day server, now that pull request 41 is merged (below, "When you are back at a computer", step 2). Until then a corrected date of a ski day is not kept, and the app says so.
3. Privacy: done with pull request 46. Cloudflare's visit counter (Web Analytics) is on; the notice names it. Whoever switches it off takes the sentence out.
4. UX E: say how the archive's Ski Tracks and Samsung files were exported; try the link inside the Facebook app on a real phone; choose the improvements, the storyline and the music; name a recording of your own for the film; post it.

---

# Earlier: the map engine's Blocks A to C (2026-12-23)

Written before the merge of Block C, which has happened since. The lists of what only the owner can do still hold where the owner has not done them.

**Blocks A and B are merged. Block C (steps 10 to 13) is built, reviewed and pushed on this branch; nothing of it is live** until the pull request is merged and the day server on the VM is updated (see "When you are back at a computer").

## State on 23 December
- Branch: origin/main 02eed34 (Blocks A and B), then Block C. Plans: `docs/superpowers/plans/2026-12-23-block-c-{offline-europe,names,build-speed,your-day}.md`; the designs they argue from are in `docs/superpowers/specs/2026-12-22-*.md`.
- Checks at the end of Block C: on a8c723c tsc is clean, vitest 2431 passed and 1 skipped, pytest 1847 passed and 5 skipped with only the 2 known failures (Mac binaries, "Exec format error"). The smoke test passed in every part on a8c723c (15 with `--only`, and the Hungarian sun day, the look check and the basemap step), on a small test map of Hochkar, Kreischberg and Kaprun.
- **The first map build after the merge of Blocks A and B stopped at the publish check** (run 51426420518: "Cortina Tofane 4.4 km before, 2.5 km now"). It was no crash and no lost slope: all of that resort comes from one recording that rides the gondola "Cortina Skyline (Son dei Prade - Cianzopè)" down and back. The gondola is in the fresh lift data, and the new renderer takes the ride out. The owner started the build by hand with a reason in `accept_changes`; it went live as 20261223-2146-02eed34 after 33 minutes (run 51439445872).
- Never tried for real, because it only works once merged: Block C's workflow changes (build cache, Sunday compare, tests skipped for a tested commit), a basemap cut beside the other stages, the push on a real phone, sun of a saved area that nobody tracked. No picture was made of a saved area with European sun: the local test site has none.

## What Block C built
| Step | What it does now | Where |
|---|---|---|
| 10. Offline everywhere | Any of about 3100 European ski areas can be saved, with dashed slopes, search by name, routes, sun and terrain shading. An update that breaks off leaves the old save usable. Old saves keep working | `tools/offline_index.py` (format 2), `frontend/src/offline/` |
| 10. Sun without saving | The last ten resorts whose sun was shown stay on the phone. Offline the forecast says how old it is | `frontend/src/sun/`, `components/useSun.ts` |
| 10. S4 | The speed model keeps its published value until it is over 5 % off, so route files change less | `tools/edge_grades.py` |
| 11. Names | Slope names from zoom 14, lift names from 13, along the line; two switches under the map's layers | `frontend/src/map/names.ts`, `style.ts` |
| 12. S5, S10 | A build computes only the areas and stages whose input changed. The cache is in GitHub's `actions/cache`. The whole archive took 853 s cold and 65 s with one new recording, with the same output | `tools/stage_cache.py`, `tools/build_surface.py` |
| 12. European sun | The about 2500 finished sun blocks are read 16 at a time instead of one by one. That read took 8 minutes in every build | `tools/europe_sun.py` |
| 12. S6, S7 | OpenSkiMap's files are fetched once per change; a file with the same bytes keeps its address, so phones do not load it again | `tools/osm_files.py`, `tools/upload_r2.py` |
| 12. S2, S3, S11 | The basemap is cut beside the other stages and less often; the map goes out with the old one and gets the new one after. Europe's routes run beside the tracked ones | `tools/build_tiles.py`, `tools/build_basemap.py` |
| 12. Sunday compare | Sunday's nightly computes everything again and ends red when the cache was wrong. The map it publishes is the fresh one | `tools/build_gate.py`, `tiles.yml` |
| 12. S9 | A section hidden in the Studio leaves everybody's map within about 10 minutes, and shows the official line. Colours, contours and dividing lines follow with the next build | `day/decisions.py`, `/day/hidden`, `frontend/src/day/hidden.ts` |
| 12. E8 | Keeping cuts from the last build was tried and left out; best cuts and voting are deleted | the junction spec |
| 13. "Your day is on the map" | A person who adds a day can ask for one push when it is on the published map, between 8 and 21 Hungarian time | `day/daywatch.py`, `day/store.py`, `frontend/src/day/push.ts`, `components/TellDays.tsx` |
| 13. Freshness | A slope section's card says in which winter it was last recorded, and warns when that is over 3 winters ago | `frontend/src/map/freshness.ts` |
| Asked for on 23 December | **Flat areas** are pale, fade into the slopes around them and carry small slate dashes; they have an entry in the key and no dividing lines around them. Before, only the card said so. The fade is painted into the steepness tiles at the build, the dashes by the app. Yellow with an outline was tried and stood out too much | `tools/surface/export.py` (`flat_share`, `f`), `frontend/src/map/segments.ts` (`flatPattern`) |
| Asked for on 23 December | **Tilt**: yellow arrows point to the low side of the chosen section, on the map and in its card; before, ticks | `tiltArrows` in `frontend/src/map/segments.ts`, layer `segment-tilt` |
| Asked for on 23 December | **"Update the app"** under More looks for a new version and changes to it at once. The silent update stays | `frontend/src/offline/update.ts` (`updateNow`) |
| Asked for on 23 December | **The search list** shows, before anything is typed, every ski area somebody recorded in, not only the 35 named by the archive. Resorts inside a larger area (Val Gardena, Reiteralm) were in no list at all, not even when typed; they are under `more` in `areas.json` | `mark_tracked` in `tools/build_tiles.py`, `frontend/src/map/euAreas.ts` |
| Asked for on 23 December | **Spikes**: a thin sliver of a section along a flat area goes to the neighbour it borders most (Hochkar 10 to 0, Kreischberg 42 to 3; section ids stay) | `_slivers` in `tools/surface/segments.py` |
| 13. Experiments | E6 and E11 (heights), E10 (centre line) and E13 (seasons): none beats today's rules. E12 left 154 places where the methods disagree | the junction spec, `experiments/segments/` |

## What Block B built
| Step | What it does now | Where |
|---|---|---|
| 7. Uphill in the day server | A run keeps its short rises, flat stretches and run-outs. Before, each small bump ended the run, and a short piece between two bumps was thrown away (the lone pair of segments at the top of Hochkar) | `day/clean.py` |
| 7. Uphill on the map | Short climbs are drawn grey-blue with their own card text, and routes count them | `ski_renderer`, `tools/surface/*`, `tools/edge_grades.py`, `tools/routes.py`, `frontend/src/map/style.ts` |
| 8. Pass counting | A segment counts the runs that really ski along it; steepness is height lost along its own line | `tools/surface/passes.py` |
| 8. Best cuts | Built, measured and removed: no steadier than today's cuts | the spec, E8 |
| 9. Junctions | Segments are cut where runs meet or part, by where people ski and in which direction. A pass claims ground beside a line only as far as it runs parallel to it. Flat meeting places are "hubs" (average steepness only, no direction); a way skied in both directions is a "link" (steepness without a sign) | `tools/surface/junctions.py`, `segments.py` |
| 9. Stray bits | Bits of a segment that hang on by a corner or a narrow neck go to the neighbour | `segments.py` |
| 9. Direction | An arrow on the map and in the card shows the travel direction; ticks showed the sideways tilt (arrows since 23 December) | `MapView`, the segment card, tile layer `arrows` |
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
| 4. Partly tracked slopes | An official slope is dashed only where no track covers it. Nearly blank official line fell from 72.5 to 1.5 km. `europe.pmtiles` shrank from 67.6 to 38.9 MB. The `names` layer is in the tiles (drawn since step 11) | `tools/clip_runs.py`, `tools/europe_names.py`; the layer contract is in the docstring of `tools/europe.py` |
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
1. **Merge the pull request of this branch.** The merge starts a map build. Its first run fills the build cache, so it takes as long as before; the second one shows the gain.
2. **Update the day server on the VM right after the merge** (needed for "Your day is on the map" and for hidden sections to show at once). Until then the app hides the new switch by itself:
   ```
   sudo git -C /opt/skimap-src fetch --depth 1 origin main
   sudo git -C /opt/skimap-src reset --hard FETCH_HEAD
   sudo rsync -a --delete /opt/skimap-src/live/ /opt/skimap-live/live/
   sudo rsync -a --delete /opt/skimap-src/day/ /opt/skimap-live/day/
   sudo systemctl restart skimap-live skimap-day
   curl -s http://127.0.0.1:8787/health; echo; curl -s http://127.0.0.1:8788/day/health; echo
   ```
   Both lines must print `ok`. No new settings are needed.
3. **If a build stops at "Check before publishing"**, open the run on GitHub and look at the table of resorts. If the losses are meant: Actions → *Build and publish tiles* → Run workflow, with a short reason in `accept_changes` (public: name nobody). "Update the map now" in the app cannot pass a reason on.
4. **On your phone**: More → "Update the app" (the first time the new version still comes by itself: leave the app for a moment and come back). Save an area where nobody recorded, switch the network off, and look at its dashed slopes, a search by name, a route and the sun. Turn on "tell me when my day is on the map" under your days. After the first new day: does the push come, and does a tap open that day?
5. **The next morning** Account shows a build from about 02:17 UTC. On GitHub, look once at the size of the entry `build-…` under Actions → Caches (10 GB is the limit for all entries together), and on Sunday at the length of the compare run (the limit is 120 minutes).
6. **Backup restore test**, on the homeserver. It works on a copy and changes nothing:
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
7. **In the Studio**: go through the seven decisions (3 "lost" and 4 "drift" after the build of 23 December); cut the GPS jump at the start of archive track `2023-12-09b.gpx` (descent 1896); hide what is left of the gondola ride at Cortina Tofane (about 0.7 km between 12.063 and 12.072 E, 46.519 N).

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

## One list of recorded ski areas, and what a build computes again (24 December)
The owner asked why a build takes 40 minutes, and for one list of the ski areas with tracks. What was found, from the logs of runs 51629482412 (42 min) and 51685714936 (20 min):
- **Any change in `tools/` threw away every kept stage**, also one of a tool a stage never uses. A stage's key now holds the files its module imports, however far down (`code_key` and `sources_of` in `tools/stage_cache.py`). What a stage is handed and does not import must be named in the key, as the terrain model is.
- **The sun of the archive's 35 resorts was computed again for nothing**: every build moved a few hundred points of the routes by a metre. One point in ten of the source is on the half between two rounded values, and the last digit of the arithmetic chose the side; and the network's flat plane was laid at the mean of all the slopes, so that one added slope shifted the rest. Now `_round` in `tools/routes.py` takes off what the arithmetic added, and `plane_at` in `tools/network.py` lays the plane at the middle of a whole degree. Tried on the slopes of six Austrian resorts with Livigno's added: 174 of 4,398 changed before, none now. A kept block is found by its exact slopes; the numbers of its edges are written in new (`with_edge_numbers`).
- **Recorded areas over 16 km from the archive's get a sun block of their own** (`sun_points`): Hochkar, Simonhöhe, Klippitztörl, Kotelnica. A nearer one shares its neighbour's, so that a route across valleys knows the sun all the way.
- **354 ski areas had sun data that the app never showed** (Ski Arlberg, Livigno, Kronplatz): it took the nearest of the 35 within 40 km, slopes there or not. `pickArea` in `frontend/src/sun/area.ts` now takes the area whose slopes are at the point.
- **The European sun of recorded areas lacked their recorded slopes** (Kreischberg had 6 % of its own). An area whose runs differ by over a fifth from its block's is computed again, within the nightly's 20 minutes.
- The circles of the zoomed-out map are the recorded areas of `resorts.json` (`frontend/src/resort/circles.ts`).
- **The first build after the merge computes everything once more.** After it, a change of one small tool should take 10 minutes or less, by estimate: tests 3 min, lists and runs 1 min, publish and the rest. Read the log of the second build and write the measured time here.

## Tile build times
On GitHub (3 workers), from the log of run 51439445872 on 23 December, the last build without Block C. No new European sun or shading was computed (`EU: false`). Whole run 33 minutes; the runs of the days before took 51 to 57.

| stage | before Block C | with Block C |
|---|---|---|
| surface (39 connected pieces of skied ground) | 703 s | only the pieces with something new |
| eu sun (0 computed, about 2500 blocks read) | 477 s | read 16 at a time, about 30 s by estimate |
| publish | 180 s | files with the same bytes are not uploaded again |
| tests | 134 s | skipped for a commit that is already tested |
| routes, eu routes | 121 s, 63 s | skipped when nothing changed |
| europe | 78 s | skipped when nothing changed |
| sun, tracks | 38 s, 29 s | as before |

- Measured here only: the whole archive 853 s cold and 65 s with one new recording; the small test map 3 min 52 s cold and 34 s with the cache. **On GitHub Block C is not measured yet.** The first build after the merge fills the cache, and so does every build after a change of any tool.
- The nightly has 20 minutes for new European sun, counted from after the finished blocks are read: at most about 61 of the 120 minutes allowed, by estimate, until all areas are done.
- Each stage prints `stage <name>: <s>s`. 4 surface workers peaked at 12.5 GB of memory, so the default is 3 (10.8 GB, the largest single worker 6 GB). On a smaller machine use `--jobs 1` or `--jobs 2`.
- In the log, "35 listed", "56 tracked" and "39 areas" are three different things: ski areas named by the archive's recordings, ski areas somebody recorded a descent in, connected pieces of skied ground.

## Running the smoke test locally (cloud session)
The tile build needs things a fresh container lacks:
- `pip install -r requirements.txt -r requirements-tiles.txt`, and tippecanoe **2.79 built from source, as GitHub uses**: the one `apt-get` installs (2.49) drops slope and lift names, and the smoke test's `names` part then fails.
- A Linux renderer: `cd ski_renderer && CARGO_TARGET_DIR=/tmp/rtarget cargo build --release`, passed with `--renderer`. The tracked `ski_renderer/target` holds Mac binaries; never stage it.
- `python merge.py --html-only` (writes `frontend/public/map_data.json`), then `python tools/fetch_lifts.py` and `python tools/fetch_runs.py`.
- `python -m tools.build_tiles --local DIR --skip-basemap --work WORK --renderer /tmp/rtarget/release/ski_renderer --eu-minutes 0` (`--eu-minutes 0` skips new European sun and terrain shading, about 20 min, and still publishes what DIR already caches; each stage prints its time).
- `cd frontend && node e2e/smoke.mjs --site DIR [--only X]`, then `rm -rf /tmp/skimap-e2e-*`.
- Never `--live`.
- Two runs at once need their own copy of `smoke.mjs` with other port numbers and their own `TMPDIR`. In a network namespace the browser thinks it is offline, and many parts fail.
- A full build may run out of memory in a cloud container. The compass was tested on a small site of 11 Kaprun tracks with the Europe stage left out.

## Next steps
Blocks A, B and C are done. Nothing is planned in detail. Candidates, the most useful first:
- **Areas of a run beyond its first.** `keep_run` in `tools/europe.py` keeps only the first ski area of a run. Taking all of them would give Val Gardena and the like their own sun and offline data; it changes the sun cache and the offline index.
- **The final E0 score**: open until a second person has answered 15 places (see "The E0 test set").
- **A lift ridden down, beside its line**: `riding_down` in `ski_renderer/src/main.rs` needs the recording within 5 m of the lift line. At Cortina Tofane it lies 5 to 8 m beside it, so the steep parts of the ride stay a slope. A ride could go on over such a part when the same lift is on both sides of it.
- **E12's list**: 154 places where the methods disagree on a junction, ready as questions for the owner (`experiments/segments/e12_disagree.py` prints it again).
- One area that fails still stops the whole build (the old map stays). Keeping that area's last segments would be safer; the build cache now holds them.
- Section ids on the dividing lines, so that a hide in the Studio takes them away at once.
- `studio.json` carries `unsure` (possible junctions); the Studio does not show it yet.
- Build speed S12 (several jobs for European sun) was not built: 3 to 5 nights finish the rest anyway.
- The deferred minors under Rulings.

**What the owner has to do:** the list "When you are back at a computer"; the second person's 15 places, and the wrong stretches of days 10, 11, 16 and 17.

## Rulings made on the owner's behalf
### Block C (2026-12-23)
Each with what it costs if wrong.
- **Offline.** Speeds are kept still per 5 % steepness bin, not all or nothing. Cost: neighbouring bins may be from two builds, at most 5 % apart.
- The offline index lists sizes, not tiles (format 2). Cost: an app that has not updated yet cannot save until it does.
- A saved area keeps all of the build's shared json (about 10 MB). Cost: a small area shows about 12 MB.
- Three areas whose point in OpenSkiMap is over 30 km from their slopes get a 5 km box. Cost: a save of those three holds the basemap only.
- Within 40 km of a tracked resort the sun comes from that resort, also when a European area is nearer; the saved area's own sun is the first fallback offline. Cost: its block is not used online.
- After an undo to a map with the old index, a resort saved by its id can be deleted, not updated. Cost: a second record, for a day.
- **Names.** Only the first of several names joined by "," or ";" is written on the map. Cost: the second is only on the card.
- **Build speed.** The cache's key holds the hash of all tool code: a change of any tool recomputes everything once. Cost: such builds take as long as before.
- The build keeps numpy and OpenBLAS to AVX2, so that all of GitHub's machines compute the same. Cost: a little slower.
- The nightly's 20 minutes for new European sun now start after the finished blocks are read. Cost: a nightly up to 8 minutes longer until all sun is done; about 61 of the 120 minutes allowed, by estimate.
- Tracks are not cached (the renderer takes seconds). S12 is not built. Cost: none.
- Kept basemap squares stay until the basemap is cut anew for its age. Cost: a larger basemap; when it would pass 3 GB they are dropped.
- `vote_keep` (E8) is not adopted: 7.1 points better over the plan's three resorts, but 0.3 worse over the kept-back half and 3.2 better over all four (the rule asks for 5). Cost: segments stay as steady as now, not steadier.
- Hidden sections: when a phone without signal falls back to tiles of an older saved map, the hidden list is dropped, not the tiles. Cost: a hidden section shows again until the app is restarted.
- A slope hidden while a build runs stays hidden when that build left the sections as they were; when they were cut anew it shows until the next build. Cost: up to a day.
- Hides of every map version count, from the one that cut the shown sections up to the live one. Cost: after an undone build in between, one wrong section may be hidden until the next build.
- A basemap cut over 3 GB is only a warning while an older basemap is live. Cost: new places have no basemap until someone reads the warning.
- **Flat areas** are only the ground where slopes meet that the junction step found flat (`hub`, 196 on the map of 23 December), not every stretch under 10 %. Cost: a long flat stretch inside a run still looks like an easy blue slope.
- The colour of a flat area fades over 12 m on each side of its border, and the steepness shows through by a quarter. Cost: a flat area under about 20 m across is only a little paler.
- A sliver is under 5 cells (15 m) wide and 6 to 60 cells large. Cost: longer thin strips stay.
- The 35 resort circles on the zoomed-out map stay as they are; only the search list grew. Cost: Val Gardena or Arabba have no circle.
- An area within 2 km of one of the 35 is not listed a second time under its other name. Cost: a real neighbour that close shows only when typed.
- Areas under `more` can be found and flown to, but have no sun or offline data of their own, and the owner's "first" list leaves them out.
- The update button does nothing during a save or a followed route and says so. Cost: one more tap later.
- **Your day.** The server looks into the published map for the day, not at build times. A day in which no descent is found waits without end. Cost: one 4 MB read per new map.
- One push per person and build, at most 5 devices, between 8 and 21 Hungarian time (builds end at about 4 in the morning). Cost: some hours' delay.
- Without an answer from the server the push shows the general text. Cost: the owner taps once more to reach the reports.
- On the card a winter starts on 1 September, in the renderer in August. Cost: none visible.
- E3 and E4 were not run (the notes asked for them only if needed). Cost: none known.

Deferred minors:
- Update button: when a second deploy replaces the waiting version during a very long save or followed route, the newer one waits for the next tap or app start (`later` in `update.ts` keeps the first).
- `flat_share` crops to one box around all flat areas of a piece of ground; with flat areas far apart that is most of the grid. Memory not measured on the largest piece.
- A name or a low zoom can hide some of the tilt arrows.
- **Offline:** tiles outside a box that shrank stay until the area is deleted. A failed download of the search list or the shading leaves the record "current". Offline without the sun directory, every map move reads the ten kept entries. Two sun views within milliseconds can drop the newer kept entry. After an offline start on the old build, "Resume" in the same session saves the old build. No test for exactly 5 %, for a failing `shade_sizes`, and the script behind `leaves.pmtiles.b64` is not committed. A json file stored for another saved area still counts in an update's size. A first save that never completed, tried again on a newer build whose route files fail, names a route index that is not stored.
- **Names:** arrows do not make room for names. The thin lift line has no entry in the key.
- **Build:** a commit counts as tested although the requirements are not pinned, until Sunday. A red Sunday compare also skips that run's site deploy. An undo that lands in the few calls before a new basemap is written into `latest.json` is overwritten. A compare run that meets a gap in the terrain data compares nothing for that stage. `build_sun.py --local` does not touch `hashes.json`.
- **Your day:** each look at the push switch costs one hit of the limiter (60 per 10 minutes and address, shared behind one Wi-Fi). A push sent at 20:59 to a phone that is off can arrive in the night. Another account's sign-out on the same phone ends the owner's push there. Without a day server the card has no winter line. A tap on the push reloads an open window.
- **Studio:** a hide made on an older map version shows again when the new build cut the sections anew, until the following build. A section hidden twice needs two presses to show again. A hidden section's official line cannot be tapped until the next build.
- **Machine:** two smoke runs at once disturb each other (fixed ports, shared `/tmp/skimap-e2e-*`). Local tippecanoe 2.49 drops features with their own minzoom: use 2.79 as GitHub does.

### Block B (2026-12-23)
Each with what it costs if wrong.
- No final E0 score yet: no second answers, five days unusable. Cost: E9 stays an experiment.
- The day server says "lift" only for a climb of 12 m or more that is slow for 2 minutes, or 8 m or more that is straight and steady for 40 s; otherwise it keeps the climb. Cost: a short magic carpet may look like skiing uphill.
- A run joined by `day.reclean` is hidden when any of its old parts was hidden. Cost: a visible part may vanish until it is shown again.
- A rise is drawn from 2.5 m and 25 m; a short bump also needs other passes that climb there. Cost: a counter-slope skied once keeps the slope colour.
- Average steepness is height lost along the segment's centre line, like the official figure. It was 1.3 points less steady than the mean over all cells (noise is about 2). Cost: one switch back.
- Greedy cuts stay; best cuts and voting were tried (see the spec) and deleted in Block C. Cost: none.
- Flat hubs show only their average steepness and no direction; links show theirs without a sign. A cell is claimed less the less parallel a pass runs (owner's wish). Cost: thin side arms where a pass wanders off.
- Splitting side-by-side slopes further was tried and left out: it split 0 of 1982, or broke "two lines with crossovers are one slope". Cost: two close lines with a strip under 20 m between them stay one segment.
- A lift splits a slope when both sides are at least 12 m wide on average and skied for 120 m, one pass is enough. Cost: a thin one-track segment beside a lift.
- Bits whose neighbour touches them no more than their own neck stay: moving them only swaps who has the stray bit. Cost: a few remain.
- Decisions keep the overlap rule (0.5 to match, 0.8 to stay accepted). Cost: accepts to redo, see step 1.
- The Direction row also shows on old tiles. Cost: none.

Deferred minors:
- **Day server:** a published part can end just under 30 m after its run-out. Copies of a track are found by exact position only.
- **Segments:** ground skied both ways counts only passes in its own direction unless it is a link. A run's "of n" number includes its hubs. A segment whose counted passes give no steepness can still be flattened over a confirmed climb. A large flat base with a crossing can take in a long flat two-way path beside it. Trunk cells in a junction can read up to 0.06 of sideways tilt too much. A pass that starts where a line ends counts as parallel.
- **Map:** a slope that turns inside a hook of over 30 m can keep its tilt ticks. Small uphill arrows pointing south-west look like an L. An app that has not updated yet shows a rise as an outline without colour.
- **Tests:** the seed of `check.py` has no test of its own. The card's wrap test only checks that "truncate" is gone. `test_fetch_day.py` sometimes fails to collect under xdist. The smoke's `day` part has a race in its dark round when the machine is busy.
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
- Ruling (build speed): the default is 3 surface workers, not 4 (memory, see "Tile build times"). The surface was not cached per area then; since Block C it is.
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
Check first with `ls ~/.claude/skills/` and the session's skill list. 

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
