# Segment Surfaces Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn pooled phone descents into smooth slope surfaces, cut them into segments, and show them on the live map. Zoomed in, the map shows a steepness wash, 5 m contours and segment breaks. Tapping a segment opens a phone-first sheet: average and steepest, signed vs measured, tilt, and the pass count.

**Architecture:**
- The renderer gains a per-point export.
- A new Python stage, `tools/surface/`, does the rest, one area at a time:
  1. corrects pass heights
  2. fits a 3 m grid surface
  3. streamlines it
  4. cuts segments along a skeleton of the coverage
  5. matches OpenSkiData runs
  6. writes three artefacts: a raster wash archive, a vector archive (contours, breaks, segment shapes) and a `segments.json` of numbers
- `tools/build_tiles.py` publishes them with the track build. The MapLibre site adds the layers, the tap and the sheet.

**Tech Stack:** Rust (`ski_renderer`), Python 3.11 (numpy, scipy, scikit-image, pillow, pmtiles), tippecanoe, MapLibre GL 5.24.1, React, vitest, Playwright (`frontend/e2e/smoke.mjs`).

**Spec:** `docs/superpowers/specs/2026-12-06-segment-surfaces-design.md`. Mockups: https://claude.ai/artifact/9p6WNUkFDahCBzkEQXfGc5. Throwaway prototype (for reference only, not product code): `seg/surface.py` and `seg/render2.py` in the earlier session scratchpad.

## Global Constraints

- **Phone data wins.** The terrain model (Copernicus GLO-30) only fills cells that have positions but no reliable heights, and those cells are always drawn as thin data (faded, white stripes). It never replaces a phone height.
- **Colours.** The 8 European shades, with limits `10, 18, 25, 30, 35, 40, 50` (%), from `frontend/src/legend.ts` (`PISTE_LIMITS`, `PISTE_LEGEND`) and the renderer's `PISTE_LIMITS`. The Python side copies the same hex values in `tools/surface/colors.py` and a test compares them with `legend.ts`.
- **Grades.** Measured grade is taken from the steepest value: blue up to 25%, red up to 40%, black above. Official grade comes from OpenSkiData `difficulty`: `novice`/`easy` → blue, `intermediate` → red, `advanced`/`expert` → black, anything else → none.
- **Thresholds.** Every threshold below lives in `tools/tiles_config.json` under the key `"surface"`, with these starting values:
  `cell_m 3`, `area_cell_m 500`, `min_pass_points 12`, `corr_radius_m 15`, `corr_iters 8`, `corr_damping 0.8`, `drift_max_m_per_m 0.05`, `drift_min_span_m 150`, `unreliable_m 4`, `fit_sigma_m 11`, `fit_radius_m 26`, `fit_min_points 8`, `cover_m 14`, `dir_agree 0.55`, `uphill_max -0.02`, `pass_radius_m 20`, `thin_passes 3`, `close_r 3`, `open_r 2`, `min_piece_cells 120`, `edge_sigma 1.6`, `smooth_sigma 3`, `contour_inside 0.62`, `contour_step_m 5`, `contour_major_m 25`, `bin_m 20`, `cut_delta 0.06`, `cut_persist_bins 2`, `min_segment_m 120`, `spur_m 25`, `seg_pass_radius_m 6`, `level_tilt 0.03`, `run_match_m 20`, `run_match_share 0.3`, `wash_zooms [14, 16]`, `dem_rescue false`.
- **Strings.** Every user-facing string goes in Hungarian and English in `frontend/src/i18n.tsx`. Text is at least 13 px and touch targets at least 44 px.
- **Phone first.** Every screen must work at 375 px wide, in a bottom sheet with the map still visible. From 640 px the sheet sits bottom-right, as the descent sheet does now.
- **Hosting.**
  - Artefacts go to Cloudflare R2 under `v/<version>/`, beside `tracks.pmtiles`. The spec still says B2; the live site has since moved to R2, and R2 supersedes it.
  - The manifest keys `surface`, `segments` and `segstats` are optional. The site must keep working without them.
- **No hand work.** A push to `main` that changes `tracks/` rebuilds everything in the existing tiles workflow.
- **Owner check.** The per-descent card stays as a fallback for taps that hit no segment (zoomed out, or where there is no surface). The spec lists "no per-descent stat card" as a non-goal, but the owner tested and kept that card in project 1. **Confirm with the owner before Task 10.**

## Review Focus

1. **An area where every pass is unreliable, or covered only by 1–2 passes.** Expected: a faded, striped wash and segments marked "Rough", never a crash or a confident colour. Tests: Task 5 `test_dem_fill_only_where_no_reliable_heights` and Task 6 `test_thin_segment_is_rough_and_has_no_tilt`.
2. **A pass that crosses the area twice**, for example a lap that comes back past the same spot. Its points must not count as two passes. Test: Task 4 `test_passes_counts_distinct_descents`.
3. **A segment that overlaps no OpenSkiData run, or two runs equally.** Expected: "Not on a marked piste", or the run with more overlapping cells, with ties going to the lower run id. Test: Task 7 `test_match_tie_and_none`.
4. **Very long or branching skeletons in wide bowls** (spurs, little loops). Expected: no segment under `min_segment_m` unless its whole branch is shorter, and no spur branches under `spur_m`. Tests: Task 6 `test_spurs_are_pruned` and `test_short_tail_folds`.
5. **Points without timestamps** (some imports have none). Expected: `time_s` is null, nothing else changes. Test: Task 6 `test_time_without_timestamps_is_none`.

---

## File Structure

