# Junction-aware segments, uphill stretches, and partial slopes

Status: decisions noted 2026-12-22 for the next session. The owner asked for a light brainstorm. Lines marked
**(check)** are calls made for the owner; build them as written unless the owner says otherwise.

## What the owner asked
1. A partly tracked slope must not lose the rest of its line on the map.
2. Some slopes have stretches that go uphill. The automatic cleaning removes them.
3. Segments must know about junctions: several roughly parallel ski lines going down, and another line coming in
   from the side at a big angle, mean a junction.

## What is wrong today (read from the code, main d154b0c)
**Partial slopes.** `tools/europe.py` `uncovered_runs` decides per whole run: from 60 % covered (`COVER`) the run is
dropped, its untracked part included. Below 60 % it is drawn whole, also on top of the tracks. Measured with a local
`points.csv` and `runs.geojson` (both from early December, so the figures are approximate): of 6811 run lines, 2587
are dropped, 460 of them with an untracked gap of 60 m or more. About 106 km of slope goes missing and about 247 km
of estimate is drawn over tracks. It also tests raw points, so a stretch whose points never became a segment (too
thin, uphill, hidden) counts as covered and shows nothing at all.

**Uphill.** It is lost in three places:
| Where | Rule | Effect |
|---|---|---|
| `day/clean.py` `_piece_parts` | "down" needs -3 % or steeper; a break over 40 m (`MERGE_GAP_M`) ends the part; parts under 30 m drop or 150 m length are dropped | flats and rises cut a run in two, and the short half can vanish |
| `ski_renderer/src/main.rs` `classify` + `run_ranges` | over +3 % (`UPHILL_GRADIENT`) for 40 m or more is `UP`, the same class as a lift | the rise never reaches `points.csv` |
| `tools/surface/grid.py` | cells below -2 % along the heading (`uphill_max`) are removed | a hole in the segment even when the points are there |

**Junctions.**
- `tools/surface/segments.py` finds forks from the *shape* of the skied area (its skeleton). Nothing looks at which
  way people ski.
- Each cell goes to the nearest skeleton branch, so where a side run joins, the side segment takes a bite out of
  the main slope.
- `_pass_stats` counts every pass within 6 m of any cell of a segment. In the owner's screenshots the side run says
  "Few recorded runs (1-2)" and "Based on 10 recorded runs", and lists a day whose drawn track only passes the mouth
  on the main slope. One wrong bite explains both, and those passes also bend its steepness.
- The run-aware cuts from 2026-12-11 (`tools/surface/divide.py`) are **switched off** (`"divide": false`): stability
  fell from 56 % to 38 %. So no official-run knowledge shapes the segments today.

## Approaches for junctions
- **A. Turn `divide` on and tune it.** Cheap, but it cuts where the piste map says, not where people merge. It
  already failed the stability check, and unmapped joins stay wrong.
- **B. Find junctions from the direction of the passes (chosen).** It is what the owner described and keeps phone
  tracks as the source. Official runs only back it up. More work than A.
- **C. Snap every pass to the official run network.** Clean graph, but trusts the piste map over the tracks.
  Rejected on 2026-12-11 for the same reason.

## Decisions: junctions
```
   | | |          trunk: near-parallel passes, one bundle
   | | |    ___/  side arm: turns more than 35 degrees off the trunk
   | | |___/
 --+-+-+--        trunk cut across, at the junction
   | | |<- the side arm ends at the trunk's EDGE, never inside it
```
1. **Heading over distance, not per point.** Use the chord over about 60 m of each pass. Turns and GPS wobble must
   not look like a side line.
2. **Bundles.** At each place, passes within 25 degrees of each other are one bundle. The trunk is the bundle with
   the most passes; on a tie, the one that carries on straighter through the junction.
3. **A junction** is where a second bundle, 35 degrees or more off the trunk, meets or leaves it **and** has at
   least 60 m of its own outside the trunk's band. Between 25 and 35 degrees it needs an official run change to
   count. The 60 m rule keeps carving and wide turns out.
4. **How many passes.** Two side passes are enough. One is enough only on an official run, so one GPS jump cannot
   make a junction.
5. **Merge, split and crossing are one rule.** A line crossing the trunk gives two side arms and leaves the trunk whole
   in width.
6. **The trunk owns the shared ground.** Side arms are cut at the trunk's edge.
7. **The trunk is cut across at a junction** when both halves keep `min_segment_m` (120 m). Otherwise record the
   junction and leave the trunk in one piece: no crumbs. Junctions within 40 m of each other become one.
