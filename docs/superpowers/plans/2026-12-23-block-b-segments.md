# Block B: Uphill Stretches and Junction-Aware Segments Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Runs keep their short uphill and flat stretches, and segments are cut by where people ski and in which direction, not by the shape of the skied area.

**Architecture:** `day/clean.py` (mirrored in `frontend/src/day/clean.ts`) joins downhill stretches over short rises. `ski_renderer` marks a rise inside a descent with its own class, and the surface keeps it as an "uphill" segment. `tools/surface/` gets `cuts.py` (best cuts), `passes.py` (which passes count for a segment), and `junctions.py` (streams, junctions, hubs, behind the switch `"junctions"`). The app draws a travel arrow per segment and a tick mark for tilt.

**Tech Stack:** Python 3 (numpy, scipy, scikit-image, shapely), Rust (`ski_renderer`), React + MapLibre + vitest.

**Spec:** `docs/superpowers/specs/2026-12-22-junction-segments-design.md`

## Global Constraints

- Phones first (375 px); laptop from 640 px.
- Every user-facing string goes in hu **and** en in `frontend/src/i18n.tsx`. Colours come from tokens only (map colours: constants beside the existing ones in `frontend/src/map/` / `legend.ts`). No new dependencies.
- `day/` must not import `tools/`.
- Never commit a GPX file other than the synthetic fixtures in `tests/fixtures/day/`. Never copy anything from `/root/.claude/uploads/` into the repo.
- Stage by explicit path. Never stage `ski_renderer/target`; if a build touched it, `git checkout -- ski_renderer/target`. Build the renderer with `CARGO_TARGET_DIR=/tmp/rtarget cargo build --release` in `ski_renderer/`.
- Never use R2 credentials or upload anything. Never run the smoke test with `--live`; run `rm -rf /tmp/skimap-e2e-*` after every smoke run.
- The phone tracks are the source. No terrain-model height replaces a phone height, and official runs only vote.
- Every new limit lives in `tools/tiles_config.json` (`surface`) or as a named constant with its spec value.
- Comments and copy: plain English, short. No model names in code, comments or commits.
- Commit messages end with exactly:
  `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`
  `Claude-Session: https://claude.ai/code/session_01KeF8sYFdejpErKXMmHKviH`
- Implementers commit, they do not push.
- Tuning looks only at Hochkar, Kreischberg and the 10 "tune" days. Kaprun, Nassfeld and the 10 "final" days are never scored or looked at against the E0 answers. (Stability needs no answers and may use any area.)
- Checks: in `frontend/` `./node_modules/.bin/vitest run` and `./node_modules/.bin/tsc --noEmit -p tsconfig.json`, then `rm -f tsconfig*.tsbuildinfo`; full pytest `python -m pytest -q -n 4 --dist loadfile` (2 known failures: `test_build_surface_on_real_tracks`, `test_build_vectors_smoke`, "Exec format error"). Run focused tests while working, each full suite once before the commit.

## Review Focus