| File | Responsibility |
|---|---|
| `ski_renderer/src/main.rs` | Also write `<F>.points.csv`: every descent point with its descent id |
| `tools/build_vectors.py` | Keep `points.csv` in the work folder (not published) |
| `tools/surface/__init__.py` | Package marker |
| `tools/surface/colors.py` | Shades, limits, grade helpers shared by the stage |
| `tools/surface/area.py` | Load points, split into areas, local projection, travel heading, distance along |
| `tools/surface/correct.py` | Per-pass height correction and the reliability cut |
| `tools/surface/grid.py` | 3 m grid: plane fit, direction field, steepness down and tilt across, pass counts, coverage |
| `tools/surface/shape.py` | Streamlining: coverage shape, smoothed fields, thin data, terrain-model fill |
| `tools/surface/segments.py` | Skeleton graph, junctions, cuts, per-segment numbers |
| `tools/surface/officials.py` | OpenSkiData run lookup: grade, name, numbering, verdict |
| `tools/surface/export.py` | Wash raster tiles, contour/break/segment vector features, `segments.json` |
| `tools/surface/preview.py` | Debug PNG per area (wash, segment outlines, junctions) for tuning |
| `tools/surface/check.py` | Drop-one-pass stability, tilt consistency, whole-run verdict agreement, terrain-model rescue experiment |
| `tools/build_surface.py` | Orchestrates the stage: points CSV in, three artefacts out |
| `tools/fetch_runs.py` | Downhill runs near the ski areas from OpenSkiData into `json/runs/runs.geojson` |
| `tools/build_tiles.py`, `tools/upload_r2.py` | Publish the three artefacts; manifest keys |
| `tools/tiles_config.json` | `"surface"` thresholds |
| `.github/workflows/tiles.yml`, `requirements-tiles.txt` | Runs step; scipy and scikit-image |
| `tests/test_surface_*.py` | One test file per stage module |
| `frontend/src/map/manifest.ts` | Optional `surface`, `segments`, `segstats` |
| `frontend/src/map/style.ts` | Surface sources and layers |
| `frontend/src/map/segments.ts` | `SegmentStats`, loader, sentences, tilt arrow geometry |
| `frontend/src/components/MapView.tsx`, `SkiMap.tsx` | Tap priority, selected segment, arrow source |
| `frontend/src/components/SegmentSheet.tsx` | The sheet |
| `frontend/src/components/useBackClose.ts` | The back button closes a sheet |
| `frontend/src/components/Legend.tsx`, `frontend/src/i18n.tsx` | Legend keys, hint, strings, `format()` |
| `frontend/e2e/smoke.mjs` | Segment tap, sheet, back, pull to close |

Geometry convention, used everywhere in the Python stage:
- `x` is metres east and `y` is metres north, in an area's local projection.
- Grid arrays are indexed `[row, col]`, with row 0 the **southernmost** row. Cell centre: `x = x0 + col * cell`, `y = y0 + row * cell`.
- Bearings are degrees clockwise from north.
- **Tilt sign:** positive means the ground falls to the skier's **right**, looking down the direction skied.

---

### Task 1: Points export from the renderer

**Files:**
- Modify: `ski_renderer/src/main.rs` (struct `Export` at :428, `export_segment` at :450, `write_export` at :491, `--export-geojson` help at :108)
- Modify: `tools/build_vectors.py`
- Test: `tests/test_build_vectors.py`

**Interfaces:**
- Produces:
  - `<F>.points.csv`, header `d,lon,lat,ele,t`, one row per point of every descent, in pass order. `d` is the global descent id, the same as in `descents.json`. `t` is unix seconds, empty when the point has no time. Coordinates have 6 decimals, `ele` has 1.
  - `tools/build_vectors.POINTS_NAME = 'points.csv'`.
  - `build_vectors()` copies the file to `out_dir / POINTS_NAME`. Its return dict does **not** include it: that dict is what gets published.

- [ ] **Step 1: Write the failing test.** Extend `test_build_vectors_smoke`:

```python
    pts = (tmp_path / 'out' / 'points.csv').read_text().splitlines()
    assert pts[0] == 'd,lon,lat,ele,t'
    rows = [r.split(',') for r in pts[1:]]
    ids = {s['id'] for s in stats}
    assert rows and {int(r[0]) for r in rows} == ids
    assert all(-90 < float(r[2]) < 90 and float(r[3]) > -500 for r in rows)
    assert any(r[4] for r in rows)
    assert 'points' not in out
```

- [ ] **Step 2: Run it and watch it fail.** Run `pytest tests/test_build_vectors.py -q` (with a Linux-built renderer; see Task 8 for CI). Expected: FAIL, `points.csv` missing.
- [ ] **Step 3: Implement.**
  - `Export` gains `points: Vec<String>`. In `export_segment`, for each descent `(s, e)`, push one line per point using the same `{D}` placeholder trick as the pieces, with the part-local id.
  - `write_export` opens `<stem>.points.csv`, writes the header and shifts the ids by the running offset.
  - Update the `--export-geojson` help text.
  - In `build_vectors`, `shutil.copy(f'{pieces}.points.csv', out_dir / POINTS_NAME)`.
- [ ] **Step 4: Run and watch it pass.** `cargo build --release --manifest-path ski_renderer/Cargo.toml && pytest tests/test_build_vectors.py -q`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Renderer exports every descent point for the surface stage"`

---

### Task 2: Areas, projection, heading

**Files:**
- Create: `tools/surface/__init__.py`, `tools/surface/area.py`, `tools/surface/colors.py`
- Modify: `tools/tiles_config.json` (add `"surface"` with every value in Global Constraints), `requirements-tiles.txt` (add `scipy`, `scikit-image`)
- Test: `tests/test_surface_area.py`, `tests/test_surface_colors.py`

**Interfaces:**
- Produces:
  - `colors.LIMITS = (0.10, 0.18, 0.25, 0.30, 0.35, 0.40, 0.50)`
  - `colors.SHADES: tuple[str, ...]`: the 8 hex strings from `legend.ts`
  - `colors.shade_index(steep: np.ndarray) -> np.ndarray`
  - `colors.grade_of_steepness(steepest: float) -> int` (0 blue, 1 red, 2 black)
  - `colors.grade_of_difficulty(d: str | None) -> int | None`
  - `area.Points`, a dataclass of numpy arrays: `d: int64`, `lon`, `lat`, `ele: float64`, `t: float64` (NaN when missing)
  - `area.load_points(path: Path) -> Points`
  - `area.Area`, a dataclass with:
    - `key: str`: 10 hex characters of sha1 over the sorted area cells, so it is stable while the footprint is unchanged
    - `lon0`, `lat0: float`
    - `xy: (n,2)`, `z: (n,)`, `t: (n,)`
    - `pass_id: (n,) int`: the descent id
    - `heading: (n,2)`: unit vector
    - `along: (n,)`: metres from the pass start inside the area

    Points are sorted by `(pass_id, original order)`.
  - `area.split_areas(p: Points, cfg: dict) -> list[Area]`
  - `area.to_lonlat(a: Area, x, y) -> tuple[np.ndarray, np.ndarray]`
  - `area.to_xy(a: Area, lon, lat) -> np.ndarray`

- [ ] **Step 1: Write the failing tests.**

