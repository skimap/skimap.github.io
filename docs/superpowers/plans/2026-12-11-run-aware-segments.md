# Segments That Follow the Runs: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Prepare the skied area before segments are cut. Every segment then lies on one official run. Uncrossed
surface lifts split slopes, and stray thin fringes no longer widen segments.

**Architecture:**
- A new module `tools/surface/divide.py` changes the skied mask between `streamline` and `cut_segments` in three
  steps: trim the fringe, cut between runs, cut along uncrossed surface lifts.
- A cut is made only when every piece it leaves is long enough.
- `cut_segments` runs on the cut mask unchanged. Afterwards, the strip cells take the nearest segment's label for
  drawing only.
- A report script measures the figures before and after.

**Tech Stack:** Python 3, numpy, scipy (ndimage, cKDTree), scikit-image (skeletonize), pytest with synthetic grids.

**Spec:** docs/superpowers/specs/2026-12-11-run-aware-segments-design.md (read its "Settled after the builder
check" section; it binds every task).

## Global Constraints

- **New `surface` config keys** in `tools/tiles_config.json`, exact values:
  - `"divide": true`
  - `"fringe_ratio": 0.25`
  - `"fringe_m": 25`
  - `"fringe_share": 0.7`
  - `"run_label_m": 40`
  - `"lift_cross_passes": 2`
- **Surface lift types:** `t-bar`, `platter`, `drag_lift`, `j-bar`, `rope_tow`, `magic_carpet`. No other
  `liftType` ever cuts.
- **Crossings:** two consecutive points of one pass, both with `c.reliable` set and at most 60 m apart, on
  opposite sides of the lift line. Points within 3 m of the line are skipped, so the next point decides.
  Crossings are counted per part of the lift inside one mask component.
- **Run group key:** `('id', r.id)` when `r.group is None`, else `r.group`. This is the same as `match_segments`,
  and one shared helper serves both. Ties use `RUN_TIE_SHARE`, and the bigger run (smallest `size`) wins.
- **Run cuts:** only between two cells with *different* run groups. "No run" never cuts. A strip is about
  2 cells wide.
- **No crumbs:** a cut (one connected piece of strip) is made only if every mask piece it creates has a
  skeleton longest path of at least `min_segment_m`. Otherwise that strip piece is dropped and its cells stay
  in the mask.
- **Fringe:**
  - Pass counts are smoothed as `streamline` smooths them for `thin` (`_nsmooth` with `THIN_SIGMA`).
  - Core cells are those at or above `fringe_ratio` × the local median of cells with at least `thin_passes`
    within `fringe_m`.
  - A connected non-core piece is removed if at least `fringe_share` of its cells lie within `fringe_m` of the
    core.
  - It is kept anyway when it touches the core of two different run groups or two separate core areas.
  - A mask component with no core is left alone.
- **Strip cells:** they are left out of every segment's `cells`, width, averages and pass counts, and are added
  back into `labels` (nearest segment) for drawing only.
- **Phone tracks stay the source.** Official runs and lifts only decide where to cut.
- **Commits** end with the two attribution lines the session gives. Files are staged by explicit path.

## Review Focus

1. **Overlapping run lines.** Two runs drawn on top of each other for a stretch give one stable label there, and
   no chain of tiny segments. (Task 1)
2. **A run's own pieces.** Several OSM pieces of one run group never cut each other. (Task 1)
3. **A thin link between two runs**, close to both, is kept. (Task 2)
4. **A T-bar crossed by many passes** leaves the run whole. One that nobody crosses, along a wide slope, splits it
   left and right. (Task 3)
5. **An area with no runs or no lifts file** behaves exactly as today. (Tasks 1, 3, 4)

---

### Task 1: Run labels and cuts between runs

**Files:**
- Create: `tools/surface/divide.py`
- Modify: `tools/surface/officials.py` (move the group key and tie choice into a shared helper used by both)
- Test: `tests/test_surface_divide.py`, `tests/test_surface_officials.py` (unchanged results)

**Interfaces (produces):**
- `group_key(r: OfficialRun) -> object`.
- `pick_group(found: list[tuple[int, tuple, str, OfficialRun]]) -> tuple | None`: the existing tie rule, moved out
  of `match_segments`.
- `run_labels(mask: np.ndarray, x0: float, y0: float, cell: float, runs: list[OfficialRun], reach_m: float) -> tuple[np.ndarray, list]`:
  an int32 grid, -1 for no run, else an index into the returned list of group keys.
- `between_runs(mask, labels) -> np.ndarray`: the bool strip where different labels meet, about 2 cells wide.
- `keep_long_cuts(mask, strip, cell, min_len_m) -> np.ndarray`: the strip reduced to the cuts that leave every
  piece at least `min_len_m` (longest skeleton path).

- [ ] **Step 1: Write the failing tests** on synthetic grids. Build them like `tests/test_surface_segments.py`: a
  3 m cell, a ribbon mask, and `OfficialRun` lines in area metres.
  - `test_two_runs_end_to_end_cut_once`: a 600 m ribbon, run A on the top half and run B on the bottom half. One
    strip crosses the ribbon near the switch, and the mask splits into 2 pieces.
  - `test_side_by_side_runs_cut_lengthwise`: a 90 m wide band with two parallel runs 60 m apart. It splits into a
    left piece and a right piece.
  - `test_overlapping_runs_one_label`: two runs drawn on the same line for 300 m. No strip.
  - `test_pieces_of_one_group_do_not_cut`: two pieces with the same `group`. No strip.
  - `test_short_piece_cut_is_dropped`: a run change 60 m from the ribbon's end (below `min_segment_m` = 120). No
    strip.
  - `test_no_runs_no_change`: an empty run list gives all -1 and no strip.
  - `test_match_segments_unchanged`: the existing officials tests still pass.
- [ ] **Step 2: Run them and watch them fail.** Run `python -m pytest tests/test_surface_divide.py -q`. Expected:
  FAIL (no module).
- [ ] **Step 3: Implement** `divide.py` (these functions) and the `officials.py` helper move.
- [ ] **Step 4: Verify.** Run
  `python -m pytest tests/test_surface_divide.py tests/test_surface_officials.py tests/test_surface_segments.py -q`.
  Expected: PASS.
- [ ] **Step 5: Commit.**

### Task 2: Trim the fringe

**Files:**
- Modify: `tools/surface/divide.py`
- Test: `tests/test_surface_divide.py`

**Interfaces:**
- Consumes `run_labels` from Task 1.
- Produces `trim_fringe(mask, passes: np.ndarray, labels, cfg) -> tuple[np.ndarray, np.ndarray]`, which returns
  `(kept mask, removed cells)`. `passes` is the raw per-cell pass count grid. Smoothing happens inside, with
  `_nsmooth` from `shape.py`.

- [ ] **Step 1: Write the failing tests.**
  - `test_fringe_beside_a_band_is_trimmed`: a 40 m band with 12 passes, plus a 20 m strip of 1 pass along one
    side. The strip is removed, and the band is untouched.
  - `test_line_of_its_own_is_kept`: a thin 1-pass traverse leaving the band and running 200 m away. Kept.
  - `test_link_between_two_runs_is_kept`: a thin piece 20 m long joining two cores labelled with different run
    groups. Kept.
  - `test_component_without_core_is_kept`: a whole area of 1–2 passes. Unchanged.
  - `test_relative_core_on_small_samples`: a band of 3 passes with a 1-pass fringe. The fringe is trimmed, even
    though all of it is "thin" by `thin_passes`.
- [ ] **Step 2: Run them and watch them fail.** Run `python -m pytest tests/test_surface_divide.py -q -k fringe or line or link or core`.
  Expected: FAIL.
- [ ] **Step 3: Implement** `trim_fringe`.
- [ ] **Step 4: Verify.** Run `python -m pytest tests/test_surface_divide.py -q`. Expected: PASS.
- [ ] **Step 5: Commit.**

### Task 3: Cut along uncrossed surface lifts

**Files:**
- Modify: `tools/surface/divide.py`
- Test: `tests/test_surface_divide.py`

**Interfaces:**
- Produces `read_lifts(path: Path) -> list[dict]`, the surface lifts only, as `{'type': str, 'lonlat': np.ndarray}`.
- Produces `lift_strips(mask, x0, y0, cell, a, c, lifts, cfg) -> np.ndarray`. It returns the bool strip of lift
  parts with fewer than `lift_cross_passes` crossings. It uses `to_xy(a, lon, lat)`, `a.xy`, `a.pass_id` and
  `c.reliable`.

- [ ] **Step 1: Write the failing tests.**
  - `test_crossed_tbar_does_not_cut`: a T-bar line across a ribbon, with 5 passes crossing it. No strip.
  - `test_uncrossed_drag_lift_cuts_lengthwise`: a 120 m wide slope with a drag lift up its middle, and passes
    only on each side. The strip runs along the lift, and the mask splits into left and right.
  - `test_chair_lift_never_cuts`: the same geometry as the drag lift with `liftType` `chair_lift`.
    `read_lifts` drops it, so there is no strip.
  - `test_far_apart_points_are_not_a_crossing`: two points 80 m apart on opposite sides do not count.
  - `test_points_on_the_line_are_skipped`: a pass that runs 2 m from the line and then crosses counts once.
  - `test_lift_crossed_in_one_part_only`: one lift through two separate mask components, crossed in only one of
    them. Only the uncrossed part is cut.
- [ ] **Step 2: Run them and watch them fail.** Run `python -m pytest tests/test_surface_divide.py -q -k lift or crossing or points`.
  Expected: FAIL.
- [ ] **Step 3: Implement** `read_lifts` and `lift_strips`.
- [ ] **Step 4: Verify.** Run `python -m pytest tests/test_surface_divide.py -q`. Expected: PASS.
- [ ] **Step 5: Commit.**

### Task 4: Wire it in, draw without gaps, measure

**Files:**
- Modify: `tools/surface/divide.py`.
  - Add `divide(a, c, s, sh, runs, lifts, cfg) -> Divided`. `Divided` is a dataclass of `mask`, `strip` and
    `removed` (bool grids), plus `stats: dict` with the counts `run_cuts`, `lift_cuts`, `lift_parts_crossed`
    and `trimmed_cells`.
  - The order is: `trim_fringe`, then `run_labels`, then `between_runs` and `lift_strips`, then
    `keep_long_cuts` on their union.
  - With `cfg['divide']` false, it returns the mask unchanged.
- Add `fill_strips(labels: np.ndarray, strip: np.ndarray) -> np.ndarray`: each strip cell takes the nearest
  non-negative label, using a distance-transform index. It is for drawing only.
- Modify: `tools/build_surface.py`.
  - `build_surface(..., lifts: Path | None = None)` gains a `lifts` argument.
  - Call `divide` right after `streamline`, before `s.passes` is dropped.
  - Pass `replace(sh, mask=d.mask)` to `cut_segments` and to the wash and contours, so trimmed cells are not
    painted.
  - Feed `fill_strips(labels, d.strip)` to `segment_features` and `break_features`.
- Modify: `tools/build_tiles.py`: pass `LIFTS if LIFTS.exists() else None`.
- Modify: `tools/surface/check.py`: `chain(a, cfg, dem=None, runs=None, lifts=None)` divides the same way.
- Modify: `tools/tiles_config.json`: the six keys from Global Constraints.
- Create: `tools/surface/runs_report.py`.
  - Usage: `python -m tools.surface.runs_report POINTS_CSV --runs PATH [--lifts PATH] [--off]`.
  - It prints the segments, the share on two runs (at least 20 % of a segment's own cells each within 40 m of
    two groups), median and 90th-percentile width, `run_cuts`, `lift_cuts`, `lift_parts_crossed` and
    `trimmed_cells`.
  - `--off` sets `divide` false, which gives the "before" figures.
- Test: `tests/test_surface_divide.py` (`divide` end to end on a synthetic two-run ribbon, `fill_strips` leaves no
  -1 inside the original mask, `divide` off changes nothing) and `tests/test_build_tiles.py` (lifts are passed
  through).

- [ ] **Step 1: Write the failing tests** listed above.
- [ ] **Step 2: Run them and watch them fail.** Run `python -m pytest tests/test_surface_divide.py tests/test_build_tiles.py -q`.
  Expected: FAIL.
- [ ] **Step 3: Implement** the wiring, the config keys and `runs_report.py`.
- [ ] **Step 4: Verify.**
  - Run `python -m pytest -q`. Expected: only the two known "Exec format error" failures.
  - Run the report before and after on `/tmp/claude-0/s/548310603789/scratchpad/kaprun-points.csv`,
    `/tmp/claude-0/s/548310603789/scratchpad/kitz.csv` and `/tmp/claude-0/s/548310603789/scratchpad/big.csv`,
    with `--runs json/runs/runs.geojson --lifts json/lifts/lifts.geojson`.
  - Run `python -m tools.surface.check` on `kaprun-points.csv` with and without `divide`.
  - Write all figures into the report file.
  - Expected: the share on two runs falls, and stability does not drop more than 3 points.
- [ ] **Step 5: Commit.**