8. **Parallel lines are not a junction.** The owner's earlier rule stands: they stay one segment while skiers cross
   between them, and split along an uncrossed surface lift. Reuse `lift_strips` from `divide.py`, on its own switch.
9. **A pass counts for a segment** only if it covers at least 50 % of the segment's length and heads within 45
   degrees of it. Apply the same rule to the count, the ski-day list and the steepness fit, so the card cannot
   contradict itself. If no pass reaches 50 %, count the longest one, so no segment says 0.
10. **Official runs only vote** (decision 3) and name segments. `run_cuts` stays off. `trim_fringe` stays off in the
    first round, then gets measured alone.

## Decisions: uphill stretches
1. **A rise or flat between two downhill stretches of the same recording belongs to the run** when it is at most
   600 m long, climbs at most 25 m, takes at most 6 minutes, and is not a lift.
2. **Lift test:** the renderer's `lift_score` stays the judge, because the build has the lift lines and the day server
   has not. The day server keeps the stretch when in doubt; the build throws a lift out. Magic carpets and short drag
   lifts are the risk: each needs a test.
3. **The drop and length limits apply to the joined run**, not to its halves.
4. **Flat run-outs:** a run's end is extended over flat ground (up to +1 %) while the skier keeps moving, up to 300 m.
   The privacy trim runs before this and is not changed.
5. **Renderer:** a rise inside a descent gets its own mark, not `UP`, and is exported to `points.csv`.
6. **Surface:** `uphill_max` goes from -0.02 to -0.12. Steeper than that is still treated as an error.
7. **Look (check):** a rise is drawn in a neutral grey-blue with small chevrons pointing uphill. The card says
   "Uphill stretch" with its length and climb in place of a steepness. It is never coloured as an easy blue.
8. **Routing** uses the measured climb, so a run with a rise takes longer.
9. **Old uploads come back:** the originals are kept, so one `day.reclean` after the deploy restores them. Archive
   tracks come back with the next tile build.

## Decisions: partial slopes
1. **Clip, don't drop.** Along each official run, keep the untracked stretches as dashed estimate lines and drop only
   the tracked ones. `COVER` goes away.
2. **"Tracked" means a drawn segment is there**, not a raw point. So the `europe` stage must run after `surface` in
   `tools/build_tiles.py`, and test against the segment shapes.
3. **No confetti:** a gap under 60 m counts as tracked; a tracked bit under 60 m counts as untracked.
4. **No visible break:** a dashed stretch runs about 15 m into the segment it meets.
5. **The card keeps the whole run's** name, difficulty, length and drop.
6. **Hidden segments (check):** when the studio hides or excludes a segment, the dashed official line comes back
   there. A run excluded in the studio stays gone.

## How we will know it works
- **Fixtures first** (synthetic passes, as in `tests/test_surface_segments.py`): T-merge, split, crossing, two parallel
  lines with and without crossovers, wide carving on one slope, one GPS jump, two junctions close together, a rise
  between two descents, a magic carpet, a half-tracked run.
- **The screenshot place** (near Latsch'n Alm): find its segment in the build. The side run must stop at the main
  slope's edge, and the visitor day that only passes the mouth must leave its list.
- **Figures before and after**, from the local archive: missing km (target under 5, from 106), estimate drawn over
  tracks (target under 10, from 247), segments with a second bundle inside, descents regained and lifts wrongly kept.
- **Stability gate:** `tools/surface/check.py` may fall by 3 points at most. `divide` failed here, so run it after the
  junction task, before building anything on top.
- Before the live build: before/after pictures of 3 resorts for the owner.

## Tasks, in order (each one reviewed)
1. **Partial slopes.** Small, visible, independent. `tools/europe.py`, stage order in `tools/build_tiles.py`.
2. **Uphill in the day server.** `day/clean.py`.
3. **Uphill in the renderer and the surface.** `ski_renderer/src/main.rs`, `tools/surface/grid.py`, export, card, routing.
4. **Pass counting** (junction decision 9). `_pass_stats` in `tools/surface/segments.py`.
5. **Junctions** behind a switch (`"junctions"` in the `surface` config): new `tools/surface/junctions.py`, used by
   `cut_segments`. Then the stability gate and the pictures.
6. **Lift splits** on their own switch, measured alone.

## Risks
- Segment shapes change, so studio decisions matched by overlap (`decision_match_iou` 0.5) can come loose. Count the
  loose ones on a dry run before going live.
- The limits (35 degrees, 60 m, 50 %, 600 m, 25 m) are starting values. Tune on the archive and record changes here.
- Segment ids change once. Shared links to a segment may open the nearest one instead.