```python
def test_colors_match_the_site():
    legend = (REPO / 'frontend/src/legend.ts').read_text()
    assert all(h in legend for h in SHADES) and len(SHADES) == 8
    assert 'PISTE_LIMITS = [10, 18, 25, 30, 35, 40, 50]' in legend
    assert list(shade_index(np.array([0.05, 0.10, 0.27, 0.6]))) == [0, 1, 3, 7]
    assert [grade_of_steepness(v) for v in (0.25, 0.2501, 0.40, 0.41)] == [0, 1, 1, 2]
    assert [grade_of_difficulty(d) for d in ('novice', 'easy', 'intermediate', 'expert', 'freeride', None)] == [0, 0, 1, 2, None, None]

def test_two_resorts_far_apart_are_two_areas():  # synthetic: 3 passes near Kaprun, 3 near Schladming
    areas = split_areas(points_at([(47.20, 12.69), (47.39, 13.68)]), CFG)
    assert len(areas) == 2 and all(len(set(a.pass_id)) == 3 for a in areas)

def test_short_passes_are_dropped():  # a pass with 11 points in an area is not kept
def test_projection_roundtrip_within_a_centimetre():  # 5 km from the origin
def test_heading_and_along_on_a_straight_pass():  # due south every 14 m: heading (0,-1), along 0,14,28…
def test_area_key_is_stable_when_points_change_inside_the_same_cells():
```

- [ ] **Step 2: Run and watch them fail.** `pytest tests/test_surface_area.py tests/test_surface_colors.py -q`. Expected: ImportError.
- [ ] **Step 3: Implement.**
  - **Areas.** Occupied `area_cell_m` cells are taken from an equirectangular projection at each point's own latitude band. Dilate by one cell, then take connected components (`scipy.ndimage.label`, 8-connectivity) over a dict of cells. Each component becomes an `Area`.
  - **Projection.** Origin at the area's mean lon/lat. `x = (lon - lon0) * 111320 * cos(lat0)`, `y = (lat - lat0) * 110540`.
  - **Heading.** `np.gradient` of the pass's xy, normalised, with zero-length vectors left as (0,0). Same as the prototype.
  - Passes with fewer than `min_pass_points` points inside the area are dropped from it.
- [ ] **Step 4: Run and watch them pass.** Same command. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Surface stage: areas, projection and colours"`

---

### Task 3: Height correction

**Files:**
- Create: `tools/surface/correct.py`
- Test: `tests/test_surface_correct.py`

**Interfaces:**
- Consumes: `Area`
- Produces:
  - `Correction`, a dataclass with:
    - `z: (n,)`: corrected heights
    - `reliable: (n,) bool`: per point, true when its pass is reliable
    - `offset: dict[int, float]`: median correction per pass
    - `residual_m: float`: median |leftover| over the reliable points that have a reference
  - `correct_heights(a: Area, cfg: dict) -> Correction`

- [ ] **Step 1: Write the failing tests.** Fixture: a plane `z = 2000 - 0.2 * y`, 10 passes skiing south 600 m, ±8 m apart across, a point every 14 m, 2.7 m quantisation.

```python
def test_a_pass_925_m_low_is_put_back():  # pass 3 has z - 925
    c = correct_heights(a, CFG)
    assert abs(c.offset[3] + 925) < 1.5 and c.reliable[a.pass_id == 3].all()
    assert c.residual_m < 1.5

def test_drift_within_a_pass_is_removed():  # pass 4 gains +0.03 m per metre along
    assert median_abs(c.z[a.pass_id == 4] - truth[a.pass_id == 4]) < 1.5

def test_majority_sets_the_level():  # untouched passes move < 0.5 m (median)
def test_noisy_pass_is_unreliable():  # pass 5 gets uniform ±30 m noise
    assert not c.reliable[a.pass_id == 5].any() and c.reliable[a.pass_id != 5].all()
def test_short_pass_gets_offset_only():  # a 120 m pass with drift keeps a constant correction
```

- [ ] **Step 2: Run and watch them fail.** `pytest tests/test_surface_correct.py -q`. Expected: ImportError.
- [ ] **Step 3: Implement `correct_heights`.** Follow spec section 1, using the prototype's loop as the reference.
  - **Reference height** per point: the median corrected height of *other passes'* points within `corr_radius_m`, needing at least 3 of them.
  - **Fit** per pass: residual `a + b·along`, by iteratively reweighted least squares (3 rounds, weight `1 / max(|r - fit|, 1)`), with `b` clipped to `±drift_max_m_per_m`. A pass spanning less than `drift_min_span_m` in the area gets the median offset only.
  - **Iterate** `corr_iters` times, applying `corr_damping` of each step, and subtract the median correction each round.
  - **Unreliable** = median |final residual| > `unreliable_m`, over at least 5 points with a reference.
  - **Vectorise the neighbour medians**, so a whole resort runs in seconds:
    - one `cKDTree.query_pairs(r, output_type='ndarray')`
    - drop same-pass pairs
    - symmetrise
    - `np.lexsort((value, point))`
    - take the middle element per group
- [ ] **Step 4: Run and watch them pass.** Same command. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Surface stage: per-pass height correction"`

---

### Task 4: Surface fit on the 3 m grid

**Files:**
- Create: `tools/surface/grid.py`
- Test: `tests/test_surface_grid.py`

**Interfaces:**
- Consumes: `Area`, `Correction`
- Produces:
  - `Surface`, a dataclass with:
    - `x0, y0, cell: float`
    - `shape: tuple[int, int]`
    - arrays `(ny, nx)`:
      - `z`, `gx`, `gy`: height and gradient, NaN where not fitted
      - `hx`, `hy`: unit heading, NaN where no points
      - `along`: steepness down the direction skied, positive downhill
      - `cross`: tilt, positive when the ground falls to the right
      - `passes: int`
      - `covered: bool`
      - `fitted: bool`
  - `fit_surface(a: Area, c: Correction, cfg: dict) -> Surface`

- [ ] **Step 1: Write the failing tests.** Same plane fixture, all passes reliable.

```python
def test_plane_gives_steepness_down_and_no_tilt():
    s = fit_surface(a, c, CFG); mid = s.fitted
    assert np.allclose(np.median(s.along[mid]), 0.20, atol=0.01)
    assert abs(np.median(s.cross[mid])) < 0.01

def test_tilt_sign_falls_to_the_right_is_positive():  # z = 2000 - 0.2*y + 0.05*x, skiing south
    # skier faces south, their right is west; ground is lower to the west -> falls right
    assert np.allclose(np.median(s.cross[s.fitted]), 0.05, atol=0.01)

def test_opposite_directions_get_no_wash():  # 5 passes south, 5 north on the same line
    assert not s.fitted.any() and s.covered.any()
def test_uphill_cells_are_dropped():  # every pass skis north (uphill)
    assert not s.fitted.any() and not s.covered.any()
def test_passes_counts_distinct_descents():  # one pass zig-zags twice through the middle
    assert s.passes[centre] == 10
def test_coverage_ends_14_m_from_points():
def test_unreliable_positions_count_for_coverage_and_direction_not_height():
```

