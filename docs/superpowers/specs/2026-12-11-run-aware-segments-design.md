# Segments that follow the runs

Approved direction (owner, 2026-12-11): approach A, which prepares the skied area before segments are cut.

## Why

The owner's words: "Multiple official runs may be in one segment and that's not good/confusing and sometimes
stray runs widen the actual segment more than it would need it." And: "I want the segments to be more accurate
of the runs over all."

A segment that covers two official runs takes one run's name and grade, so its sheet describes the wrong run for
part of what it shows. Stray passes off to the side widen the coloured surface and the width figure beyond what
people actually ski.

Baseline on the Kaprun sample (`kaprun-points.csv`, 84 segments): 38 segments (45 %) have at least 20 % of their
cells within 40 m of each of two run groups. This measure is loose, because neighbouring runs within 40 m count
too. Median width is 54 m, and the 90th percentile is 105 m.

## Goals

- **One run per segment.** A segment lies on one official run group, or on none (off-piste).
- **Uncrossed surface lifts split the slope.** A surface lift splits it only where no skier crosses it. The
  owner's words: lift splitting applies "when a segment has no crossover runs (that would indicate that a
  crossover is allowed)". Crossings are read from the tracks.
- **Stray passes don't widen segments.** A thin fringe of a few passes beside a well-skied band is not part of
  the segment.
- **No cost to stability.** Segment numbers stay as stable as they are now under the drop-one-pass check
  (`tools/surface/check.py`).

## Non-goals

- Segments drawn along the official run lines (approach C). Phone tracks stay the source; official runs only
  decide where to cut.
- Changes to the sheets, routing or the map style. They get cleaner pieces and keep working as they are.
- Using chair lifts, gondolas, cable cars, mixed lifts, funiculars or railways. Funiculars and railways are left
  out because many run in tunnels and the data can't tell which (the lift data carries only `name`,
  `liftType` and `id`).

## Anti-goals

- **Real lines must not vanish.** Off-piste lines and rarely skied links between runs must not disappear. The
  trim removes only fringe beside a well-skied band, never a thin piece that is a line of its own.
- **No splitting into crumbs.** Runs drawn as overlapping lines, or a run made of several OSM pieces, must not
  make strings of tiny segments.

## Approaches considered

- **A. Prepare the skied area before cutting (chosen).**
  - Label every skied cell with its run.
  - Cut where the run changes and along uncrossed surface lifts.
  - Trim the fringe.
  - Then segment as today.
  - It fixes both problems in one place, and everything downstream is unchanged.
- **B. Split existing segments afterwards.** Cheaper, but it leaves slivers and does nothing about the width.
- **C. Segment along official run lines.** Exact run match, but it trusts the piste map over the tracks. It
  breaks where runs are badly mapped and loses off-piste lines. Against the project's premise.

## Design

All three steps change the skied mask (`sh.mask`) between `streamline` and `cut_segments`, in a new module
`tools/surface/divide.py`. That module reads the official runs (already loaded per area) and the lifts. The wash,
contours and segment cuts then all see the prepared mask.

### 1. Trim the fringe

- **The core** is cells whose smoothed pass count is at least `fringe_ratio` (proposed 0.25) of the median pass
  count of the well-skied band near them. The ratio is relative, because small samples are thin everywhere: on
  the Kaprun sample, 79 % of segment cells are "thin" under the absolute `thin_passes` = 3.
- **Removed:** a connected piece of non-core cells is removed when most of it, by default 70 %, lies within
  `fringe_m` (proposed 25 m) of the core. Such a piece runs beside the band, so it is fringe.
- **Kept:**
  - a piece that leaves the core and goes elsewhere, such as a link, a traverse or an off-piste line, because
    most of it is far from the core;
  - a mask component with no core at all.
- **Where removed cells go:** they leave the mask, so the surface wash no longer paints them. They still show as
  tracks in the track layer.

### 2. Label by run and cut between runs

- **Labelling:** each mask cell takes the run group nearest to it, within `run_label_m` (proposed 40 m),
  otherwise no run. Ties use the existing rule in `match_segments`: groups within `RUN_TIE_SHARE` count as tied,
  and the bigger run wins. Overlapping lines of two runs then give one stable label, and the pieces of one run
  group are one label.
- **Cutting:** a cut strip about 2 cells wide is made only where two cells with *different runs* meet. A cell
  with no run next to a run cell is not cut, so off-piste fringes stay attached.
- **After cutting:**
  - The strip's cells go back to the nearest segment, so the surface shows no gap.
  - A piece left smaller than `min_segment_m` long joins the neighbouring piece it shares the longest border
    with.
  - `match_segments` then finds one run per segment almost always. It stays as it is, and its numbering
    (k of n down a run) keeps working.

### 3. Cut along uncrossed surface lifts

