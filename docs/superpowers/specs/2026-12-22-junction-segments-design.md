# Junction-aware segments, uphill stretches, and partial slopes

Status: decisions noted 2026-12-22 for the next session. The owner asked for a light brainstorm. The owner
then approved the uphill look and the return of the dashed line, and added the travel direction rule.

## What the owner asked
1. A partly tracked slope must not lose the rest of its line on the map.
2. Some slopes have stretches that go uphill. The automatic cleaning removes them.
3. Segments must know about junctions: several roughly parallel ski lines going down, and another line coming in
   from the side at a big angle, mean a junction.
4. Segments must consider the direction of travel, except on flat parts such as the start of a lift, where several
   directions come together.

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
   - Built: the busiest stream claims its ground first; a pass turning over `parallel_deg` (10) off it on a 120 m chord
     must be the closer to it the more it turns, down to touching at `turn_deg`.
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
   - Built: split by lifts only. A split by a 10 m strip nobody skis over 120 m was tried (2026-12-23): it split nothing
     on the 35 areas, as every such strip had a pass changing sides within 120 m of it.
9. **A pass counts for a segment** only if it covers at least 50 % of the segment's length and heads within 45
   degrees of it. Apply the same rule to the count, the ski-day list and the steepness fit, so the card cannot
   contradict itself. If no pass reaches 50 %, count the longest one, so no segment says 0.
10. **Official runs only vote** (decision 3) and name segments. `run_cuts` stays off. `trim_fringe` stays off in the
    first round, then gets measured alone.

## Decisions: travel direction
1. **One segment, one direction of travel.** On sloping ground, passes 35 degrees or more apart never share a segment,
   even where their tracks overlap or lie side by side. This is the bundle rule above, applied everywhere and not only
   at junctions. The 25 to 35 degree band works as in junction decision 3.
2. **Compared across, not along.** Passes are compared at the same place. A run that bends 90 degrees stays one
   segment, because all its skiers bend with it.
3. **Shared sloping ground** goes to the bundle with the most passes. The other bundle's segment stops at its edge and
   carries on beyond it.
4. **Flat hubs are the exception.** A hub is ground under 7 % (averaged over about 30 m) where two or more bundles meet.
   It is one segment, whatever the directions, and it acts as a single junction: every run ends at its edge.
5. **Flat alone is not a hub.** A flat track skied one way stays part of its run. A flat link skied both ways between
   two places is one segment, marked as two-way.
6. **Two-way links:** a pass counts when it heads within 45 degrees of either direction and covers 50 % of the length. The card
   shows no left or right lean, because there is no single direction. Steepness is shown without a sign.
7. **Counting in a hub:** the 45 degree limit and the 50 % rule do not apply. A pass counts when it covers at least 30 m
   of the hub.
8. **The card of a hub** says "Flat area" with no direction and no steepest part.
9. **Steepness** of any other segment is measured along its own direction, using only its own passes.

## Decisions: direction arrow (owner, 2026-12-22)
1. **Every segment shows an arrow in the direction people ski it**, from zoom 15 up; a segment too small on the screen for its
   arrow shows none. The selected segment always shows its arrow, larger and with a white edge.
2. The arrow sits in the middle of the segment and follows its own direction **there**, so it also fits on a bend. Today's
   `heading` in the segment statistics is one value for the whole segment: use the centre line, or the passes near the middle.