- [ ] **Step 2: Run and watch them fail.** `pytest tests/test_surface_grid.py -q`. Expected: ImportError.
- [ ] **Step 3: Implement `fit_surface`.**
  - **Grid.** The points' bounding box, padded by `fit_radius_m`.
  - **Coverage:** any point (reliable or not) within `cover_m`.
  - **Plane fit** per cell: Gaussian weight `exp(-d²/2σ²)` with σ = `fit_sigma_m`, over the reliable points within `fit_radius_m`, at least `fit_min_points` of them. Solve the 3×3 weighted normal equations (+1e-6·I).
  - **Vectorise in chunks** of about 20,000 cells:
    - `cells_tree.sparse_distance_matrix(points_tree, r, output_type='coo_matrix')`
    - weights from the distances
    - accumulate the nine weighted sums with `np.bincount(row, weights=…)`
    - solve all 3×3 systems with `np.linalg.solve` on a stacked array
  - **Heading:** the Gaussian-weighted mean of all points' headings. If the resultant is under `dir_agree` × the weight sum, set `fitted = False` and leave `covered` as it is.
  - **Steepness and tilt:** `along = -(g·h)`, `cross = g·(-hy, hx)`. Cells with `along < uphill_max` get `fitted = covered = False`.
  - **Passes:** distinct reliable `pass_id` within `pass_radius_m`.
- [ ] **Step 4: Run and watch them pass.** Same command. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Surface stage: grid surface, direction field, steepness and tilt"`

---

### Task 5: Streamlining and the terrain-model fill

**Files:**
- Create: `tools/surface/shape.py`
- Modify: `tools/build_hillshade.py`: add `dem_heights(lon: np.ndarray, lat: np.ndarray) -> np.ndarray`, full resolution, reusing `_dem(url, -1)` and `_sample`, NaN at sea
- Test: `tests/test_surface_shape.py`, plus one case in `tests/test_hillshade.py`

**Interfaces:**
- Consumes: `Surface`
- Produces:
  - `Shaped`, a dataclass with:
    - `mask: bool`
    - `edge: float`: the mask blurred, to be drawn at 0.5
    - `steep`, `z`, `tilt: float`: smoothed, NaN outside the mask
    - `thin: bool`
    - `dem_fill: bool`
  - `streamline(s: Surface, cfg: dict, dem: Callable[[np.ndarray, np.ndarray], np.ndarray] | None, a: Area) -> Shaped`

- [ ] **Step 1: Write the failing tests.**

```python
def test_holes_and_specks_are_cleaned():  # covered ribbon with 5% random holes and a 40-cell island
    sh = streamline(s, CFG, None, a)
    assert sh.mask[ribbon_core].all() and not sh.mask[island].any()

def test_smoothed_steepness_on_a_plane_stays_flat():
    assert np.nanstd(sh.steep[sh.mask]) < 0.005
def test_edge_is_soft():  # values between 0.1 and 0.9 exist only within 3 cells of the boundary
def test_thin_where_fewer_than_three_passes():
def test_dem_fill_only_where_no_reliable_heights():
    # left half: 8 reliable passes; right half: positions of 4 unreliable passes; dem = the true plane
    assert sh.dem_fill[right_core].all() and not sh.dem_fill[left_core].any()
    assert abs(np.nanmedian(sh.steep[right_core]) - 0.20) < 0.01
    assert sh.thin[right_core].all()  # always drawn as thin data
```

- [ ] **Step 2: Run and watch them fail.** `pytest tests/test_surface_shape.py -q`. Expected: ImportError.
- [ ] **Step 3: Implement `streamline`.** Follow spec section 3.
  - **Mask:** closing with a disk of radius `close_r`, then opening with `open_r`, `binary_fill_holes`, then drop components under `min_piece_cells`.
  - **Edge:** `gaussian_filter(mask, edge_sigma)`.
  - **Smoothed fields** by normalised convolution, σ = `smooth_sigma`, over `fitted & mask`.
  - **Thin:** `nsmooth(passes, σ=2) < thin_passes`.
  - **Terrain-model fill:**
    - Applies where `mask` holds and the normalised-convolution weight is under 0.05.
    - Read heights with `dem(lon, lat)` on the cells, smooth them with σ = `smooth_sigma`, and take the steepness and tilt from their gradient along the heading.
    - Mark those cells `dem_fill` and `thin`.
    - With `dem=None`, those cells get no steepness and are drawn as thin, uncoloured stripes.
- [ ] **Step 4: Run and watch them pass.** Same command. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Surface stage: streamlined shape and terrain-model fill"`

---

### Task 6: Segments, junctions and numbers

**Files:**
- Create: `tools/surface/segments.py`, `tools/surface/preview.py`
- Test: `tests/test_surface_segments.py`

**Interfaces:**
- Consumes: `Area`, `Correction`, `Surface`, `Shaped`
- Produces:
  - `Segment`, a dataclass with:
    - `id: str`: `f'{area.key}-{n}'`
    - `cells: np.ndarray`: flat indices
    - `branch: int`
    - `length_m`, `width_m: float`
    - `avg`, `steepest: float` (fractions)
    - `tilt: float | None`: None when level (`|tilt| < level_tilt`) or rough
    - `rough: bool`: more than half the cells are thin
    - `passes: int`
    - `heading: float`: bearing skied
    - `fall: float | None`: bearing the ground falls toward
    - `ends: tuple[str, str]`: top node, bottom node
    - `time_s: float | None`
    - `centre: tuple[float, float]`: x, y
  - `cut_segments(a, c, s, sh, cfg) -> tuple[list[Segment], np.ndarray]`: the second value is the `labels` array `(ny, nx)`, `-1` outside any segment
  - `python -m tools.surface.preview POINTS_CSV OUT_DIR [--area-near LAT,LON ...]` writes one PNG per area: the wash colours, white segment outlines, black junction dots, segment ids

- [ ] **Step 1: Write the failing tests.** Synthetic ribbons are built straight as `Surface` + `Shaped` with helpers in the test file.