- **Which lifts:** `t-bar`, `platter`, `drag_lift`, `j-bar`, `rope_tow` and `magic_carpet`, from
  `json/lifts/lifts.geojson`.
- **Where each lift splits:** for each lift line, the parts inside one mask component are taken separately. In
  each part, reliable passes that cross the lift line are counted: two consecutive points on opposite sides
  within the part.
  - With fewer than `lift_cross_passes` crossings (proposed 2), the part is cut out as a strip, as in step 2.
  - With more, the lift is crossable there and nothing is cut.
- **What this handles:**
  - A T-bar across a run that everyone skis over leaves the run whole.
  - A drag lift up the middle of a wide slope that nobody crosses splits it into a left and a right segment.
  - A lift crossed in one place but fenced elsewhere is cut only where it is fenced.

### Plumbing

- `divide` runs in `build_surface` right after `streamline` and before `s.passes` is dropped, since step 1 needs
  the pass counts and step 3 needs the passes (`a.xy`, `a.pass_id`, `c.reliable`).
- `build_surface(points_csv, runs, out_dir, cfg, dem=None, lifts=None)` gains `lifts`.
- `build_tiles.py` passes `LIFTS` when the file exists, as it already does for the routes stage. With no lifts
  file, step 3 is skipped.
- The check tool's `chain` gains the same arguments, so stability is measured on the new segments.
- New config keys go in `tiles_config.json`'s `surface` block: `fringe_ratio`, `fringe_m`, `run_label_m` and
  `lift_cross_passes`.

### Measuring

A script reports these figures before and after, on the local samples and on the full archive in the tiles
workflow's work folder if available:

- segments, and the share on two runs: at least 20 % of cells each within the segment's own reach, counting only
  cells *inside* the segment;
- median and 90th-percentile width;
- lift splits made and lift parts left whole for crossings;
- drop-one stability, using the existing `check.py` figure (share of segments stable under 2 points).

The before and after numbers go into the pull request description.

## Settled after the builder check (my calls, for the owner to check)

1. **Strip cells: stats leave them out, the drawing includes them.**
   - `divide(...)` returns the cut mask and the strip cells. `cut_segments` runs on the cut mask, so a segment's
     `cells`, width, averages and pass counts come from its own cells only.
   - Afterwards, strip cells take the label of the nearest segment, in `labels` only, so the drawn surface has no
     gap.
   - Before and after widths are measured the same way, from segment cells.
2. **Each piece is segmented on its own.** A cut splits a mask component, and each side gets its own skeleton.
   - The new ends are ordinary ends (`-e` names), not junctions.
   - No cells are lost to spur pruning, because every mask cell already goes to its nearest branch pixel.
   - Left and right pieces beside a lengthwise lift each run parallel to the other. That is intended.
3. **No crumbs: a cut is made only when both sides stay long enough.**
   - A run cut or lift cut is made only if every piece it creates is at least `min_segment_m` long.
   - Length is the longest path through the piece's skeleton.
   - There is no merge after the fact. A cut that would leave a crumb is simply not made.
4. **Run group** has the same meaning as in `match_segments`: `r.group` from `tools/rungroups`, or the run's own
   id when it has no group. The grouping key and the tie rule move into one shared helper used by both.
5. **Crossings.**
   - A crossing is two consecutive points of one pass, both with `c.reliable` set and at most 60 m apart, on
     opposite sides of the lift line. Points within 3 m of the line don't count for either side, so the next
     point decides.
   - A part of the lift that leaves the component and comes back is two parts.
6. **Pass counts.**
   - Step 1 uses `s.passes` smoothed the way `streamline` smooths it for `thin`: `_nsmooth` with `THIN_SIGMA`.
   - The local reference is the median smoothed count of cells with at least `thin_passes` within `fringe_m`.
   - **Links are protected:** a non-core piece that touches the core of two different run groups, or two
     separate core areas, is a link between them and is always kept.
7. **Separate components are left alone.** Step 1 looks only inside one mask component. A whole component
   without core is kept, whatever is next to it.
8. **The 70 % share** is a fifth config key, `fringe_share`, set to 0.7.
9. **The measuring reach** is 40 m, the same as `run_label_m` and the baseline. The measuring script is part of
   the build, so before and after use the same code.

## Left to the builder

- Exact strip width, and how strip cells are reassigned (the nearest label by distance transform is fine).
- How "the well-skied band near them" is computed for the fringe ratio: a local median of pass counts over
  core-candidate cells within `fringe_m` is fine.
- Test fixtures: synthetic grids, as `tests/test_surface_segments.py` already does.
- Tuning the proposed numbers against the samples, reporting any change.

## Risks

- **Stability may drop** as cuts multiply. Check it before and after. If it falls more than 3 points, raise
  `min_segment_m` for run cuts first.
- **Badly mapped runs** could cut a real segment in two. The 40 m reach and the tie rule limit this. The
  before/after review on the map (screenshots in the PR) is the check.