3. The direction comes from the phone tracks (the bundle's direction of travel), never from the height.
4. A flat hub has no arrow. A two-way link has an arrow with two heads. On an uphill stretch the chevrons are the arrow:
   they point the way people travel.
5. **It must not be confused with the side-tilt arrow (owner rule).** So an arrow on a segment means one thing only: the way
   people ski.
   - Today's tilt arrow (`tiltArrow` in `frontend/src/map/segments.ts`) goes away. Tilt is drawn without any arrowhead: short
     ticks along the **low side** of the selected segment, like the slope marks on a hiking map, in their own colour.
   - The card says it in words, seen in the direction of travel: "Leans to the left" or "Leans to the right", with the same tick mark as
     its icon. The travel arrow has its own icon and the word "Direction".
   - Tilt shows only on the selected segment, and only when the lean is worth mentioning (`level_tilt`), as now.
   - If the ticks do not read well at 375 px, tilt stays on the card only. Two kinds of arrow are never the fallback.
   - Check: a picture of a segment with both, shown to the owner on the phone before it goes live. A test makes sure that
     no tilt layer draws an arrowhead.
6. Drawn as a map symbol, so it turns with the map when the map is rotated. Dark on light shades, white on dark ones. The
   Hochkar pictures show the arrows too.

Part of task 6, because it needs one direction per segment.

## Decisions: uphill stretches
1. **A rise or flat between two downhill stretches of the same recording belongs to the run** when it is at most
   600 m long, climbs at most 25 m, takes at most 6 minutes, and is not a lift.
   A falling stretch under a lift shorter than 200 m is skiing, not a ride down. A shorter counter-slope is a rise too
   from 2.5 m of climb over 25 m (at most 12 %), when other passes over the same ground climb at least 1.5 m there.
2. **Lift test:** the renderer's `lift_score` stays the judge, because the build has the lift lines and the day server
   has not. The day server keeps the stretch when in doubt; the build throws a lift out. Magic carpets and short drag
   lifts are the risk: each needs a test.
3. **The drop and length limits apply to the joined run**, not to its halves.
4. **Flat run-outs:** a run's end is extended over flat ground (up to +1 %) while the skier keeps moving, up to 600 m or
   until the lift starts climbing. Measured on a real Hochkar day (below): one run-out is 560 m, so 300 m was too short.
   The privacy trim runs before this and is not changed.
5. **Renderer:** a rise inside a descent gets its own mark, not `UP`, and is exported to `points.csv`.
6. **Surface:** `uphill_max` goes from -0.02 to -0.12. Steeper than that is still treated as an error.
7. **Look (owner approved):** a rise is drawn in a neutral grey-blue with small chevrons pointing uphill. The card says
   "Uphill stretch" with its length and climb in place of a steepness. It is never coloured as an easy blue.
8. **Routing** uses the measured climb, so a run with a rise takes longer.
9. **Old uploads come back:** the originals are kept, so one `day.reclean` after the deploy restores them. Archive
   tracks come back with the next tile build.

## Decisions: partial slopes
1. **Clip, don't drop.** Along each official run, keep the untracked stretches as dashed estimate lines and drop only
   the tracked ones. `COVER` goes away.
2. **"Tracked" means a drawn segment is there**, not a raw point. So the `europe` stage must run after `surface` in
   `tools/build_tiles.py`, and test against the segment shapes.
3. **No confetti, and never under a segment.** A gap under 30 m counts as tracked (first 60 m; tuned on the archive: blank official line 72.5 km before clipping, 6.7 km at 60 m, 1.5 km at 30 m; dashes beside segments 71.7 km, 2.1 km, 14.1 km against a target of 10). A drawn segment always wins, however short: the
   dashes stop at its edge on both sides and never run beneath it (this also covers side arms of 60 to 120 m).
4. **No visible break:** a dashed stretch runs about 15 m into the segment it meets.
5. **The card keeps the whole run's** name, difficulty, length and drop.
6. **Hidden segments (owner approved):** when the studio hides or excludes a segment, the dashed official line comes back
   there. A run excluded in the studio stays gone. So the build also ships the clipped-away stretches, marked with the
   id of the segment that covers them and not drawn: then hiding a segment at once (build speed S9) can show the dashes at once.
7. **One contract for `tools/europe.py`.** Three plans touch it: this clipping, the `names` layer, and the offline archive. Design the
   layers and their properties once, in task 1, and build the `names` data there too. Names need the whole runs, not the clipped ones.

## Decisions: ideas from the pasted ML list (owner, 2026-12-22)
| Idea | Decision | Why |
|---|---|---|
| PELT change points for steepness bands | **Use the method** in place of the greedy `_cuts` | `_cuts` walks from the top, so one early bin moves every later cut. The best cuts over the whole profile depend less on that, which may help the 56 % stability. A run has only dozens of 20 m bins, so an exact search in numpy does it; `ruptures` is not needed. Input: the fitted steepness, weighted by passes, constant per piece, `min_segment_m` as the minimum |
| HMM with Viterbi for ski / lift / flat / rise | **Plan B for the uphill task** | It fits flickering labels well. The simple rules come first. Switch if a hand check of about 20 archive days shows more than 1 in 20 stretches wrong |
| HMM map matching to the official runs | No | It is approach C: it trusts the piste map over the tracks |
| LightGBM / XGBoost for direction at junctions | Not now | There are no labels to train on, and the tracks show the direction directly. Studio decisions could become labels later |
| Its `review_flag` | **Use the idea, without a model** | Unclear joins (25 to 35 degrees, or a single pass) are listed for the Studio instead of being guessed silently |
| DBSCAN on stops and slow points | Not for splitting | People stop for views, falls and queues; that is not a junction. Could become a "queues here" feature later |
| Graph neural networks, image models, TabPFN | No | Too heavy, and nothing to train on |

## Decisions: experiments (owner, 2026-12-22: "It is time to experiment")
The rules above are the baseline and what ships if nothing beats them. Methods below were picked from general
knowledge, not a literature search. Experiments run offline in `experiments/segments/`, on the local archive, and
touch neither the build nor its requirements. Tracks are never sent to an outside service.

**E0. The test set comes first.** About 40 junctions in 4 resorts, plus about 30 places that look like one and are not
(bends, wide carving, parallel lines), and 20 archive days with lift / ski / rise marked. The agent drafts it on a map
page; the owner or the Studio editor corrects it. Two
resorts are for tuning, two are kept back for the final score: splitting by place would let neighbours leak the answer.

| # | Experiment | Question | How it could help |
|---|---|---|---|
| E1 | **Change of pass set.** Along a slope, compare which passes run through each 20 m slice (Jaccard overlap) | Junctions | Where a line joins or leaves, the set of passes changes. No angles needed, very cheap |
| E2 | **Direction layers.** Lay the passes out in x, y *and* heading (12 layers of 30 degrees, neighbours joined), then find areas per layer | Junctions, direction | Lines that cross on the ground lie apart in the third dimension, so crossings and merges separate by themselves |
| E3 | **HDBSCAN** on x, y and heading of 60 m pieces of each pass | Bundles | Finds how many bundles there are by itself, and marks stray passes as noise |
| E4 | **TRACLUS** (cut each track into straight pieces, then group similar pieces) | Bundles | Made for tracks that share only part of their way |
| E5 | **Kalman smoother** (forward and back) on position and height | GPS noise, uphill | Cleaner heading and gradient before any rule runs; it also finds jumps |
| E6 | **Hierarchical height model**: true slope plus an offset and drift for each phone | Steepness | Gives each segment an honest margin, so the "about" sign is earned. Compare with `correct.py` |
| E7 | **Boosted trees for lift or ski**, with labels taken from the known lift lines | Uphill | The labels are free here, unlike at junctions. Test on resorts left out of training |

Second batch (owner asked for more, same day):

| # | Experiment | Question | How it could help |
|---|---|---|---|
| E8 | **Vote over random halves.** Cut the segments about 30 times, each time from a random part of the passes, and keep the cuts that most rounds agree on | Stability | Goes straight at the 56 % figure and works on top of any other method. Gives every cut a confidence |
| E9 | **Where do skiers go next.** Count, for each 20 m cell, which cell the passes come from and go to; a junction is where the next or previous step is uncertain (entropy) | Junctions | Uses choices, not angles, so it also finds gentle forks under 25 degrees |
| E10 | **Centre lines** (principal curve per bundle) in place of the skeleton of the area | Segment shape | Length and "along" no longer depend on how wide or ragged the skied area is |
| E11 | **Height quality per recording.** Tell barometer heights from GPS-only heights by how the noise looks, and weigh them | Steepness | Good recordings count more. Phone data only |
| E12 | **Ask where methods disagree.** Send the Studio editor only the places where two methods give different answers | Labels | A few minutes of his time teach the most. Also grows the E0 set |
| E13 | **Season against season.** Compare the bundles per winter | Old data | Finds slopes that moved or closed, so old tracks stop bending today's segments |

**Phone data is never replaced (owner rule, applies to every experiment, E6 above all).** The phone tracks are the soul
of the project.
- E6 learns only from the phones: their recordings of the same slope are compared with each other. No terrain model
  goes in, not even as a starting guess.
- It may weigh recordings and line up their heights. It may not invent a steepness where no phone recorded one, and a
  segment with one recording keeps that recording's own value, with a wide margin.
- The segment's value must stay inside the range its phones measured. A test checks this.
- E5 smooths a recording using that recording only. The original files are never changed.
- If E6 cannot win within these limits, it is dropped.

**Weak spots and what each experiment does about them.** These are part of the experiment, not extras. Numbers are
starting values.

| # | Weak spot | Solution |
|---|---|---|
| E0 | One person's opinion; few places | "Not sure" is a valid answer and is not scored. 15 places are marked by two people; where they differ, the place is dropped |
| E1 | A recording that starts or stops mid-slope looks like a join | Only a pass with 60 m of its own track outside the slope, just before or after, counts as joining or leaving. Recording ends and gaps are ignored |
| E2 | Wide turns spread one skier over several layers | Heading from the 60 m chord; layers overlap by half; an area counts as separate only with 60 m of ground of its own |
| E3 | Thinly skied lines are called noise | A noise piece at least 60 m long and clear of every bundle becomes its own bundle, drawn as "few recorded runs" |
| E4 | Sensitive to its settings | Distances are set in units of the measured GPS noise. Run three settings and keep what two agree on |
| E5 | Flattens short steep parts | Noise level estimated per recording; position and height smoothed apart; never across a stop or gap. Test: the steepest 40 m keeps at least 95 % of its value on synthetic runs with known steepness |
| E6 | Needs overlapping recordings | Without a second recording on the slope, the pass keeps its own value. Any bias all phones share cancels out, since steepness is a difference in height |
| E7 | Lifts missing from the map teach wrong answers | Train only in resorts with well mapped lifts. Lift-like stretches with no lift nearby are left out of training. An unsure answer keeps the stretch and lists it for the Studio |
| E8 | Slow; halves of 2 or 3 passes say nothing; nightly builds could flip | Fit the surface once and repeat only the cutting; three workers. Under 6 passes use the plain cuts, marked unsure. A fixed random seed per area. A new cut needs 70 % of the votes, an existing one stays down to 50 % |
| E9 | Needs many passes | 40 m cells below 6 passes. A fork needs two passes each way, or E1's answer is used |
| E10 | The line can cut a corner or stop short | Where it leaves its bundle or strays over 10 m from the densest track, the skeleton is used. Ends are extended to the edge of the segment |
| E11 | Wrong guess about the phone; air pressure drifts | It only weighs, never excludes, by a factor of 3 at most. Unclear means equal weight. Drift over one run of a few minutes is small, and the existing correction handles it |
| E12 | Two methods can agree and both be wrong; disputed places are not typical | One in five questions is a random place. Answers go to tuning, never to the final score |
| E13 | Too few tracks in one winter | Compare blocks of winters with at least 6 passes each. It only flags a slope for the Studio; no track is dropped by itself |
| Best cuts | Too many or too few, depending on the penalty | One penalty for the whole archive, chosen by stability on the tuning half. Pieces must still differ by `cut_delta` (6 points) |
| HMM | Swallows short real changes | Switching costs less near a known lift station. A minimum length per state, shorter for magic carpets |

**Order:** E0, then E1, E2 and E9 (most promising for junctions), E8 on top of the best of them, then E5 (it feeds everything), then E7. Run E3 and E4 only if
E1, E2 and E9 all miss the target. E6 and E11 come after that, E10, E12 and E13
last.

**Scoring:** junctions found within 40 m (precision and recall), the stability figure from `check.py`, share of
passes on the wrong segment, and run time over the archive.

**A method is adopted only if**, on the kept-back half, it beats the baseline by 5 points or more on its own question,
costs no more than 1 point of stability, adds under 2 minutes to the build, and its errors can be explained on a picture. A
trained model must also ship as a small file with its training script. On a tie the simpler one wins.

**Guard against a lucky winner.** With this many methods and about 70 places, one will look good by chance. So tuning
uses only the first half, at most 3 methods per question reach the kept-back half, and each is scored there once.

**Limits:** half a session per experiment. Write the figures down here either way, failures too. Partial slopes, the
day-server uphill rules, rotation and names do not wait for any of this. Task 3 waits for E5 and E7, task 6 for E1, E2, E9 and E8.

**Still not worth trying:** trajectory foundation models, graph networks, and image models on a picture of the tracks. They
need far more data or a GPU, and the tracks already say more than their picture does.

## Results: experiments
Tuning days with a usable answer only (8 days). Km kept as ski, out of the km marked so: more is better for ski and rise,
less for lift. Distances are those of the raw recording. "Baseline" is jump removal, gap split and `_piece_parts`
(no privacy trim). The final half was not scored.

| Experiment | Ski kept (of 378.75) | Rise kept (of 3.28) | Lift kept (of 256.18) | Parts | Run time, 8 days |
|---|---|---|---|---|---|
| Baseline | 358.47 | 0.91 | 4.70 | 209 | under 1 s |
| E5 Kalman smoother, then baseline | 358.32 | 0.80 | 4.77 | 210 | about 1 s |
| E7 trees as the lift test | 347.73 | 0.52 | 3.77 | 263 | about 20 s with training |
| E7, and model-lift points cut out | 339.25 | 0.24 | 2.54 | - | same |
| E7 without the gradient feature, as the lift test | 355.26 | 0.89 | 4.25 | 222 | about 17 s |
| The same, and cut out | 339.71 | 0.85 | 3.42 | - | same |

- **E5 does not help.** Every figure is the same or slightly worse. It smooths each recording before jump removal, so
  a GPS jump is smeared into its neighbours before the rules can drop it. On synthetic runs (100 seeds, 1.5 m height
  noise; the steepest 40 m is scored at its true place) the noise and freedom fitted per recording keep 89 % of it
  (1 s points at 8 m/s), 94 % (1 s, 4 m/s) and 78 % (4 s, 8 m/s). With a floor on the height's freedom to change
  (3 m2/s3, the smallest tried that keeps 95 % in all three) they keep 100, 100 and 97 %, leaving 53, 53 and 84 % of
  the height error. Single runs still lose up to 16 % (5th percentile). Real days without the floor (`--no-floor`):
  358.06 / 0.86 / 4.83 (`e5_kalman.py --synthetic` prints the synthetic figures).
- **E7 does not help.** The pool is 91 archive recordings, without every final day and its surroundings; each day's model
  used the 65 to 90 of them away from the scored resort. It calls 249 of 256 lift km "lift", but also 22 of 379 ski km and 2.9 of 3.3 rise km: the labels only
  show climbing as lift and descending as ski, so the trees learn that a climb is a lift. As the lift test it then
  refuses to join real rises and loses 10.7 km of skiing. Without the gradient it loses less (3.2 km) for 0.45 km less
  lift, but calls only 206 of 256 lift km "lift". The label rule would need lifts and rises told apart by hand.
- **Ruling:** the baseline rules ship. Neither E5 nor E7 goes to the final score.

### Junctions: E1, E2 and E9 (2026-12-23)
Tuning resorts only (Hochkar, Kreischberg): 17 places answered "yes", so **one place is 6 points**. Kaprun and Nassfeld
were not scored. **The E0 drafts were made from pairs of passes, so methods that work from pairs or sets of passes are
favoured.** A point counts for the nearest scored place within 40 m. Precision looks only at answered places: a point
away from all of them counts for nothing, so the number of points is given too.

| Method | Hochkar recall, precision | Kreischberg recall, precision | Both: found, precision | Points | Time per resort |
|---|---|---|---|---|---|
| Today's skeleton forks | 4/5, 4/5 | 10/12, 10/11 | 14/17, 14/16 | 45 + 159 | under 1 s |
| Streams (the baseline rules) | 3/5, 3/4 | 10/12, 10/10 | 13/17, 13/14 | 12 + 47 | 0.4 and 1.9 s |
| E1 change of pass set | 3/5, 3/3 | 5/12, 5/5 | 8/17, 8/8 | 7 + 37 | 0.5 and 2.0 s |
| E2 direction layers | 1/5, 1/1 | 6/12, 6/6 | 7/17, 7/7 | 8 + 33 | 0.1 and 2.3 s |
| E9 where skiers go next, with E1 for one-pass side lines | 5/5, 5/7 | 10/12, 10/10 | 15/17, 15/17 | 17 + 57 | 0.7 and 2.7 s |

Each method got five settings; the one with the most places found, less wrong ones, is in the table. That choice is made
on the places it is scored on, so the figures flatter E1, E2 and E9. One re-run also printed mixed settings outside the
five (E9's reach 40 m, reach 100 m and link 35 m with entropy 0.8; E2's one and three layer passes with same share
0.8); none would have changed a choice.

Chosen values:
- **E1:** 1 - Jaccard at least 0.2, at least 2 passes changing (20 m slices, 60 m of own track, 45 degrees).
- **E2:** same pass-set share 0.8, 2 passes make ground in a layer.
- **E9:** entropy at least 0.8 bits, 60 m on and back, spots within 25 m are one choice (20 m cells, two passes each
  way). Its fallback, the weak-spot rule for a fork without two each way, is E1 with 0.2 and 1 pass, kept only where
  a single side pass lies on an official run (junction decision 4).

The fallback was added, and E1 corrected (skiing across on the slope no longer counts as time outside it), after the
review. Only the chosen settings were run again, so the other figures below are from before; E1's row did not change.

| Method | Found by it and not by streams | Found by streams and not by it | Both sets of points together |
|---|---|---|---|
| E1 | 1 (Kreischberg 13) | 6 | 14/17, 14/15 |
| E2 | 0 | 6 | 13/17, 13/14 |
| E9 | 3 (Hochkar 10, 14; Kreischberg 13) | 1 (Kreischberg 11) | 16/17, 16/19 |

- **E1 does not help.** It is never wrong on a look-alike but misses half. It places the junction where a pass leaves the
  stream's strip, which at a narrow angle is past the parting: five of its nine misses have a point 40 to 90 m away. The
  threshold on the overlap hardly matters (0.1 to 0.35 give the same places); letting one pass count finds one more
  place and two wrong ones.
- **E2 does not help.** Lines up to about 60 degrees apart fall into the same or touching layers, so it rests on how much
  the pass sets differ (0.4, 0.6 and 0.8 find 4, 5 and 7 places).
- **E9 finds the most**, one more than today's forks with about a third of the points. Against streams it is two places
  better in recall (+12 points) and one wrong place worse in precision (-5 points). Its two wrong places are Hochkar 07
  (a bend) and 11 (parallel lines). The one-pass fallback adds one found place (Kreischberg 06) and no wrong one, but
  also 19 points away from any answered place, which nothing here scores. It still misses Kreischberg 11, a side line
  of one recording.
- **Combining:** E9 takes under 3 s per tuning resort, the streams it needs for the fallback included. It gives points,
  not arms: to cut a segment there, each point would have to be put on the nearest stream and given a distance along
  it. That is not built or measured, and the union above counts points only.
- **Run again:** `python experiments/segments/<file>.py WORK RUNS_GEOJSON OUT_DIR` (`score.py` for the two baseline
  rows). `final.py` scores streams, E1, E2 and E9 on the kept-back resorts in one go. It was not run: the second person has
  not answered.

### Voting over random halves: E8 (2026-12-23)
Each of 30 rounds takes a
random half of the passes on a stretch between two climbs and runs best cuts on their mean profile; a cut that 70 % of
the rounds place within one bin stays. A pass measures its own steepness in each 20 m bin and takes the tilt of the
cells under its track. Under 6 passes the plain cuts stand. Stability is the share of segment cases whose steepness
moves under 2 points when one pass is left out (`check.py`, 10 largest areas, seeds 0 and 1, rescue off).

Measured on the new junctions (9a9a627), all rows on the same frozen code. Two runs of the same cutter differ by about
2 points, so no row beats another:

| Cuts | Stability, seed 0 / 1 | Both |
|---|---|---|
| Greedy rule (what ships) | 71.3 / 68.1 % | 69.7 % |
| Best cuts, penalty 0.01 | 75.4 / 64.5 % | 70.0 % |
| Best cuts, penalty 0.02 | 75.8 / 62.6 % | 69.2 % |
| Best cuts, penalty 0.04 | 68.6 / 64.0 % | 66.3 % |
| Best cuts, penalty 0.08 | not finished / 65.8 % | |
| Best cuts 0.01, voted | 72.1 / 69.1 % | 70.6 % |

The first run, while the junctions were still being written, is kept for the tuning resorts only. Its stability figures
came from code that changed during the run and are withdrawn:

| Cuts | Tuning resorts (`stability.py`): Hochkar, Kreischberg | Segments there, median |
|---|---|---|
| Greedy rule | 92.3 (of 13), 90.0 (of 50) % | 59 and 130, 152 and 160 m |
| Best cuts, no vote | 100 (of 14), 85.7 (of 49) % | 52 and 127, 148 and 148 m |
| Best cuts, voted | 100 (of 14), 82.0 (of 50) % | 60 and 129, 150 and 160 m |

- **E8 does not help enough.** The voted cuts are 0.6 to 0.9 points better, inside the noise, and cost time. The
  comparison does not isolate the vote: the voted cuts read per-pass grades, the others the surface profile.
- **Best cuts are level with the greedy rule**, and longer pieces (a higher penalty) are not steadier.
- **Few stretches reach 6 passes:** 129 of 295 on the four E0 resorts, 60 of 347 on the 3 largest areas (several small
  areas each). The rest keep today's cuts.
- **Time:** cutting takes about 3 s longer over the archive (35 areas), scaled by points from the 3 largest areas
  (7.8 to 8.5 s).
- **Not built:** "an existing cut stays down to 50 %" (`vote_keep`) needs the last build's cuts, which the build does
  not read. Open for Block C, with build speed S5. Nothing shows the plain cuts as unsure yet, and the share of rounds
  is not stored.
- **First ruling:** the greedy rule ships; `best_cuts` and `vote` stay off until `vote_keep` has been tried.

**`vote_keep` (Block C).** A cut within one bin of a kept one needed 50 % of the rounds, not 70 %, and went before a new
one. Each crop was cut with all its passes, then without one pass with those cuts as the kept ones, matched by where
they fall along the line (`stability.py --keep`). Share of segment cases moved under 2 points, one seed, rescue off;
in brackets the number of cases; then segments and median length of the cut with all passes:

| Resort | Greedy rule | Voted | Voted, cuts kept |
|---|---|---|---|
| Hochkar | 93.8 % (16); 56, 140 m | 93.3 % (15); 54, 140 m | 93.3 % (15); 54, 140 m |
| Kreischberg | 63.5 % (52); 128, 148 m | 67.4 % (46); 120, 160 m | 73.9 % (46); 120, 160 m |
| Kaprun (kept back) | 57.6 % (33); 94, 158 m | 63.6 % (33); 93, 175 m | 63.6 % (33); 93, 175 m |
| Nassfeld (kept back) | 83.1 % (59); 262, 140 m | not run | 79.3 % (58); 255, 140 m |

- **Settings** were chosen on Hochkar and Kreischberg: `vote_keep` 0.3 gave the same figures as 0.5, `cut_penalty` 0.02
  lower ones (92.9, 71.7 %) than 0.01. The kept-back half was looked at once.
- **It does not hold up.** Against the greedy rule: 8.1 points better on the tuning half (70.6 to 78.7 %), 0.3 worse on
  the kept-back half (73.9 to 73.6 %), 3.2 better over all four (72.5 to 75.7 %). The rule asks for 5. Over Hochkar,
  Kreischberg and Kaprun alone it is 7.1 better; Nassfeld, the largest kept-back resort, turns it. The kept cuts
  themselves changed the figure in Kreischberg only, of the three resorts run both ways; in Kaprun the whole difference is the vote's.
- **Time** was no obstacle: keeping adds nothing to the vote, which costs about 3 s over the archive (above).
- **Ruling:** the greedy rule stays. `best_cuts`, the vote, the per-pass profiles, their settings and tests are deleted;
  the greedy rule's segments are byte-identical before and after (Hochkar and Kreischberg, junctions on and off).
- **Run again:** check out the commit "Surface: trial of vote_keep" (f1d5fbd), then
  `python experiments/segments/stability.py WORK KEY` with `--keep`, `--set vote=true` or neither.

### Clip limits on the new segments (2026-12-23)
`GAP_MIN_M` / `BETWEEN_MIN_M` of `tools/clip_runs.py`, on the 4336 segments of the local archive (junctions on, rescue
off) and the 7311 official runs (4124 km) of the tracked areas, sampled every 2 m, the 15 m overlap left out. **Blank:**
official line that is clipped away, outside every segment, with no track within 25 m. **Beside:** dashes within 25 m of
a segment. The last two columns are a narrower count: blank only farther than 25 m from every segment (at 30 / 60 it gives
1.6 km; Block A measured 1.5), dashes only where they stay beside for 40 m or more.

| Gap / between, m | Blank, km | Beside, km | Blank, narrow | Beside, narrow |
|---|---|---|---|---|
| 20 / 45 | 65.8 | 124.7 | 1.0 | 11.1 |
| 20 / 60 | 64.8 | 138.1 | 1.0 | 24.5 |
| 20 / 80 | 63.4 | 150.8 | 1.0 | 37.0 |
| 30 / 45 | 67.3 | 108.7 | 1.6 | 11.1 |
| 30 / 60 (now) | 66.4 | 122.1 | 1.6 | 24.5 |
| 30 / 80 | 64.9 | 134.7 | 1.6 | 37.0 |
| 40 / 45 | 70.0 | 96.2 | 2.6 | 11.1 |
| 40 / 60 | 69.1 | 109.6 | 2.6 | 24.5 |
| 40 / 80 | 67.6 | 122.2 | 2.6 | 37.0 |

- **Both limits stay (30 / 60).** To change one, the sum had to fall by over 10 % with neither figure worse. No pair does
  that: whatever lowers one raises the other.
- The narrow count would pass 30 / 45 and 20 / 45 (sum 12.7 and 12.1 km against 26.1). It was not used: it cannot see
  what 45 m costs. A hole of 45 to 60 m between two segments would no longer be dashed, and 0.9 km more official line
  that nobody skied would show nothing.

### What shipped, in figures (2026-12-23)
Local archive (35 areas, rescue off), final code 137b22a, greedy cuts, junctions on.

| Question | Before Block B | Now |
|---|---|---|
| Stability, `check.py`, 10 largest areas, seeds 0 / 1 | 67.3 % (one seed) | 73.1 / 69.1 % |
| Stability on the tuning resorts, Hochkar / Kreischberg | 92.3 / 90.0 % (cut in fewer cases) | 93.8 / 82.6 % |
| E0 junctions found, Hochkar / Kreischberg | not cut at junctions | 3 of 5 / 10 of 12 |
| Cuts at junctions that are right | | 3 of 4 / 10 of 10 |
| Parts cut off from their segment | 18 | 0 |
| Parts hanging on by a neck of 6 m or less | 380 | 90 |
| Largest area: segment stage | | 10 s, adds 2.1 GB (the process peaks at 5.3 GB) |

"Before" for the parts is the first version of the junctions (9a9a627). These E0 figures are from tuning, not the final score.

### Heights: E6 with E11 (2026-12-23)
E6 fits a height per 15 m node (bilinear, lightly smoothed) plus an offset and a drift per pass, from phone heights only.
Stability as `check.py` (up to 15 passes left out, one seed, rescue off), the segments cut again with each row's
heights, so the rows do not have quite the same segments. "Outside" is a segment whose steepness lies outside what its
passes measured on their own, uncorrected heights (two passes or more).

| Heights | Stability: Hochkar, Kreischberg, Kaprun, Nassfeld | Outside range |
|---|---|---|
| `correct.py` (what ships) | 93.8, 63.5, 57.6, 83.1 % of 16, 52, 33, 59 cases | 3/47, 8/93, 7/52, 24/228 |
| E6, equal weights | 93.8, 73.1, 56.5, 73.0 % of 16, 52, 46, 63 | 1/47, 2/93, 19/77, 20/227 |
| E6, E11 weights | no times, 69.2, 51.3, 72.6 % of -, 52, 39, 62 | -, 0/93, 15/81, 15/226 |

- **The drift pull was chosen on the tuning half** (Hochkar, Kreischberg) from drift spreads of 0.001, 0.003, 0.01 and
  0.03 m per m; 0.003 is in the table. The kept-back half was looked at three times (0.01 first, then 0.001 and 0.003),
  not once as the rule says. At every one of the three E6 loses there.
- **E11** splits the 140 recordings it can judge (archive) into 36 barometer, 35 GPS only and 69 unclear (spread of
  second differences over 5, 10, 15 and 20 s against the archive's median spread: under 0.8, over 1.2, between). After
  today's correction a pass lies this far from the others, median, barometer / unclear / GPS only: Kreischberg 0.4 / 1.0
  / 6.3 m (18, 35, 34 passes), Kaprun 3.5 / 2.9 / 5.0 m (46, 87, 31), Nassfeld - / 1.6 / 1.4 m (48, 76). The classes
  say something in one resort of three; the test resorts have only 4 to 11 recordings each. Hochkar's rows have no
  times, so E11 cannot judge them.
- **Ruling:** `correct.py` stays; E6 is dropped. On the kept-back half it is stable in 66 % of 109 cases against 74 %
  of 92 (with E11: 64 % of 101). The gain on the tuning half (78 against 71 % of 68) does not carry over. E11 weights
  do not help stability, but they lower the range faults: 30 of 400 against 39 of 373 with what ships, in the three
  resorts they judge (still worse on Kaprun, 15 of 81 against 7 of 52). E6 is dropped on stability despite that, and
  E11 with it. Today's heights also leave 42 of 420 segments outside their passes' range, so that rule is not met now
  either.
- **Kreischberg's 63.5 %** is not the 82.6 % under "What shipped, in figures". The cause was not found: the code in
  `tools/surface` and the config have not changed since 137b22a. 63.5 % of 52 came out of both `stability.py` and this
  script on today's pickles. Compare only numbers of one table.
- **Run again:** `python experiments/segments/e6_heights.py WORK POINTS_CSV DESCENTS_JSON KEY` (`--drift-sd`,
  `--synthetic`; 0.5 to 3 minutes a resort, Kaprun is over 2).

### Centre lines: E10 (2026-12-23)
A principal curve from each segment's line through its counted passes (20 m kernel, 3 rounds), for segments with 3
passes or more. For "one pass out" the crop is cut again, so cuts move both lines alike.

| Line | Over 10 m from the densest track: Hochkar, Kreischberg, Kaprun, Nassfeld | Length moves under 10 m with one pass out |
|---|---|---|
| Skeleton (what ships) | 8.0, 18.6, 19.7, 11.2 % of points | 70, 45, 50, 61 % of 87, 160, 120, 157 cases |
| Principal curve | 4.0, 12.7, 11.9, 4.3 % | 72, 45, 38, 58 % |

- Segments: 37, 65, 38, 169. Lengths differ by 5.5 to 6.7 m (median of the absolute difference); 1, 2, 5 and 8
  segments by over 20 m. The curve strays over 10 m somewhere, where the skeleton would be kept, on 10, 25, 14 and 53.
- 8 rounds were tried first: on wide ground the curve snakes (Kaprun: 7.6 km of curve for 6.3 km of line). 3 rounds
  and the kernel were picked on the tuning half, after that run had shown the fault on Kaprun.
- **Ruling:** not adopted. The point was a length that no longer depends on the skied area, and with a pass left out it
  holds hardly better at best: under 10 m in 72 against 70 % of cases on Hochkar, the same 45 % on Kreischberg, and fewer on Kaprun (38 against 50 %) and Nassfeld (58 against 61 %). The cuts decide the length, not the line. The
  curve does lie closer to the tracks (which it was fitted to, so the figure favours it).
- **Run again:** `python experiments/segments/e10_centre.py WORK KEY` (`--sigma`, `--rounds`; about a minute a resort).

### Where the methods disagree: E12 (2026-12-23)
Points of the shipped junction cuts, E1, E2 and E9 (chosen settings) within 40 m are one place.

| Resort | Places | All four say junction | Disagree | Said by one alone: shipped, E1, E2, E9 | Random added |
|---|---|---|---|---|---|
| Hochkar | 29 | 1 | 28 | 3, 2, 6, 7 | 7 |
| Kreischberg | 103 | 8 | 95 | 15, 13, 10, 16 | 24 |
| Kaprun (kept back) | 98 | 7 | 91 | 10, 8, 10, 21 | 23 |
| Nassfeld (kept back) | 220 | 10 | 210 | 19, 26, 25, 44 | 52 |

- **Ruling:** the list holds only the tuning resorts: 154 questions, one in five at random. Asking about the kept-back
  ones would spend them. 154 is more than a few minutes of the editor's time; ask a mixed sample first. Nothing was
  sent, and the Studio has no page for such a list yet.
- **Run again:** `python experiments/segments/e12_disagree.py WORK RUNS_GEOJSON OUT_JSON` (under a minute; keep the
  output outside the repository).

### Winter against winter: E13 (2026-12-23)
Whole local archive (winters 2019 to 2024), 14 of 35 areas with enough passes, 1816 segments. A block is one or more
winters, newest first, with 6 passes or more; each block gets its own curve (E10's) from the passes within 40 m of the
segment's line.

| Segments with two blocks | Distance of the newest and oldest curve: median, 90th | Over 15 m apart (median) | A tenth of the line or more over 15 m |
|---|---|---|---|
| 55 | 5.8, 10.3 m | 1 | 9 |

- The one: 18 m at Eplény, winter 2020 against 2024 (37 and 8 passes).
- **Ruling:** nothing to build. Too few segments have two blocks, and old tracks bend one of them by little. A line
  moved by more than 40 m is not seen this way.
- **Run again:** `python experiments/segments/e13_seasons.py POINTS_CSV DESCENTS_JSON` (2 minutes).

E3 and E4 were not run: they were for the case that E1, E2 and E9 all miss, and E9 did not. The final score was not run:
there are no second person's answers.

## How we will know it works
- **Fixtures first** (synthetic passes, as in `tests/test_surface_segments.py`): T-merge, split, crossing, two parallel
  lines with and without crossovers, wide carving on one slope, one GPS jump, a bend of 90
  degrees, two directions crossing on a slope, a flat lift base with four arrivals, a two-way flat link, two junctions close together, a rise
  between two descents, a magic carpet, a half-tracked run.
- **The screenshot place** (near Latsch'n Alm): find its segment in the build. The side run must stop at the main
  slope's edge, and the visitor day that only passes the mouth must leave its list.
- **Figures before and after**, from the local archive: missing km (target under 5, from 106), estimate drawn over
  tracks (target under 10, from 247), segments with a second bundle inside, descents regained and lifts wrongly kept.
- **Stability gate:** `tools/surface/check.py` may fall by 3 points at most. `divide` failed here, so run it after the
  junction task, before building anything on top.
- Before the live build: before/after pictures of 3 resorts for the owner.

## Hochkar: the owner's showcase (owner, 2026-12-22)
The owner wants to **see** the difference in segmenting at Hochkar (47.717 N, 14.918 E).
- **Before** is saved: `experiments/segments/hochkar/before.geojson`, from the live build 20261222-1524-d154b0c. 69 segments
  from 76 recorded descents, median length 120 m, 51 of them under 150 m, 19 with one or two passes.
- **The picture:** one colour per segment, dark outline, thin lines for the recorded tracks, a 500 m bar, the same
  frame and size every time. Send a before/after pair after task 5 (pass counting), task 6 (junctions) and task 7 (lift
  splits), and one for every experiment that reaches the final score. Put the counts above in the title. Send the images in
  the session (PNGs cannot be pushed from there, Git LFS is blocked) and mark on them what changed.
- **What to look for:** the side run from the right bites into the wide main slope; the yellow hook at the top joins two
  directions in one segment; a stray dot belongs to a segment it does not touch; long single runs are cut into many
  120 m pieces.
- **The input:** Hochkar is not in the archive copy; its days are uploads on the server. Rebuild the passes from the public
  map files (`tracks.pmtiles` for the lines, `descents.json` for the heights), and cut before **and** after from that same
  input, so the difference is the method alone. Uphill stretches cannot be shown this way, because they are already
  gone from the public files: that needs the reclean and a new build, or the owner's own GPX files in the session.
- **A real day to test with:** the owner attached one Hochkar GPX (phone app, 4658 points, about 4 s apart). It is in the
  upload folder of the 2026-12-22 session, file name ending `Day_1_-_2026-2027.gpx`. **Never commit it**; if the
  container is gone, ask the owner for it again. Today's `clean_day` keeps 27 runs, 17.2 km, and the live map holds exactly
  these. What it still loses, mostly near the lifts: five breaks inside runs (387 m in all, one of 230 m), run-outs of 560, 279, 157 and
  139 m, and a 157 m stretch at the top of a run. No real climb is lost on this day, so uphill still needs another
  day or the synthetic fixture. `clean_day` must be called with `load_resorts()`: without it the privacy trim cuts this day
  to 10.8 km.
- Hochkar is a tuning resort, never one of the two kept back for the final score.

## Found at Hochkar: the resort list is frozen
`tools/fetch_runs.py`, `tools/fetch_lifts.py` and `tools/offline_index.py` use the 35 resorts of `map_data.json`. Anywhere else
with uploaded tracks there are no official runs (at Hochkar 0 of 69 segments know their run, so no names and no
comparison with the official colour), no lift lines for the lift test, and no offline save. **Decision:** the tracked resorts are the 35 plus every
OpenSkiMap area that has at least one recorded descent, worked out in the build. This is **task 0**: official runs vote on
junctions, and the lift test needs the lift lines. A run or lift counts for its
smallest ski area only (the fewest downhill runs in the whole feed, ties by the lower id), so one descent under a
pass such as Dolomiti Superski does not pull in the whole pass (`tools/tracked_areas.py`).

## Tasks, in order (each one reviewed)
0. **Resort list from the tracks** (see above).
1. **Partial slopes.** Small, visible, independent. `tools/europe.py`, stage order in `tools/build_tiles.py`.
2. **Uphill in the day server.** `day/clean.py`. Tests on real days must pass `load_resorts()`; a helper does it, so the privacy trim cannot
   hide a fault. The synthetic uphill day is written first, since no recorded climb is at hand yet.
3. **Uphill in the renderer and the surface.** `ski_renderer/src/main.rs`, `tools/surface/grid.py`, export, card, routing.
4. **Best cuts over the whole profile** instead of the greedy `_cuts`. Run the stability check before and after; keep it
   only if stability does not fall.
   Its penalty is provisional: set it again after task 6, when side passes no longer bend the steepness.
5. **Pass counting** (junction decision 9). `_pass_stats` in `tools/surface/segments.py`.
6. **Junctions, travel direction and flat hubs** behind a switch (`"junctions"` in the `surface` config): new `tools/surface/junctions.py`, used by
   `cut_segments`. Then the stability gate and the pictures.
7. **Lift splits** on their own switch, measured alone.

## Risks
- Segment shapes change, so studio decisions matched by overlap (`decision_match_iou` 0.5) can come loose. Count the
  loose ones on a dry run before going live, list them for the Studio, and ask the owner before losing any.
- The limits (35 degrees, 60 m, 50 %, 7 %, 600 m, 25 m) are starting values. Tune on the archive and record changes here.
- Segment ids change once. Shared links to a segment may open the nearest one instead.