```python
def test_change_in_steepness_cuts_once():  # straight 600 m: 15% then 30% from 300 m
    segs, _ = cut_segments(*ribbon(steep=[(0, .15), (300, .30)]), CFG)
    assert len(segs) == 2 and abs(segs[0].length_m - 300) <= 40

def test_short_bump_does_not_cut():  # a 20 m bump to 30% inside a 15% run
def test_short_tail_folds():  # change at 540 m of 600: one segment
def test_y_junction():  # two 400 m arms merge into a 400 m trunk
    segs, _ = cut_segments(*y_shape(), CFG)
    j = {e for s in segs for e in s.ends if '-j' in e}
    assert len(j) == 1 and sum(j.pop() in s.ends for s in segs) == 3
def test_spurs_are_pruned():  # a 15 m bulge on one edge makes no branch
def test_numbers_on_a_tilted_plane():  # 20% down, 8% falling right, 30 m wide
    s = segs[0]
    assert abs(s.avg - .20) < .01 and abs(s.tilt - .08) < .01 and abs(s.width_m - 30) < 4
    assert abs(((s.fall - s.heading) % 360) - 90) < 5
def test_level_tilt_is_none():  # 2% across
def test_thin_segment_is_rough_and_has_no_tilt():
def test_drop_one_pass_moves_average_under_two_points():  # 8 noisy passes, real pipeline from Area on
def test_time_without_timestamps_is_none():
def test_ends_orient_top_first():  # ends[0] is the higher end
```

- [ ] **Step 2: Run and watch them fail.** `pytest tests/test_surface_segments.py -q`. Expected: ImportError.
- [ ] **Step 3: Implement `cut_segments`.** The spec leaves this to the builder; use this algorithm:
  1. `skeleton = skimage.morphology.skeletonize(sh.mask)`.
  2. **Junctions:** skeleton pixels with 3 or more skeleton neighbours (8-connected). Label adjacent junction pixels together as one node, `f'{key}-j{n}'`. Removing the junction pixels leaves the branches. Order each branch's pixels into a chain by walking from one end.
  3. **Prune spurs:** remove any branch with a free end that is shorter than `spur_m`, then recompute steps 2–3 until nothing changes.
  4. **Assign cells:** each mask cell goes to the nearest skeleton pixel, via `ndimage.distance_transform_edt(~skeleton, return_indices=True)`. That gives its branch and its position in metres along the chain.
  5. **Orient** each branch so position 0 is its higher end (mean `sh.z` of the first vs the last 10% of its cells).
  6. **Profile:** `bin_m` bins along the branch; each bin takes the median `sh.steep` and median `sh.tilt` of its cells, or NaN when it has under 5 cells.
  7. **Cut** with the prototype's greedy rule: start a new segment at bin b when bins b … b + `cut_persist_bins` − 1 all differ from the running mean by more than `cut_delta`, in steepness or in tilt, and the current segment already spans at least `min_segment_m`. A final piece shorter than `min_segment_m` folds into the previous segment. A branch shorter than `min_segment_m` is one segment.
  8. **Ends:** a branch end is a junction node when it touches one, otherwise `f'{key}-e{branch}-{0|1}'`. Interior cuts are `f'{key}-c{branch}-{k}'`.
  9. **Numbers:**
     - `avg` = mean of `s.along` over the segment's fitted cells.
     - `steepest` = 92nd percentile of the same.
     - `tilt` = median of `s.cross`.
     - `width_m` = cells × cell² / `length_m`.
     - `passes` = distinct reliable passes within `seg_pass_radius_m` of the cells.
     - `time_s` = median, over reliable passes whose points within that radius span at least 70% of `length_m`, of `t_last − t_first`. None when there are no such passes or no times.
     - `heading` and `fall` come from the mean heading; `fall` = heading + 90° when tilt > 0, −90° when tilt < 0.

  `preview.py` draws with Pillow at 1 px per cell. It is for tuning only, and nothing reads it.
- [ ] **Step 4: Run and watch them pass.** Same command. Expected: PASS.
- [ ] **Step 5: Try it on real terrain.**
  - Run `python -m tools.surface.preview build/tiles/tracks/points.csv build/preview` for 4 places:
    - Kitzsteinhorn/Kaprun (47.205, 12.69)
    - SkiWelt (47.50, 12.25)
    - Saalbach (47.39, 12.63)
    - the area with the fewest passes
  - Expected: segments look like runs, there are junction dots where runs visibly merge, no spaghetti spurs, and no segment under 120 m except whole short branches.
  - Change thresholds in `tiles_config.json` only, and ledger every change with the before/after images.
- [ ] **Step 6: Commit.** `git commit -m "Surface stage: segments cut along the coverage skeleton"`

---

### Task 7: Official runs

**Files:**
- Create: `tools/fetch_runs.py`, `tools/surface/officials.py`, `json/runs/README.md` (licence note copied from `json/lifts/README.md`)
- Modify: `.gitignore` (`json/runs/runs.geojson`, as for lifts)
- Test: `tests/test_surface_officials.py`

**Interfaces:**
- Consumes: `Segment`, `labels`, `Shaped`, `Area`
- Produces:
  - `fetch_runs.py`: the same streaming filter as `fetch_lifts.py`, but on `https://tiles.openskimap.org/geojson/runs.geojson`. It keeps `LineString` features whose `uses` include `downhill`, with status none or operating, within `--km 12` of a ski area. Kept properties: `id`, `name`, `ref`, `difficulty`.
  - `OfficialRun`, a dataclass: `id: str`, `name: str | None`, `grade: int | None`, `xy: np.ndarray`
  - `load_runs(path: Path, a: Area) -> list[OfficialRun]`
  - `Match`, a dataclass: `run: OfficialRun | None`, `k: int | None`, `n: int | None`
  - `match_segments(segs, labels, s: Surface, runs, cfg) -> dict[str, Match]`
  - `verdict(measured: int, signed: int | None) -> tuple[str, int] | None`: returns `('steeper', grades)`, `('within', 0)`, or None when unsigned

- [ ] **Step 1: Write the failing tests.**

```python
def test_segment_takes_the_run_it_overlaps_most():
def test_match_tie_and_none():  # equal overlap -> lower id; < run_match_share of cells within run_match_m -> None
def test_numbering_from_the_top():  # three segments on one run: k = 1, 2, 3 by mean height, n = 3
def test_verdicts():
    assert verdict(2, 1) == ('steeper', 1) and verdict(2, 0) == ('steeper', 2)
    assert verdict(0, 1) == ('within', 0) and verdict(1, 1) == ('within', 0) and verdict(1, None) is None
def test_fetch_runs_filters(tmp_path, monkeypatch):  # feed 4 fake lines: polygon, uphill, far, kept
```