1. A day with no rises gives the same parts as before, apart from run-outs (Task 1: `one_run` and `lift_and_runs` fixtures keep their part counts).
2. A gondola or chair ride with noisy heights must not chain "down" noise and small climbs into one long run (Task 1: `test_noise_on_a_lift_is_not_a_run`).
3. A recording without times (Hochkar's rebuilt points, old archive files): rises, cuts, counts and junctions still work, and no NaN reaches `segments.json` (Tasks 3, 5 and 8 each test `t = NaN`).
4. An area with one pass only: one or more segments, count 1, an arrow, no crash (Task 8).
5. An old build's `segments.json` and tiles without the new fields, or a new build read by an old app: no arrow and the card as today, no crash (Tasks 3 and 8).

---

### Task 1: Uphill and run-outs in the day server

**Files:**
- Modify: `day/clean.py`, `frontend/src/day/clean.ts`, `tests/fixtures/day/make_fixtures.py`
- Test: `tests/test_day_clean.py`, `frontend/src/day/clean.test.ts`; new fixtures `tests/fixtures/day/{rise_in_run,long_climb,magic_carpet,drag_lift,run_out}.{json,gpx}`

**Interfaces:**
- Produces: `clean_day(segments, resorts)` keeps its shape. A part may now hold a rise. `day.clean.lift_like(pts, cum, b, c) -> bool` is the lift test that Task 3 ports to Rust.

The rule, tried on the 8 usable tuning days: skied distance kept went from 45–88 % to 81–98 %, lift distance kept stayed under 3 %.

```python
RISE_MAX_LEN_M, RISE_MAX_CLIMB_M, RISE_MAX_S = 600.0, 25.0, 360
RISE_FREE_CLIMB_M = 5.0        # a higher climb needs as much descent on both sides
RUNOUT_MAX_M, RUNOUT_GRAD = 600.0, 0.01

def lift_like(pts, cum, b, c):  # the stretch between points b and c
    length, secs, net = cum[c]-cum[b], pts[c][3]-pts[b][3], pts[c][2]-pts[b][2]
    if secs <= 0: return False
    v = length / secs
    if net >= 12 and secs >= 120 and v < 2.5: return True              # magic carpet
    if net >= 8 and secs >= 40 and 1.5 <= v <= 6 and length <= 1.05*_dist(pts[b], pts[c]):
        # short drag lift, chair: straight and steady. sd/mean of the step speeds <= 0.35
        ...
    return False
```
Joining two neighbouring downhill stretches (after today's `MERGE_GAP_M` merge) `r` and `n`, with b = end of `r`, c = start of `n`: length ≤ 600, time ≤ 360 s, climb (highest later point over the lowest earlier one between b and c) ≤ 25; if climb > 5 it must not exceed the drop of the joined run so far (`pts[r0].ele - pts[b].ele`) nor the drop of the next stretch; and not `lift_like`. A joined run goes on joining.
Limits on the **joined** run: `MIN_PART_DROP_M`, `MIN_PART_LEN_M`. The road rule: p95 speed over the joined run as today, but drop/length summed over its downhill stretches only.
Run-out, after the limits: from the run's end walk on while the point is before the next joined run (or the piece's end), within 600 m, and `MIN_SPEED <= speed <= MAX_SPEED`; keep the lowest height so far and where it was; `over = ele - low - 0.01*(cum - cum_at_low)`; stop when over > 3; the end is the last point with over ≤ 1.
`drop`, `length`, `points`, `lift_m`/`flat_m` use the final range.

- [ ] **Step 1: fixtures.** In `make_fixtures.py`, with `track(...)` legs (all start and end with the usual flat 300 m walk): `rise_in_run`: 900 m −180, then 200 m +15 at 7 m/s, then 900 m −180 → 1 part. `long_climb`: the same with 300 m +40 at 3 m/s → 2 parts. `magic_carpet`: 900 m −180, 250 m +20 at 1.1 m/s, 900 m −180 → 2 parts. `drag_lift`: the same with 200 m +18 at 2.5 m/s, `wiggle=0` → 2 parts. `run_out`: 1200 m −240 then 400 m of flat (0) at 6 m/s, then 300 m walk → 1 part, 400 m ± 60 longer than the slope. Regenerate; existing fixtures may only change where a run-out now belongs to the run; list each change in the report.
- [ ] **Step 2: failing tests** in both suites: the fixture loop covers the new names; plus `test_rise_goes_with_the_run` (part's lowest-then-higher points present), `test_noise_on_a_lift_is_not_a_run` (a synthetic 1500 m +400 m ride at 4 m/s with 2 m height dips every 100 m gives `no_skiing`), `test_road_rule_uses_the_downhill_only`, `test_break_over_six_minutes_splits`, and a helper `clean_real(segments)` = `clean_day(segments, load_resorts())` in `tests/test_day_clean.py` for real days.
- [ ] **Step 3: implement in Python, then mirror line by line in TypeScript.** Both suites pass on the same fixtures.
- [ ] **Step 4: real days.** With `clean_real`, run the owner's Hochkar day (path given in the dispatch; never copied) and report parts and km (prototype: 22 parts, 19.1 km; before: 27 and 17.2). Then `python -m pytest tests -q -k "day or reclean"`: fix what the longer parts legitimately change; `day/reclean.py` must carry edits of two old parts onto the one joined part (add a test if none covers it: a cut in the second old part lands at the same place of the joined part).
- [ ] **Step 5: full checks, commit** `day: short rises, flats and run-outs stay in the run`.

### Task 2: Experiments E5 and E7 (offline)

**Files:** Create `experiments/segments/e5_kalman.py`, `experiments/segments/e7_trees.py`, `tests/test_experiments_uphill.py`; modify the spec (new section "Results", table row per experiment).

**Interfaces:** Consumes `experiments/segments/e0/{days.json,answers.json}`, `experiments/segments/e0/draft_days.py:read`, `day.clean`. Produces nothing the build imports. scikit-learn may be used by E7 only if it is already importable; otherwise a small numpy boosted-stump/tree trainer. Neither goes into `requirements*.txt`.

- [ ] **Step 1: shared scorer** `score_day(points, labels, kept) -> dict` (km of ski, rise and lift kept) and the baseline = Task 1's `_piece_parts` on the tuning days with a usable answer (`split == "tune"`, answer yes, or no with `fix`).
- [ ] **Step 2: E5** forward/back Kalman smoother (constant velocity) on x, y and on height apart; noise estimated per recording; never across a gap > 60 s or a stop. Test from the spec: on synthetic runs with known steepness and 1.5 m height noise the steepest 40 m keeps ≥ 95 % of its value.
- [ ] **Step 3: E7** boosted trees on 60 m windows (speed, its spread, straightness, gradient, heading change); labels from the lift lines (`json/lifts/lifts.geojson`): lift = within 10 m and parallel to a lift for ≥ 200 m, ski = descending ≥ 3 % and > 30 m from every lift; the rest is left out. Train without the resort being scored (leave one resort out).
- [ ] **Step 4: write the figures** of baseline, E5 → baseline, E7 → baseline into the spec, with run time, failures too, and the ruling: nothing is adopted without the final half, so the baseline rules ship; say which would go to the final score.
- [ ] **Step 5: commit** `experiments: E5 and E7 on the tuning days`.

### Task 3: Uphill in the renderer, the surface, the card and routing

**Files:**
- Modify: `ski_renderer/src/main.rs`, `tools/tiles_config.json`, `tools/surface/{colors,export,profiles,segments}.py`, `tools/edge_grades.py`, `tools/routes.py`, `tools/build_vectors.py` (if it lists classes), `frontend/src/map/{segments,style}.ts`, `frontend/src/legend.ts`, `frontend/src/components/SegmentSheet.tsx`, `frontend/src/i18n.tsx`
- Test: Rust unit tests in `main.rs`, `tests/test_surface_segments.py`, `tests/test_surface_export.py`, `tests/test_edge_grades.py`, `frontend/src/map/segments.test.ts`, `SegmentSheet.test.tsx`

**Interfaces:**
- Produces: Rust `const RISE: u8 = 254`; `points.csv` holds the rise's points under the descent's id; tracks features carry `class: 9` for a rise with its descent's `d` (8 / d −1 stays for lifts); descents.json profile code for a rise is 9. `segments.json` gets `"up": metres climbed` (int) on an uphill segment and nothing on others; the segment feature gets `u: 1`. `colors.RISE_RGB`. `edge_grades.climb_edge(edge, profiles) -> float` metres climbed.

- [ ] **Step 1: Rust tests, then code.** `classify` also returns per point whether `lift_score` said lift. New `mark_rises(p, runs, lift)` after `run_ranges`: an UP range between two downhill ranges becomes RISE when length ≤ 600 m, climb ≤ 25 m, time ≤ 6 min (skipped without times), climb ≤ 5 m or ≤ the drop of the downhill range group on each side, under half its points are lift, and not `lift_like` (port of `day.clean.lift_like`; without times only its straightness-free part is skipped, so it says no). Tests: rise joins (one descent, points exported), a 40 m climb splits, a lift line under the rise splits, a carpet without a lift line splits, no times works. A RISE counts as downhill for the descent ranges and the heat layer.
- [ ] **Step 2: count on the archive** (`python -m tools.build_tiles` is not needed; run the renderer export as the dispatch says): descents before/after, metres of rise kept, and how many rise stretches lie within 15 m of a mapped lift for most of their length (should be 0). Look at 20 random rises by numbers (length, climb, seconds, neighbours) and report how many look like lifts.
- [ ] **Step 3: surface.** `uphill_max` −0.02 → −0.12. In `tools/surface/segments.py` a run of ≥ 3 bins (60 m) whose steepness is under −0.02 becomes a piece of its own, also when shorter than `min_segment_m`; the neighbours keep their own minimum only against other cuts. `Segment.up` = metres climbed (length × −avg) when avg ≤ −0.02, else None. Wash colour for steepness < −0.02 is `RISE_RGB` (neutral grey-blue, distinct from the lightest blue shade; the same hex in `legend.ts`).
- [ ] **Step 4: card and map.** `s.up` set: title and stats show "Emelkedő szakasz" / "Uphill stretch", tiles "Hossz"/"Length" and "Emelkedés"/"Climb" in place of the two steepness tiles, no verdict row. Chevrons: a symbol layer `segment-rise` from the segment point features (Task 8 adds arrows to the same layer): `export.arrow_features(a, segs, labels, sh)` returns Point features in the tile layer `arrows` with `{id, b: bearing 0–359, k: 'u'}` every ~40 m along an uphill segment; icon = one chevron drawn as an SDF/ImageData image at style load, from zoom 15. The tile layer is optional: a style without it draws nothing.
- [ ] **Step 5: routing.** `run_profiles` keeps climbs as negative percents; `grade_edge` counts them as 0 for the typical grade; an edge's time gets `RISE_S_PER_M = 5.0` seconds per metre climbed.
- [ ] **Step 6: full checks, commit** `uphill stretches stay in the run, with their own look`.

### Task 4: Best cuts over the whole profile

**Files:** Create `tools/surface/cuts.py`; modify `tools/surface/segments.py`, `tools/build_surface.py` and `tools/surface/check.py` (keep `s.passes` until after the cuts), `tools/tiles_config.json` (`cut_penalty`); test `tests/test_surface_cuts.py`.

**Interfaces:**
- Produces: `best_cuts(steep, tilt, weight, cfg, length_m) -> list[int]` (bin indices where a new piece starts, like `_cuts`), also for Tasks 7 and 8.

Exact dynamic programme over the bins: cost of a piece = Σ w·(steep − mean)² + Σ w·(tilt − mean)², plus `cut_penalty` per cut; pieces ≥ `min_segment_m` (a last piece uses `length_m`); NaN bins weigh 0; w = min(passes, 10)/10 of the bin (median of its cells). Afterwards, while two neighbours differ by less than `cut_delta` in both steepness and tilt, drop the cut whose removal costs least. The rise rule of Task 3 stays: rises are fixed boundaries, and the programme runs between them.

- [ ] **Step 1: tests**: a clear step at 200 m → cut at bin 10 ± 0; a 4-point step → no cut; no piece under 120 m; one odd bin near the top does not move a later cut (the greedy one moves: assert both); NaN bins; brute force over all cut sets equals the programme on 200 random 14-bin profiles (seeded).
- [ ] **Step 2: implement, replace `_cuts`** (delete it and `cut_persist_bins` if nothing else reads it).
- [ ] **Step 3: pick the penalty on the tuning resorts**: write `experiments/segments/stability.py` (command `python experiments/segments/stability.py WORK KEY… [--set name=value]`): for a lab pickle, drop each of up to 15 passes from the segment stage only (the surface is refitted on the crop as `tools/surface/check.py` does; reuse its functions) and print the share of stable segments; run for `cut_penalty` in 0.01, 0.02, 0.04, 0.08, 0.16 on Hochkar and Kreischberg.
- [ ] **Step 4: gate**: `python -m tools.surface.check <points.csv> --areas 10 --workers 4 --no-rescue`; before: 67.3 % of 450. Report; keep only if it does not fall.
- [ ] **Step 5: full checks, commit** `surface: best cuts over the whole profile`.

### Task 5: Which passes count

**Files:** Create `tools/surface/passes.py`; modify `tools/surface/segments.py`; test `tests/test_surface_passes.py`.

**Interfaces:**
- Produces: `covering_passes(a, c, labels, s, segs, lines, cfg) -> list[SegPasses]`, `SegPasses(ids: list[int], secs: list[float], steep: list[float])`, where `lines[i]` is the segment's centre line (n, 2 metres, in the direction of travel). Config: `pass_share` 0.5, `pass_turn_deg` 45, `hub_pass_m` 30. `Segment` gets `kind: str = 'run'` (`'run' | 'link' | 'hub'`) and `line: np.ndarray`.

A pass counts when, inside the segment's own cells (plus 6 m, `seg_pass_radius_m`), it covers ≥ 50 % of the segment's length measured along the centre line and its chord heading (60 m) is within 45° of the line's direction there; samples off by more do not add to the covered length. `link`: either direction. `hub`: ≥ 30 m walked inside, no angle. If none reaches it, the one with the longest cover counts. Unreliable passes stay out as today, unless there is no other. `passes`, `d`, `time_s` and the steepness come from the same list: `avg` = median over the counted passes of (height at entry − height at exit) / length on corrected heights when ≥ 1 counted pass has finite heights, else the cell mean as today. The segment's value lies inside the range its passes measured (test).

- [ ] **Step 1: tests**: a pass over the mouth only is not counted and not in `descents`; a pass across at 90° is not; a pass over 60 % is; none reaches 50 % → the longest one, count 1; a two-way link counts both ways; a hub counts 30 m; the average stays inside the counted passes' own range; no times → `time_s` None and the counts work.
- [ ] **Step 2: implement**, vectorised (no Python loop over cells); `_pass_stats` goes.
- [ ] **Step 3: compare** old and new on the tuning resorts: segments with count < 3, stability by `experiments/segments/stability.py`, `check.py --areas 10`. If the new `avg` costs stability against the cell mean, keep the cell mean and say so.
- [ ] **Step 4: full checks, commit** `surface: only passes that ski a segment count for it`.

*(Controller: Hochkar picture 1 goes to the owner here.)*

**Run order (ruling 1): 1, 2, 3, 4, 5, 6, 9, 7, 8, 10, 11.** The owner wants E8 before the junctions; Task 9 works on the skeleton branches first and is measured again in Task 11.

### Task 6: Experiments E1, E2, E9 (offline)

**Files:** Create `experiments/segments/{score.py,e1_passset.py,e2_layers.py,e9_next.py,final.py}`; test `tests/test_experiments_junctions.py`; modify the spec's results.

**Interfaces:** Consumes `lab.load(work, key)`, `experiments/segments/streams.py` (the controller's prototype: junctions from streams). Produces `score.places(key)`, `score.score(points, key) -> dict(recall, precision, n)` with the 40 m rule, the same for every method.

- [ ] **Step 1: scorer** with tests (a point within 40 m finds one place once; an unanswered or "unsure" place is not scored; a wrong "place that is not one" counts against precision). It refuses resorts that are not `tune` unless called from `final.py --yes-spend-the-final-score`.
- [ ] **Step 2: E1** (Jaccard overlap of the pass set along 20 m slices of each stream, with the 60 m rule for recordings that start or stop), **E2** (12 heading layers of 30° overlapping by half; an area is separate with 60 m of its own ground), **E9** (entropy of where the passes of a 20 m cell go to and come from; 40 m cells under 6 passes; two passes each way). Each: tune on Hochkar + Kreischberg, at most 5 settings tried.
- [ ] **Step 3: figures and one errors picture per method** into the spec (figures) and the workspace (pictures). `final.py` runs the baseline and at most 3 methods on the kept-back resorts in one go; it is **not** run now, because the second person has not answered.
- [ ] **Step 4: commit** `experiments: E1, E2 and E9 on the tuning resorts`.

### Task 7: Junctions, travel direction and flat hubs in the surface

**Files:** Create `tools/surface/junctions.py`; modify `tools/surface/segments.py`, `tools/surface/export.py`, `tools/surface/check.py`, `tools/build_surface.py`, `tools/tiles_config.json`; test `tests/test_surface_junctions.py`.

**Interfaces:**
- Consumes: `best_cuts`, `covering_passes`, `experiments/segments/streams.py` as the reference prototype (port and clean it; the build must not import `experiments/`).
- Produces: `cut_segments(a, c, s, sh, cfg, official=None)` uses streams when `cfg['junctions']` is true, else today's skeleton; `official` = `load_runs(...)` output or None. `find_arms(a, s, sh, cfg, official) -> Arms(arms, owner, junctions, unsure)`. `Segment.kind`, `Segment.line`, `Segment.heading` (direction at the middle of the line). `studio.json` gets `"unsure": [{"c": [lon, lat], "angle": deg, "passes": n, "segs": [id, id]}]`. `segments.json`: `"kind": "hub" | "link"` only when not a run. `arrows` tile layer: one Point per segment at the middle of its line, `{id, b, k: 'a' | '2', len}`; none for a hub; an uphill segment keeps its `'u'` chevrons.
- Config: `junctions` true, `turn_deg` 35, `turn_unsure_deg` 25, `own_m` 60, `side_passes` 2, `junction_merge_m` 40, `hub_grade` 0.07, `hub_min_m` 30, `strip_gap_m` 20.

The rules are the spec's "Decisions: junctions" and "Decisions: travel direction"; read both. In short: heading = 60 m chord; hubs first; then the busiest stream claims the ground its passes ski, contiguous across with gaps ≤ `strip_gap_m`, and keeps shared ground; the next stream takes what is left; a stream under 60 m is no arm, its cells go to the nearest arm that heads the same way (within 35°), else the nearest; the trunk is cut across at a valid junction if both halves stay ≥ `min_segment_m`; steepness cuts run inside each piece; valid = ≥ 2 side passes (1 on an official run) and ≥ 35° (25–35° only where the official run changes), else `unsure`.

- [ ] **Step 1: fixtures as tests** (synthetic passes, one test each): T-merge (side arm stops at the trunk's edge; the trunk keeps its full width); split; crossing (trunk whole, two side arms); two parallel lines with crossovers (one segment) and without, 15 m apart (one segment); wide carving (one segment); one GPS jump (no junction); a 90° bend (one segment in length, no junction); two directions crossing on a slope never share a segment; flat base with four arrivals (one hub, arms end at its edge); a flat track skied one way is no hub; a two-way flat link (one `link`); two junctions 30 m apart are one; one side pass: with an official run → junction, without → `unsure`; a 30° fork → `unsure`; a rise between two descents; one pass alone; no times.
- [ ] **Step 2: implement** per connected piece of the mask; memory and time: the biggest area (481 passes) under 60 s and 4 GB.
- [ ] **Step 3: measure** on the tuning resorts: junction score, segments, median length, share of ground in pieces under 60 m, stability; then `check.py --areas 10` against the baseline 67.3 %: may fall by 3 points at most. Report also the time of the segment stage over all areas, old and new.
- [ ] **Step 4: full checks, commit** `surface: segments follow the direction people ski`.

### Task 8: Travel arrow, tilt ticks and card texts

**Files:** Modify `frontend/src/map/{segments,style}.ts`, `frontend/src/components/{MapView,SkiMap,SegmentSheet}.tsx`, `frontend/src/i18n.tsx`; tests beside them; `frontend/e2e/` where it names the old arrow.

**Interfaces:** Consumes the `arrows` tile layer and `segments.json` `kind`, `heading`, `tilt`, `width`, `up`. Removes `tiltArrow`, `segment-arrow`, `segment-arrow-head`.

- [ ] **Step 1: tests**: every layer of the style whose id contains `tilt` is a `line` layer without an icon, and its source has only LineStrings of two points; the arrow layer has `minzoom: 15`, `icon-rotate: ['get','b']`, `icon-rotation-alignment: 'map'`; hubs give no arrow; a tile without `arrows` (manifest flag or missing layer) draws without an error; card texts in hu and en.
- [ ] **Step 2: arrows.** Icons drawn once as images (`arrow`, `arrow-two`, `chevron`) in dark and white; dark on light shades, white on dark ones (`['get','w']` set by the exporter from the segment's shade). A segment shorter on the screen than 1.5 arrows shows none (`len` against zoom, as a filter). The selected segment's arrow: larger, white edge, from any zoom ≥ 14.
- [ ] **Step 3: tilt ticks.** `tiltTicks(line, tilt, width) -> FeatureCollection<LineString>`: ticks of ~6 m every ~15 m along the low side of the selected segment, in their own colour `TILT_COLOR`. The line comes from `segments.json` `"line"` (simplified centre line, ≤ 12 points, 5 decimals; exporter adds it only with `tilt`). Low side: tilt > 0 = right of travel.
- [ ] **Step 4: card.** "Balra lejt" / "Leans to the left", "Jobbra lejt" / "Leans to the right" with the tick mark as icon; a row "Irány" / "Direction" with the travel arrow icon and the compass word; hub: title "Sík terület" / "Flat area", no direction, no steepest part; link: "Mindkét irányban" / "Both ways", steepness without a sign, no lean. Nothing wider than 343 px at 375.
- [ ] **Step 5: full checks and a 375 px screenshot** of a segment with arrow and ticks (path in the report); commit `map: an arrow means the way people ski; tilt is ticks on the low side`.

### Task 9: E8, voting over random halves

**Files:** Modify `tools/surface/{cuts,junctions,segments}.py`, `tools/tiles_config.json` (`"vote": false`, `vote_rounds` 30, `vote_new` 0.7, `vote_keep` 0.5, `vote_min_passes` 6); test `tests/test_surface_vote.py`; the spec's results.

**Interfaces:** Produces `vote_cuts(profiles, cfg, seed) -> list[tuple[int, float]]` (bin, share of rounds).

The surface and the arms are computed once. For each arm the per-pass steepness and tilt profile over the bins is known; each round takes a random half of its passes (seed = area key), runs `best_cuts` on their mean profile, and a cut that ≥ 70 % of the rounds place within one bin stays. Under 6 passes: the plain cuts. "An existing cut stays down to 50 %" needs the last build's cuts, which the build does not read yet: write it down as open for Block C (S5).

- [ ] **Step 1: tests** (seeded, same answer twice; a clear step gets ≥ 95 %; noise gives no cut; < 6 passes → plain cuts).
- [ ] **Step 2: implement behind `"vote"`**, measure stability with and without on the tuning resorts and `check.py --areas 10`, and the added time over all areas.
- [ ] **Step 3: ruling and figures** into the spec: it stays off until build speed S5 is in, whatever the figures; commit `surface: cuts can be voted on, off by default`.

### Task 10: Lift splits on their own switch

**Files:** Modify `tools/surface/divide.py`, `tools/build_surface.py`, `tools/surface/check.py`, `tools/tiles_config.json` (`"lift_splits": true`); tests in `tests/test_surface_divide.py`.

**Interfaces:** `divide(...)` runs `lift_strips` alone when `lift_splits` is on and `divide` off; `trim_fringe` and `run_cuts` stay off. `read_lifts` is read when either switch is on.

- [ ] **Step 1: tests**: two parallel lines with a T-bar between and no crossing pass → two segments; with ≥ `lift_cross_passes` crossings → one; a chairlift never splits.
- [ ] **Step 2: implement**, measure alone (on/off): stability `check.py --areas 10 --lifts …` and segments; keep it on only if the total stays within 3 points of 67.3 %.
- [ ] **Step 3: full checks, commit** `surface: an uncrossed drag lift splits a slope`.

### Task 11: Settle the numbers and the documents

**Files:** Modify `tools/tiles_config.json`, `tools/clip_runs.py` (limits), the spec, `docs/HANDOFF.md`; create `tools/surface/loose.py` or a flag of an existing tool for the dry run of studio decisions, with its test.

- [ ] **Step 1**: `cut_penalty` again, now with junctions on (same five values).
- [ ] **Step 2**: clip limits (30/60 m) measured again on the archive: km of blank official line and km of dashes beside segments, for 20/30/40 and 45/60/80.
- [ ] **Step 3**: count of studio decisions that would come loose: a tool that takes a decisions file, the live segments and the new ones; run on the live segments as if each had a decision, because the real decisions are on the server; the exact command for the owner's computer goes to the handoff.
- [ ] **Step 4**: final stability, stage time, segments; figures into the spec; commit.

*(Controller: Hochkar picture 2 and the 375 px picture; HANDOFF; final review; push; pull request.)*
