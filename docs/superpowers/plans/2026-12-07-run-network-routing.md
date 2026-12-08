# Run Network Routing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Route over the official run network (cut at junctions), with phone-measured or estimated steepness per stretch, runs named consistently, and route steps named by run.

**Architecture:**
- **Run groups.** Official run pieces are grouped into runs (`tools/rungroups.py`). Both segment naming and routing use the groups.
- **Measured steepness.** The surface stage samples measured fall-line steepness along every piece (`tools/surface/profiles.py`).
- **Network.** The routes stage builds a directed network of pieces and lifts (`tools/network.py`), and grades and times each edge (`tools/edge_grades.py`). `tools/routes.py` writes routes.json format 2.
- **Frontend.** The router reads formats 1 and 2 and merges steps by run.

**Tech Stack:** Python 3 (numpy, scipy cKDTree, shapely if wanted), pytest. TypeScript, Vitest, Playwright smoke.

**Spec:** docs/superpowers/specs/2026-12-07-run-network-routing-design.md

## Global Constraints

**Joining and splitting**
- Join a run end to another run's line or a lift end within **30 m**.
- Merge nodes closer than **10 m**.

**Overlaps**
- An overlap is two runs within **15 m** of each other for **≥ 50 m**.
- The bigger run keeps the edge, with its line.