- [ ] **Step 2: Run and watch them fail.** `pytest tests/test_surface_officials.py -q`. Expected: ImportError.
- [ ] **Step 3: Implement.**
  - Overlap = the segment's cells within `run_match_m` of the run line, measured with a `cKDTree` over the run line densified every 3 m.
  - A match needs at least `run_match_share` of the segment's cells.
  - Name: `name`, otherwise `ref`, otherwise None.
- [ ] **Step 4: Run and watch them pass.** Same command. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Surface stage: official run lookup and verdicts"`

---

### Task 8: Artefacts and publishing

**Files:**
- Create: `tools/surface/export.py`, `tools/build_surface.py`
- Modify:
  - `tools/build_tiles.py`: call `build_surface` after `build_vectors` and add its files to `files`
  - `tools/upload_r2.py`: `Manifest` gains NotRequired `surface`, `segments`, `segstats`
  - `.github/workflows/tiles.yml`: step "Runs from OpenSkiData" `python tools/fetch_runs.py` after the lifts step
  - `README.md`: one line in the tiles section
- Test: `tests/test_surface_export.py`, `tests/test_build_surface.py`, `tests/test_build_tiles.py`

**Interfaces:**
- Consumes: everything above; `tools/pack_pmtiles.pack(dir, out)`; `tools/build_hillshade.dem_heights`
- Produces:
  - `export.wash_tile(z, x, y, layers: list[tuple[Area, Shaped]]) -> bytes | None`: a 512×512 RGBA PNG, or None when fully transparent
  - `export.contour_features(a, sh, cfg) -> list[dict]`: properties `{e: int, m: 0|1}`
  - `export.segment_features(a, segs, labels) -> list[dict]`: Polygon/MultiPolygon, properties `{id: str, r: 0|1}` (`r` = rough)
  - `export.break_features(a, segs, labels, sh) -> list[dict]`: LineStrings, no properties
  - `export.segment_stats(a, segs, matches) -> dict[str, dict]`, keyed by segment id, with these fields:
    - `avg`, `max`, `tilt`: percent, 1 decimal; `tilt` is null when level or rough
    - `drop`: whole metres, `abs(tilt) * width`, null with tilt
    - `len`, `width`: whole metres
    - `passes: int`
    - `rough: bool`
    - `c: [lon, lat]`: the cell nearest the centroid that lies inside the segment
    - `heading`, `fall`: whole-degree bearings, `fall` null with tilt
    - `run: str | null`
    - `signed: 0|1|2|null`, `measured: 0|1|2`
    - `verdict: "steeper"|"within"|null`, `steps: int`
    - `k`, `n: int | null`
    - `ends: [str, str]`
    - `time_s: int | null`
  - `build_surface(points_csv: Path, runs: Path | None, out_dir: Path, cfg: dict, dem=None) -> dict[str, Path]` returns `{'surface': out_dir/'surface.pmtiles', 'segments': out_dir/'segments.pmtiles', 'segstats': out_dir/'segments.json'}`
  - The manifest gains `surface`, `segments`, `segstats` when built.

- [ ] **Step 1: Write the failing tests.**

```python
def test_wash_tile_colours_and_soft_edge():  # synthetic 20% ribbon at known lon/lat; tile over it
    img = np.asarray(Image.open(io.BytesIO(wash_tile(16, x, y, layers))))
    assert tuple(img[256, 256, :3]) == hexrgb(SHADES[2])          # 20% -> third shade
    assert set(np.unique(img[..., 3])) > {0, 209}                # antialiased edge values exist
def test_thin_cells_are_faded_and_striped():
def test_empty_tile_is_none():
def test_contours_every_5_m_with_majors_every_25():  # plane: levels match, m == (e % 25 == 0)
def test_contours_stay_inside_the_ribbon():  # every vertex has edge > 0.62
def test_breaks_only_between_segments():  # two-segment ribbon: one break line, length ~ ribbon width
def test_stats_fields():  # keys and rounding as listed; tilt None -> drop None and fall None
def test_build_surface_on_real_tracks(tmp_path):  # 10 Kaprun GPX through the renderer (skip without tippecanoe/renderer)
    out = build_surface(points, None, tmp_path, load_config()['surface'])
    stats = json.loads(out['segstats'].read_text())
    assert stats and all({'avg', 'max', 'passes', 'ends'} <= set(v) for v in stats.values())
    assert Reader(MmapSource(open(out['surface'], 'rb'))).header()['tile_type'] == TileType.PNG
# test_build_tiles.py: the fake build_surface writes three files; the manifest lists surface/segments/segstats
```

- [ ] **Step 2: Run and watch them fail.** `pytest tests/test_surface_export.py tests/test_build_surface.py tests/test_build_tiles.py -q`. Expected: ImportError / KeyError.
- [ ] **Step 3: Implement.**
  - **Wash tile.**
    - For every tile pixel, take its lon/lat, convert to each area's local xy, and sample `steep`, `edge`, `thin` and `dem_fill` bilinearly with `ndimage.map_coordinates(order=1)`.
    - Colour = `SHADES[shade_index(steep)]`, classed per pixel.
    - Alpha = `0.82·255·smoothstep(0.45, 0.55, edge)`.
    - Thin pixels get alpha × 0.45, plus white stripes where `(px + py) mod 16 < 4`, counted in global pixel coordinates at that zoom so stripes continue across tiles, blended at 0.6.
    - Render the tiles at `wash_zooms` (inclusive) that touch any mask, using `pmtiles.tile` helpers. Write PNGs into a folder and pack with `pack()`.
  - **Vectors.**
    - `skimage.measure.find_contours`, then 3 rounds of Chaikin smoothing (the prototype's `chaikin`), then lon/lat with 7 decimals.
    - Contours use `sh.z`, set to NaN where `edge ≤ contour_inside`.
    - Segment shapes: `gaussian_filter(labels == i, 0.8)` at 0.5.
    - Breaks: the parts of each segment ring within 1.5 cells of another segment's cells, written once per pair.
    - tippecanoe: `['tippecanoe', '-Z14', '-z16', '-L', 'contours:…', '-L', 'breaks:…', '-L', 'segments:…', '--no-tile-size-limit', '--simplification=2', '-o', out, '--force', '--quiet']`.
  - **build_tiles.** `build_surface(work / 'tracks' / POINTS_NAME, REPO / 'json/runs/runs.geojson' if present, work / 'surface', cfg['surface'], dem=dem_heights)`. Add the result to `files` before `publish`.
  - **CI time.** Print the stage's time per area. If the whole stage takes over 20 minutes on CI, ledger it (porting to Rust is the spec's escape hatch, not part of this plan).
- [ ] **Step 4: Run and watch them pass.** `pytest -q` (whole suite). Expected: all pass.
- [ ] **Step 5: Run it locally end to end.** `python -m tools.build_tiles --local build/site --skip-basemap --renderer <linux renderer>`. Expected: `latest.json` lists `surface`, `segments` and `segstats`, and the three files exist.
- [ ] **Step 6: Commit.** `git commit -m "Surface stage: wash, contours, segments and stats published with each build"`

---

### Task 9: Checks and the terrain-model rescue experiment

**Files:**
- Create: `tools/surface/check.py`
- Modify: `tools/surface/correct.py`: when `cfg['dem_rescue']` is set, re-test unreliable passes against the terrain model
- Test: `tests/test_surface_check.py`

**Interfaces:**
- Consumes: the whole stage, run per area
- Produces:
  - `python -m tools.surface.check POINTS_CSV [--runs PATH] [--areas N]` prints:
    - stability: the share of segments whose `avg` moves under 2 points when any one pass is dropped (the 10 largest areas by pass count, every segment with at least 5 passes)
    - tilt: the share of segments with |tilt| ≥ 5% whose tilt sign never flips under drop-one
    - verdict agreement: for matched runs, the share where the steepest segment's measured grade equals the signed grade
    - rescue: how many passes the terrain-model rescue would keep, and the stability figures with it on
  - `stability(points, cfg, area_key) -> list[float]`: the maximum |Δavg| per segment

- [ ] **Step 1: Write the failing test.**

```python
def test_stability_on_synthetic_area_is_small():  # 8 noisy passes on a plane
    assert max(stability(points, CFG, key)) < 0.02
def test_rescue_keeps_a_pass_whose_shape_matches_the_terrain():
    # a pass 300 m too high with good shape: rescued when dem_rescue, not otherwise
def test_rescue_rejects_a_pass_with_bad_shape():  # ±30 m noise stays unreliable
```

- [ ] **Step 2: Run and watch it fail.** `pytest tests/test_surface_check.py -q`. Expected: ImportError.
- [ ] **Step 3: Implement.**
  - **Rescue.** Fit offset + drift of the pass against `dem_heights` at its points, using the same robust line as Task 3. Rescue the pass when the median |residual vs terrain| is ≤ `unreliable_m` **and**, after shifting it, its median |residual vs the corrected reliable passes| is also ≤ `unreliable_m`.
  - **Drop-one:** re-run steps 3–6 with one pass removed. Match segments by maximum cell overlap.
- [ ] **Step 4: Run and watch it pass.** Same command. Expected: PASS.
- [ ] **Step 5: Measure on real data.** `python -m tools.surface.check build/tiles/tracks/points.csv --runs json/runs/runs.geojson`. Expected:
  - stability ≥ 95%
  - tilt consistency ≥ 90%
  - verdict agreement "most runs" (the earlier whole-run check found 75% as signed)

  Ledger the numbers. Set `dem_rescue` to true in `tiles_config.json` **only if** the rescue keeps stability and tilt figures at least as good. Ledger that decision as a ruling with both sets of numbers.
- [ ] **Step 6: Commit.** `git commit -m "Surface stage: stability and verdict checks; terrain-model rescue trial"`

---

### Task 10: Map layers and the tap

**Files:**
- Modify: `frontend/src/map/manifest.ts`, `frontend/src/map/style.ts`, `frontend/src/components/MapView.tsx`, `frontend/src/components/SkiMap.tsx`
- Create: `frontend/src/map/segments.ts`
- Test: `frontend/src/map/style.test.ts`, `frontend/src/map/segments.test.ts`, `frontend/src/map/manifest.test.ts`

**Interfaces:**
- Consumes: the manifest keys and the `segments.pmtiles` layers `contours`, `breaks`, `segments` (`id`, `r`)
- Produces:
  - `Manifest.surface?`, `segments?`, `segstats?`; `PathKey` extended with them
  - `buildStyle(m, layer, lang, selected = null, segment: string | null = null)`
  - Layer ids, in draw order, inserted after `pieces-piste` and before the basemap labels:
    - `surface-wash`: raster, source `surface`, tileSize 512, minzoom 14, `raster-opacity` interpolating zoom 14 → 0 to 14.6 → 1, `raster-resampling: linear`
    - `surface-contours-casing`, `surface-contours`
    - `segment-breaks`
    - `segments-dim`: fill `#f6f8fc`, opacity 0.6 when a segment is selected, 0 otherwise; filter `id != selected`
    - `segment-selected-casing`: dark, 5 px
    - `segment-selected`: white, 2 px
    - `segment-arrow`: GeoJSON source `segment-arrow`, a line plus a fill head
    - `segments-hit`: fill, opacity 0
  - All of these are visible only in the piste view.
  - `segments.ts`:
    - `SegmentStats`, the Task 8 fields
    - `loadSegmentStats(url, fetchFn?)`: memoised, a failure is evicted (as `loadDescentStats`)
    - `tiltArrow(c: [number, number], bearing: number, lengthM = 40): FeatureCollection`
  - `MapView` props add `segment: string | null` and `onSegment(id: string | null)`.
  - Tap order: clusters → resort points → (piste view) `segments-hit` → `descents-hit`. A segment tap clears the descent and vice versa.

- [ ] **Step 1: Write the failing tests.**

```ts
it('adds the surface layers after the tracks and before the labels', () => {
    const ids = buildStyle(M_WITH_SURFACE, 'piste', 'en').layers.map(l => l.id);
    const i = (id: string) => ids.indexOf(id);
    expect(i('surface-wash')).toBeGreaterThan(i('pieces-piste'));
    expect(i('segments-hit')).toBeLessThan(ids.findIndex(id => id.startsWith('places') || id.includes('label')));
});
it('has no surface layers without a surface', () => { /* M without keys */ });
it('dims all but the selected segment', () => { /* segments-dim filter and opacity with segment 'k-3' */ });
it('hides the surface in the heat view', () => {});
it('tiltArrow points 40 m along the bearing', () => {
    const fc = tiltArrow([12.69, 47.2], 90);
    const [a, b] = (fc.features[0].geometry as LineString).coordinates;
    expect(metres(a, b)).toBeCloseTo(40, 0); expect(b[0]).toBeGreaterThan(a[0]);
});
it('manifest keeps working without the surface keys', () => {});
```