**Direction**
- Downhill by terrain-model height at the ends.
- A drop under **3 m** is a flat: both directions, at **2.0 m/s** *(plan ruling: the spec's "walking-flat ski speed")*.
- Without a terrain model, use the drawing direction.

**Samples**
- One sample every **10 m** along a line.
- The terrain-model fall line is computed from heights **±15 m** around each sample.

**Sign floors (%)** by difficulty:
- novice and easy: 0
- intermediate: 25.1
- advanced: 40.1
- expert, freeride, extreme: 50.1
- missing: none

**Typical grade**
- The 80th percentile of the edge's samples, by length.
- Estimated when less than **80%** of the edge's length is measured.

**Speed model**
- Median length/duration per **5%** bin of each descent's typical grade.
- A bin with **< 20** descents borrows from the nearest bins.
- With **< 20** descents in all, a constant **6 m/s**.

**Run size and passes**
- A run's size is its total length. Ties go to more passes, then the lower group index.
- A pass is a recorded descent with **≥ 100 m** of track within **20 m** of the run.

**Kept from today**
- Walk edges between nodes **≤ 150 m** apart at **1.0 m/s**, except where a ski edge already joins the pair.
- Lift speeds and the 60 s boarding time as today.

**Output**
- Geometry simplified to **3 m** and rounded to 5 decimals.
- routes.json format 2:
  ```
  {"format": 2, "nodes": [[lon,lat]], "runs": [[label|null, grade|null]],
   "edges": [[from, to, kind, time_s, typ|null, est 0|1, run, geom]], "geoms": [...]}
  ```
  - kind is 0 lift, 1 ski, 2 walk.
  - run indexes `runs`: lifts get an entry `[name|null, null]`; walks use −1.

**Budgets**
- routes.json ≤ **1.5 MB gzipped** (logged).
- A route in < **50 ms** across the largest connected component.

**Grade limits:** blue ≤ 25, red ≤ 40.

**Copy, layout and commits**
- Phones first; copy in hu and en.
- Commit trailer:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01KeF8sb4qbdJBdhaePyNKmQ
  ```

**Verification**
- Python: `bash /tmp/claude-0/s/548310603789/scratchpad/pysuite.sh`. It swaps in a Linux renderer; plain `python -m pytest -q` works for the files these tasks touch.
- Frontend: `cd frontend && npx vitest run && npx tsc --noEmit && npm run build`.

## Review Focus

1. **A run drawn uphill in OpenStreetMap** with the terrain model on: the edge still points downhill (`test_direction_follows_heights_not_drawing`, Task 4).
2. **Two parallel ways for one wide run**, both with the same ref: one edge, not two alternating ones (`test_parallel_ways_of_one_run_merge`, Task 4).
3. **A lift station 40–60 m from the nearest run end**: outside the 30 m join, still reachable by a walk edge (`test_lift_end_beyond_join_reached_by_walk`, Task 6).
4. **A resort with no recordings**: every ski edge is estimated, and blue routes still exist on easy-signed, gentle terrain (`test_unrecorded_resort_routes_blue_on_estimates`, Task 6).
5. **The new site gets an old format-1 file, and an old site gets format 2**: the first still routes; the second hides routing and does not crash (Task 7 test; the old site's behaviour is today's `unsupported format` path).

---

### Task 1: fetch_runs keeps the ski area; run groups and labels

**Files:**
- Modify: `tools/fetch_runs.py` (extract the per-feature filter into `keep_feature`)
- Create: `tools/rungroups.py`
- Test: `tests/test_fetch_runs.py`, `tests/test_rungroups.py`

**Interfaces:**
- Produces:
  - `keep_feature(f: dict, near: Callable[[float, float], bool]) -> dict | None`. It returns today's kept feature plus property `area`: the first `skiAreas[*].properties.id`, or None.
  - In `tools/rungroups.py`:
    ```python
    @dataclass
    class RunGroup:
        index: int; ref: str | None; name: str | None; label: str | None
        grade: int | None          # 0 blue, 1 red, 2 black (colors.grade_of_difficulty), of the longest share
        pieces: list[str]; length_m: float; passes: int = 0
    def run_label(ref: str | None, name: str | None) -> str | None
    def group_runs(features: list[dict]) -> tuple[list[RunGroup], dict[str, list[int]]]
    def size_key(g: RunGroup) -> tuple   # sorts biggest first: (-length_m, -passes, index)
    ```

- [ ] **Step 1: Failing tests:**
  - `keep_feature`:
    - a downhill operating LineString with `skiAreas: [{"properties": {"id": "sa1"}}]` → `properties.area == 'sa1'`;
    - with no skiAreas → `area` None;
    - nordic-only `uses` → None;
    - status "abandoned" → None.
  - `run_label`:
    - `('18', 'Märchenwald')` → `'18 · Märchenwald'`;
    - `('18', None)` → `'18'`;
    - `(None, 'X')` → `'X'`;
    - `(None, None)` → None;
    - `('18', '18')` → `'18'`.
  - `group_runs`:
    - two pieces with `(area 'a', ref '18', name None)` form one group, with length equal to the sum of the two;
    - the same ref in area 'b' is a different group;
    - `ref '5;18'` puts that piece in both the 5 group and the 18 group;
    - two pieces with neither ref nor name are two groups;
    - the group grade is that of the longest share: 300 m intermediate plus 100 m easy gives grade 1;
    - `size_key` puts a 2,000 m group before a 500 m one, and on equal length puts more passes first.
- [ ] **Step 2:** `python -m pytest -q tests/test_fetch_runs.py tests/test_rungroups.py`. Expected: FAIL (import errors).
- [ ] **Step 3:** Implement. Measure lengths in metres with the haversine-like `_length_m` used in tools/routes.py; move it into `tools/rungroups.py` and import it back.
- [ ] **Step 4:** Run the tests again. Expected: PASS.
- [ ] **Step 5:** Commit: "Run groups: join the pieces of one official run; fetch_runs keeps the ski area".

### Task 2: Segment naming by run group (the bigger run wins)

**Files:**
- Modify: `tools/surface/officials.py` (`load_runs`, `match_segments`), `tools/surface/export.py` (`segment_stats` `run` = group label)
- Test: `tests/test_surface_officials.py`

**Interfaces:**
- Consumes: `group_runs`, `size_key` (Task 1).
- Produces: `OfficialRun` gains `group: int` and `size: tuple` (the group's `size_key`). It still has one OfficialRun per piece. `match_segments` counts cells per **group**.
  - Passes are not known in the surface stage, so they are 0 there and size compares length, then index *(plan ruling)*.

- [ ] **Step 1: Failing tests** (extend the existing fixtures):
  - **Junction.** A segment lies along both run 18 (two pieces, 2,000 m in total) and run 5 (one piece, 600 m). 5's piece covers 100% of its cells; 18's pieces together cover 85%. The segment takes 18, since the groups tie within 80% of the best and the bigger run wins.
  - **Clear winner.** A segment covered 90% by 5 and 30% by 18 takes 5.
  - **Numbering.** Three segments down one run made of two pieces are numbered 1, 2, 3 of 3 (today they would number per piece).
  - **Label.** `segment_stats` writes `run` as the group label ("18 · Märchenwald").
- [ ] **Step 2:** `python -m pytest -q tests/test_surface_officials.py`. Expected: the new tests FAIL.
- [ ] **Step 3:** Implement. A group's count is the number of cells within reach of any of its pieces. The candidates are the groups with count ≥ 0.8 × the best count, and among them the smallest `size_key` wins. The existing `run_match_share` minimum still applies to the winner.
- [ ] **Step 4:** Run the surface test files. Expected: PASS.
- [ ] **Step 5:** Commit: "Segments: name by run group, the bigger run wins at junctions".

### Task 3: Measured steepness profiles along every piece

**Files:**
- Create: `tools/surface/profiles.py`
- Modify: `tools/build_surface.py`: write `out_dir / 'run_profiles.json'`. It is not added to the returned dict, so it is never published.
- Test: `tests/test_surface_profiles.py`, `tests/test_build_surface.py`

**Interfaces:**
- Consumes: `Shaped` (tools/surface/shape.py: `mask`, `steep`, `x0`, `y0`, `cell`) and `to_xy(a, lon, lat)`.
- Produces:
  ```python
  SAMPLE_M = 10.0
  def sample_along(coords: list[list[float]], step: float = SAMPLE_M) -> np.ndarray   # (n, 2) lon/lat at 0, 10, 20 … m and the end
  def run_profiles(a, sh, features: list[dict]) -> dict[str, list[float | None]]
  def merge_profiles(into: dict[str, list[float | None]], more: dict[str, list[float | None]]) -> None
  ```
  - A profile has one value per `sample_along` point of the whole piece: `sh.steep` at that cell (rounded to 0.1) where `sh.mask` is true, otherwise None.
  - `merge_profiles` keeps the first non-None value per index.
  - The file maps piece id → profile.

- [ ] **Step 1: Failing tests:**
  - `sample_along` of a 95 m straight line gives 11 points: 0, 10, …, 90 and the end.
  - **Synthetic Shaped.** On a grid with `steep` 20 everywhere and `mask` true on the left half, a line across both halves gives 20.0 on the left and None on the right.
  - **Merging.** `merge_profiles` fills Nones from a second area and does not overwrite values.
  - **build_surface.** It writes `run_profiles.json` beside its outputs, and the returned dict has no key for it.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement. In build_surface, inside the per-area loop where `sh` exists (before `del`), merge `run_profiles(a, sh, all_runs)` when `all_runs` is not None.
- [ ] **Step 4:** Run the tests again. Expected: PASS.
- [ ] **Step 5:** Commit: "Surface: measured steepness profiles along every official run piece".

### Task 4: The network — split, join, overlaps, direction

**Files:**
- Create: `tools/network.py`
- Test: `tests/test_network.py`

**Interfaces:**
- Consumes: `RunGroup`, `group_runs`, `size_key` (Task 1).
- Produces:
  ```python
  @dataclass
  class Span:            # where an edge lies along a source piece
      piece: str; d0: float; d1: float        # metres from the piece's start
  @dataclass
  class NetEdge:
      a: int; b: int; kind: int               # 0 lift (bottom→top), 1 ski
      coords: list[list[float]]
      run: int                                # group index (ski) or lift index (lift)
      spans: list[Span]                       # ski: the kept piece first, then any overlapped pieces
      flat: bool = False
  @dataclass
  class Network:
      nodes: list[list[float]]; edges: list[NetEdge]
  Heights = Callable[[np.ndarray, np.ndarray], np.ndarray]   # dem_heights' signature
  def build_network(features: list[dict], groups: list[RunGroup], piece_groups: dict[str, list[int]],
                    lifts: list[dict], heights: Heights | None) -> Network
  ```
  - `lifts` items are as returned by `tools.routes._read_lifts`.
  - A flat ski edge appears twice, once each way, both with `flat=True`.

- [ ] **Step 1: Failing tests** in `tests/test_network.py`. Build features with a helper in metres east/north, as tests/test_routes.py does.
  - `test_t_junction_splits_the_line`: run X ends 20 m from the middle of run Y. Y is split at the nearest point, giving 3 ski edges and a shared node.
  - `test_crossing_lines_split_at_the_crossing`: two crossing runs give 4 edges and one node at the crossing.
  - `test_end_beyond_join_stays_apart`: an end 40 m from another line makes no join.
  - `test_nodes_merge_within_10_m`: two ends 6 m apart make one node.
  - `test_lift_ends_join_the_network`: a lift top 25 m from a run start makes one node; the lift edge is kind 0, bottom→top.
  - `test_direction_follows_heights_not_drawing`: a run drawn from low to high, with heights falling the other way, becomes one edge from the high end to the low end.
  - `test_flat_edge_goes_both_ways`: a 2 m drop gives two edges, both `flat`.
  - `test_without_heights_drawing_direction`: with `heights=None`, the edge follows the drawing.
  - `test_overlap_keeps_the_bigger_run`: runs 18 (1,500 m) and 5 (400 m) run 8 m apart for 200 m. That stretch is one edge with `run` = 18's group, its coords from 18's line, and `spans` listing 18's piece then 5's. Before and after the stretch, 5's own edges exist.
  - `test_short_overlap_is_not_merged`: 30 m alongside gives separate edges.
  - `test_parallel_ways_of_one_run_merge`: two pieces of one group 10 m apart for 300 m give one edge.
- [ ] **Step 2:** `python -m pytest -q tests/test_network.py`. Expected: FAIL.
- [ ] **Step 3:** Implement `build_network` to the constants in Global Constraints. The algorithms are the builder's (spec, "Left to the builder").
- [ ] **Step 4:** Run the tests again. Expected: PASS.
- [ ] **Step 5:** Commit: "Network: official runs and lifts as a directed graph, cut at junctions".

### Task 5: Edge grades, estimates and the speed model

**Files:**
- Create: `tools/edge_grades.py`
- Test: `tests/test_edge_grades.py`

**Interfaces:**
- Consumes:
  - `NetEdge`, `Span`, `Heights` (Task 4);
  - profiles from Task 3;
  - `typical_grade` from tools/routes.py, for the speed model's descents.
- Produces:
  ```python
  SIGN_FLOOR = {'novice': 0.0, 'easy': 0.0, 'intermediate': 25.1, 'advanced': 40.1,
                'expert': 50.1, 'freeride': 50.1, 'extreme': 50.1}
  def dem_steepness(lon: np.ndarray, lat: np.ndarray, heights: Heights) -> np.ndarray   # % fall line, NaN where unknown
  def grade_edge(edge: NetEdge, profiles: dict[str, list[float | None]], difficulty: dict[str, str | None],
                 heights: Heights | None) -> tuple[float | None, bool]    # (typ, est)
  def speed_model(descents: list[dict]) -> Callable[[float | None], float]   # m/s for a typical grade; None → the overall median
  ```
  - Per 10 m sample along the edge, the value is:
    - the measured profile value of `spans[0]`'s piece at that distance, if not None;
    - otherwise `max(dem, floor)`, where floor is the strictest `SIGN_FLOOR` over the difficulties of all spans' pieces;
    - otherwise whichever of the two exists;
    - otherwise None.
  - typ is the 80th percentile of the non-None samples.
  - est is True when fewer than 80% of all samples are measured.
  - typ is None when no sample has a value.

- [ ] **Step 1: Failing tests:**
  - **Fully measured.** An edge measured at 20% everywhere gives `(20.0, False)`.
  - **Measured beats the sign.** An edge measured at 20% on a red-signed piece gives `(20.0, False)`.
  - **Unmeasured, terrain model gentler than the sign.** The terrain model says 15% and the sign is intermediate: `(25.1, True)`.
  - **Unmeasured, terrain model steeper.** The terrain model says 32% and the sign is easy: `(32.0, True)`.
  - **No terrain model, no sign.** `(None, True)`.
  - **Overlap floor.** An edge whose spans hold an easy piece and an advanced piece, unmeasured with the terrain model at 10%: `(40.1, True)`.
  - **Half measured.** Measured at 10% on the first half and unmeasured (terrain model 30%, easy) on the second half: est True and typ 30.0.
  - `dem_steepness` on a synthetic plane rising 1 m per 5 m east gives 20.0 ± 0.1.
  - **Speed model.**
    - 40 descents at grade ~10 (8 m/s) and 40 at ~30 (12 m/s) give `speed(10) == 8` and `speed(30) == 12`.
    - A bin with 3 descents borrows from its neighbour.
    - Fewer than 20 descents in all → 6.0.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the tests again. Expected: PASS.
- [ ] **Step 5:** Commit: "Edge grades: measured where phones cover a stretch, else the stricter of sign and terrain model".

### Task 6: routes.json format 2 and the tiles pipeline

**Files:**
- Modify:
  - `tools/routes.py`: replace the descent-edge graph. Keep `_read_lifts`, `_read_descents`, `typical_grade`, `_metres_to`, `_simplify` (now 3 m), `_round`.
  - `tools/build_tiles.py`: the routes stage passes `runs`, `work/'surface'/'run_profiles.json'` if present, and `None if args.no_dem else dem_heights`. It logs `routes.json: <bytes> (<gz bytes> gzipped)`.
- Test: `tests/test_routes.py` (rewrite for format 2), `tests/test_build_tiles.py`

**Interfaces:**
- Consumes: Tasks 1, 3, 4 and 5.
- Produces:
  ```python
  def build_routes(points_csv: Path, descents_json: Path, lifts_geojson: Path, runs_geojson: Path,
                   profiles_json: Path | None, out: Path, heights: Heights | None = None) -> Path
  ```
  - It writes format 2 per Global Constraints.
  - `runs` holds one entry per run group, `[label, grade]`, then one per lift, `[name, null]`.
  - Group passes are counted from the descents before sizes are compared, and so before `build_network`.
  - A terrain-model call that raises is caught per batch. The affected samples fall back to sign floors, and a warning gives the count.

- [ ] **Step 1: Failing tests:**
  - `test_format_2_shape`:
    - `format == 2`;
    - every edge has 8 fields, with `from`/`to` in range and an int time;
    - geoms are rounded to 5 decimals.
  - `test_ski_edge_time_from_speed_model`: a 600 m edge at a measured 20%, with descents whose speed at 20% is 10 m/s, takes 60 s.
  - `test_runs_table_labels_and_lifts`: a ski edge's run entry is `['18 · Märchenwald', 1]`; a lift edge's entry is `[liftname, None]`; walk edges have run −1.
  - `test_lift_end_beyond_join_reached_by_walk`: a lift top 50 m from a run start gives a walk edge both ways, at 50 s.
  - `test_unrecorded_resort_routes_blue_on_estimates`: no descents, a gentle easy run (terrain model 12%) gives a ski edge with typ 12.0, est 1, and time at 6 m/s.
  - `test_dem_failure_falls_back_to_signs`: `heights` raises, and the build still writes the file with typ = sign floors and est 1.
  - In `tests/test_build_tiles.py`, `test_build_publishes_routes` still passes, with the fake routes builder updated to the new signature.
- [ ] **Step 2:** Run `python -m pytest -q tests/test_routes.py tests/test_build_tiles.py`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the full Python suite. Expected: PASS.
- [ ] **Step 5:** Commit: "Routes: format 2 on the official run network".

### Task 7: Frontend router reads format 2; steps by run

**Files:**
- Modify: `frontend/src/route/graph.ts`
- Test: `frontend/src/route/graph.test.ts`

**Interfaces:**
- Produces:
  - Each `RouteGraph` edge gains `est: boolean`, `run: number` (−1 when none) and `len: number` (metres, from `cum`).
  - `RouteGraph` gains `runs: {label: string | null; grade: number | null}[]`. In format 1 it is empty, and `name` comes from `e[7]` as today.
  - `Step` gains:
    - `est: boolean`;
    - `run: number`;
    - `runGrade: number | null`, the signed grade, so the UI can label unnamed runs.

    `name` is the run label (or the lift name).
  - `RouteResult` ok gains `steepestEst: boolean`.
  - Consecutive ski pieces with the same `run` (≥ 0) merge into one step:
    - its time is the sum;
    - its grade is the length-weighted 80th percentile of the pieces' grades;
    - est if any piece is est;
    - its coords are concatenated.
  - Format 1 keeps today's behaviour (edge `grade = e[9] ?? e[4]`, est false, run −1, no merging).

- [ ] **Step 1: Failing tests** (a format-2 fixture built like `build()` with a `runs` table):
  - `parses format 2 and rejects format 3`.
  - `merges consecutive stretches of one run into a step`: two ski edges of run 0 and then one of run 1 give two steps named after the labels.
  - `merged step grade is the 80th percentile by length`: 900 m at 10% plus 100 m at 30% gives 10; 700 m at 10% plus 300 m at 30% gives 30.
  - `estimated stretches mark the step and the summary`.
  - `blue excludes an estimated stretch over 25`.
  - `format 1 still routes` (the existing suite stays green).
- [ ] **Step 2:** `npx vitest run src/route/graph.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run vitest and tsc. Expected: PASS.
- [ ] **Step 5:** Commit: "Router: read the run network, one step per run".

### Task 8: Route sheet shows run names, "≈" and the estimate note

**Files:**
- Modify: `frontend/src/components/RouteSheet.tsx`, `frontend/src/i18n.tsx`
- Test: `frontend/src/components/RouteSheet.test.tsx`

**Interfaces:**
- Consumes: Task 7's `Step` and `RouteResult`.

- [ ] **Step 1: Failing tests:**
  - A ski step named "18 · Märchenwald" shows that name.
  - An unnamed ski step with `runGrade` 0 shows `route.unnamed0`.
  - An est step shows "≈22%".
  - Any est step adds the `route.estimated` note under the steps; with none, there is no note.
  - The summary's steepest shows "≈" when `steepestEst`.
- [ ] **Step 2:** Run the RouteSheet tests. Expected: FAIL.
- [ ] **Step 3:** Implement, and add or change the copy:
  - `route.unnamed0`, `route.unnamed1`, `route.unnamed2`:
    - hu: "Névtelen kék pálya", "Névtelen piros pálya", "Névtelen fekete pálya";
    - en: "Unnamed blue run", "Unnamed red run", "Unnamed black run".
  - `route.estimated`:
    - hu: "≈ becsült érték: a terepmodell és a kitáblázott nehézség alapján";
    - en: "≈ estimated from the terrain model and the signed grade".
  - `route.startOff`:
    - hu: "A kiindulás több mint 300 m-re van minden pályától és felvonótól";
    - en: "The start is more than 300 m from any run or lift".
  - `route.endOff`: likewise, for the end.
  - `route.none`:
    - hu: "Nincs út innen oda";
    - en: "No way from here to there".
- [ ] **Step 4:** Run vitest, tsc and build. Expected: PASS.
- [ ] **Step 5:** Commit: "Route sheet: run names, estimated grades marked".

### Task 9: End-to-end check, budgets, handover

**Files:**
- Modify: `frontend/e2e/smoke.mjs` (route step names), `docs/superpowers/specs/2026-12-07-run-network-routing-design.md` (any measured numbers)
- Test: the smoke run

- [ ] **Step 1:** Build a local site with the new pipeline:
  ```
  python -m tools.build_tiles --local <scratch>/site-net --skip-basemap --work <scratch>/build-net
  ```
  This needs the terrain model, so leave `--no-dem` off; if the network blocks it, run with `--no-dem` and say so. Record from the log:
  - routes.json bytes, gzipped;
  - node and edge counts;
  - the share of ski edges that are estimated.

  Expected: ≤ 1.5 MB gzipped. If over, stop and report: the per-area split is a builder decision to bring back.
- [ ] **Step 2:** Run the opt-in timing test (`ROUTE_TIMING=1` per graph.test.ts) on the new routes.json. Expected: < 50 ms for the largest component's worst-case probe.
- [ ] **Step 3: Smoke.** At Kaprun, a route from a lift top to a valley lift bottom has at least one ski step whose name is a run label (not "Lesiklás"/"Ski"), and two consecutive ski steps never share a name.
- [ ] **Step 4:** Run the smoke. Expected: PASS (the pre-existing locate failure noted).
- [ ] **Step 5:** Commit: "Run network routing: e2e and measured budgets".