- [ ] **Step 2: Run and watch them fail.** `cd frontend && npx vitest run`. Expected: failures in style/segments.
- [ ] **Step 3: Implement.**
  - **MapView:**
    - A `segment` effect sets the dim and selected filters and updates the `segment-arrow` source data. It needs the stats `c` and `fall`, loaded by SkiMap and passed down as the `arrow` prop (`FeatureCollection | null`).
    - The `applied` guard gains `segment`.
  - **SkiMap** holds `segment` beside `selected`.
- [ ] **Step 4: Run and watch them pass.** `npx vitest run && npx tsc --noEmit -p .`. Expected: all pass, tsc clean.
- [ ] **Step 5: Commit.** `git commit -m "Map: slope surfaces, segment tap, dim and tilt arrow"`

---

### Task 11: The segment sheet, legend keys and the back button

**Files:**
- Create: `frontend/src/components/SegmentSheet.tsx`, `frontend/src/components/useBackClose.ts`
- Modify: `frontend/src/map/segments.ts` (sentence helpers), `frontend/src/i18n.tsx` (`format()` and the strings), `frontend/src/components/Legend.tsx`, `frontend/src/components/SkiMap.tsx`, `frontend/src/components/DescentSheet.tsx` (use `useBackClose`), `frontend/e2e/smoke.mjs`
- Test: `frontend/src/map/segments.test.ts`, `frontend/src/i18n.test.ts`, the e2e

**Interfaces:**
- Consumes: `SegmentStats`, `BottomSheet`, `pisteColor`
- Produces:
  - `format(template: string, vars: Record<string, string | number>): string`, replacing `{name}`
  - `tiltText(s: SegmentStats): {key: 'seg.tilt' | 'seg.level' | null, side?: 'left' | 'right', pct?: number}`
  - `useBackClose(open: boolean, onClose: () => void): void`: pushes a history entry when a sheet opens, so the phone's back button closes it; closing in the UI pops that entry
  - `SegmentSheet({statsUrl, id, onClose})`, `data-testid="segment-sheet"`

Strings (key: English | Hungarian):

| key | en | hu |
|---|---|---|
| `seg.of` | Segment {k} of {n} | {k}. szakasz / {n} |
| `seg.long` | {len} long | {len} hosszú |
| `seg.avg` | Average | Átlagos |
| `seg.max` | Steepest | Legmeredekebb |
| `seg.signed` | Signed | Jelölt |
| `seg.measured` | Measured | Mért |
| `seg.within` | Within its grade | A jelölt besoroláson belül |
| `seg.steeper` | Steeper than signed | Meredekebb a jelöltnél |
| `seg.steeper2` | Steeper than signed by 2 grades | Két fokozattal meredekebb a jelöltnél |
| `seg.offPiste` | Not on a marked piste | Nem jelölt pályán |
| `seg.tilt` | Tilts {pct}% to the {side} | {pct}%-kal {side} dől |
| `seg.right` / `seg.left` | right / left | jobbra / balra |
| `seg.level` | Level across | Keresztben vízszintes |
| `seg.drop` | Looking downhill, the {side} edge sits about {m} m lower than the {other}. | Lefelé nézve a {side} széle kb. {m} méterrel mélyebben van, mint a {other}. |
| `seg.rightEdge` / `seg.leftEdge` | right / left | jobb / bal |
| `seg.passes` | Built from {n} phone passes | {n} telefonos lesiklásból |
| `seg.rough` | Rough: few passes | Durva becslés: kevés lesiklás |
| `seg.title` | Segment | Szakasz |
| `legend.contours` | Height every 5 m | Szintvonal 5 méterenként |
| `legend.thin` | Only 1–2 passes | Csak 1–2 lesiklás |
| `legend.tapSegment` | Tap a segment for its numbers | Koppints egy szakaszra a részletekért |

- [ ] **Step 1: Write the failing tests.**

```ts
it('format fills placeholders', () => expect(format('Segment {k} of {n}', {k: 3, n: 6})).toBe('Segment 3 of 6'));
it('every key has both languages', () => { /* STRINGS.hu and STRINGS.en have the same keys */ });
it('tiltText', () => {
    expect(tiltText({...S, tilt: 17.2})).toEqual({key: 'seg.tilt', side: 'right', pct: 17});
    expect(tiltText({...S, tilt: -4})).toEqual({key: 'seg.tilt', side: 'left', pct: 4});
    expect(tiltText({...S, tilt: null, rough: false})).toEqual({key: 'seg.level'});
    expect(tiltText({...S, tilt: null, rough: true})).toEqual({key: null});
});
```

E2E, phone viewport, at `#16/<a covered spot>` taken from the first entry of the built `segments.json` (`c`):
- tap a point inside `segments-hit` → `segment-sheet` shows "Average", "Steepest", a `%` and "phone passes"
- `getFilter('segment-selected')` names that id
- `page.goBack()` → the sheet is detached and the URL hash is unchanged
- tap again, pull down → detached (the `touchDrag` helper already in `smoke.mjs`)
- the desktop viewport opens the same sheet bottom-right

- [ ] **Step 2: Run and watch them fail.** `npx vitest run` and `node e2e/smoke.mjs --site <local build with surface>`. Expected: failures in format/tiltText and the e2e `segment tap` step.
- [ ] **Step 3: Implement.** Follow the sheet layout in spec section 6, as on the mockups:
  1. Run name, then "Segment k of n · 180 m long" (or the length alone without a run), and the close button.
  2. Two tiles, Average and Steepest: a big number plus a `pisteColor` swatch.
  3. Signed → Measured as two coloured circles (blue `#0d4fb0`, red `#d7262b`, black `#141a26`), with the verdict beside them in words, or "Not on a marked piste".
  4. The tilt glyph: an SVG cross-section with L and R edges and the lower side drawn lower, plus the sentence and the drop sentence. Hidden when `tilt` is null; a rough segment shows the Rough label instead.
  5. The muted pass line.

  Use the loading and error states as in `DescentSheet`. In the phone legend sheet, when `manifest.segments` exists, add under the piste key:
  - the contour key: a thin dark line on a white casing, with "Height every 5 m"
  - the thin key: a striped swatch, with "Only 1–2 passes"
  - the hint "Tap a segment for its numbers"
- [ ] **Step 4: Run and watch them pass.** `npx vitest run && npx tsc --noEmit -p . && npm run build && node e2e/smoke.mjs --site <local build>`. Expected: all pass, and OK on phone and desktop.
- [ ] **Step 5: Commit.** `git commit -m "Segment sheet: steepness, signed vs measured, tilt; back button closes sheets"`
