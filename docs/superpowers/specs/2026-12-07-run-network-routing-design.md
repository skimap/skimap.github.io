# Routing on the run network — design

2026-12-07. Owner-approved choices are marked *(owner)*; my calls are marked *(my call)*.

## Intent

Routing today (project 4) only knows whole recorded descents. Each one is one edge from a lift top
to a lift bottom (tools/routes.py). A route cannot ski the top half of one recording and finish on
another, and a run nobody recorded end to end does not exist for the router. Ski steps carry no
run name.

The owner wants:

- **Real ways from A to B**, including ones nobody recorded end to end.
- **Run names that are right at junctions.** At Kreischberg, where runs 18 and 5 meet, 5 wins
  today, though 18 is the bigger, main slope.

The site's premise is unchanged: phone tracks are the primary source of steepness. A terrain
model only fills in where no phone has measured.

## Goals

1. Route over the official network of marked runs, ski routes and lifts *(owner: option A)*, cut
   at every junction and lift station, so a route can switch runs wherever they meet.
   - "Marked runs and ski routes" means OpenSkiData pieces whose `uses` include "downhill", as
     fetched today; that includes backcountry-groomed ski routes.
   - Nordic and skitour pieces stay out *(my call)*.
   - The network is one graph across all resorts; `area` only groups pieces into runs. The speed
     budget is measured on the largest connected component *(my call)*.
2. Give every network stretch a steepness and a time:
   - measured from phones where the terrain model built from tracks covers it;
   - estimated elsewhere, as the stricter of the signed grade and the 30 m terrain model, and
     shown as estimated *(owner: option 3)*.
3. Name runs consistently:
   - pieces of one official run are joined into one run;
   - where runs overlap, the bigger run wins *(owner agreed: 18 over 5)*;
   - route steps are named by run ("18 → 5 → Riegleralm"), with consecutive stretches of one run
     merged into one step.
4. Apply the same run grouping and the bigger-run rule to segment naming on the map. The segment
   card's "Segment k of n" then counts per run, not per OpenStreetMap piece.

## Non-goals

- Off-piste or unmarked lines, even popular ones *(owner: rejected option b)*.
- Any terrain the model calls skiable *(owner: rejected option c)*.
- Opening hours, live piste or lift status (closed runs), and avalanche information.
- Skinning or walking uphill beyond the short walks that exist today (≤ 150 m between nearby
  nodes).
- Per-user preferences beyond the existing modes (fastest / blue / red, no lifts).

## Anti-goals (failure even if it "works")

- Blue mode sends someone down an **unmeasured** stretch that the sign or the terrain model calls
  steeper than blue.
- Where phones have measured a stretch, the measurement decides, even against the sign.
  - Example: a red-signed stretch measured at a typical 20% is allowed in blue mode, and the step
    shows the measured figure.
  - This follows the site's premise and the owner's approval of typical measured steepness for
    blue and red *(my call, flagged for the owner)*.
- An estimated figure is shown as if phones had measured it.
- The terrain model overrides phone measurements where phones have measured.
- Phones download a much bigger route file, or the router feels slow on an old phone.

## Constraints

- **Data.** OpenSkiData `runs.geojson` and `lifts.geojson` (OpenStreetMap, ODbL), fetched by
  tools/fetch_runs.py and tools/fetch_lifts.py.
  - Today fetch_runs keeps: id, name, ref, difficulty, and 2D LineString geometry. It drops runs
    that are not "operating" or not downhill.
  - Probe on the current file:
    - 7,085 runs; 5,199 named, 4,006 with a number, 1,395 with neither;
    - 94% of run ends lie within 5 m of another run or a lift end, 97% within 30 m.
- **Terrain model.** `dem_heights(lon, lat)` in tools/build_hillshade.py gives Copernicus GLO-30
  heights. It needs the network; `--no-dem` turns it off.
- **Pipeline order** (tools/build_tiles.py): vectors → surface → routes → basemap. The surface
  stage holds each area's grids only while it processes that area.
- **Size.** routes.json is downloaded whole and stored whole in offline packs (offline_index
  JSON_FILES).
  - Budget: ≤ 1.5 MB gzipped for all resorts, measured in the build log.
  - If the network exceeds it, split the file per area (manifest gains per-area paths). That is a
    builder decision, made with the measured number.
  - Measured (full local build, terrain model on, 35 areas, 2026-12-07, after the final-review
    fixes): routes.json 3,307,919 bytes, 888,067 gzipped (0.89 MB, within budget; no split needed).
  - Network: 11,607 nodes and 35,068 edges (1,569 lift, 20,643 ski, 12,856 walk); 6,001 runs,
    22,212 geometries. 13,377 of the 20,643 ski edges (64.8%) are estimated.
  - Connectivity: of the nodes in the 64 weakly connected parts of 20 nodes or more, 83.9% lie in
    their part's main strongly connected component (82.0% before the fixes).
- **Router speed.** Dijkstra runs on the phone (frontend/src/route/graph.ts).
  - Budget: a route across the largest connected resort in < 50 ms on a mid-range phone; the
    existing opt-in timing test is the gauge.
  - Measured (desktop Node, the opt-in test on the real file, after the final-review fixes): the
    largest strongly connected component has 757 nodes; 20 routes, all found, average 12.5 ms,
    worst 27.6 ms.
- **Grade limits.** Blue ≤ 25%, red ≤ 40%, unchanged.
- **Phones first** (375 px layouts), as everywhere.

## Approaches

1. **Build the network in the tiles pipeline** *(owner: chosen)*. Python joins runs and lifts into
   a directed graph with measured or estimated numbers per edge. It ships a new routes.json, and
   the phone's router stays a Dijkstra over edges. Heavy work happens once; the file stays compact
   and offline-friendly.
2. **Ship raw run lines and build the graph on the phone.** Less pipeline work, but a bigger
   download, seconds of work on old phones per resort, and bigger offline packs. Rejected.
3. **Cut the recordings at their crossings.** Finds new combinations of recorded lines. It does not
   cover unrecorded marked runs, so it does not meet the owner's choice A. Rejected.

## Design

### 1. Run groups (shared by routing and segment naming)

- fetch_runs keeps one more property per piece: `area`, the id of the piece's first OpenSkiData
  ski area.
- The vertex heights that OpenSkiData provides stay dropped *(my call: one terrain model,
  Copernicus, for every estimate)*.
- A **run** is the set of pieces sharing (area, ref, name), with an empty value counting as a value.
  - A piece whose ref lists several runs ("5;18") belongs to each of them.
  - Pieces with neither ref nor name are their own run each.
- **Run label:**
  - "18 · Märchenwald" when there is both a number and a name;
  - otherwise whichever exists;
  - otherwise the grade: "Unnamed blue run" (i18n).
- **Run size:** total length of its pieces. Ties go to more recorded passes, then the lower id.
  This decides "the bigger run wins".
- A run's passes: recorded descents with at least 100 m of track within 20 m of the run's lines
  (routes stage) *(my call)*.

### 2. The network (tools/routes.py, routes stage)

**Nodes**
- Every run piece end and every lift end is a node.
- A run end within 30 m of another run's line, or of a lift end, joins it: the line is split at
  the nearest point.
- Crossing lines are split at the crossing.
- Nodes closer than 10 m merge *(my call, from the probe: 97% of ends within 30 m)*.

**Overlaps**
- Where two runs' lines stay within 15 m of each other for ≥ 50 m, they are one physical stretch.
- The network keeps one edge there, named after the bigger run, with the bigger run's line as its
  geometry.
- The smaller run's name appears only where it leaves the shared stretch *(my call)*.
- A way tagged with several refs is handled the same way.

**Direction**
- Each stretch is directed downhill by terrain-model height at its ends.
- A stretch dropping less than 3 m over its length is a flat: both directions are allowed, at
  walking-flat ski speed.
- Without the terrain model (`--no-dem`), OpenStreetMap's drawing direction is used. By
  convention, runs are drawn downhill.
- **If terrain-model fetches fail during a run:**
  - the affected samples fall back to the sign floor alone (unknown where unsigned), and the build
    log warns with the count;
  - the routes stage still ships, and does not fail the build *(my call: a sign-only network beats
    no routing)*.

**Lifts**
- Lifts are bottom → top edges, as today, timed by lift type.
- Lift ends snap into the network like run ends.

**Walks**
- Walk edges between nodes ≤ 150 m apart, as today.
- No walk edge where a ski edge already joins the two nodes.

**Recorded descents**
- They no longer make edges.
- They feed the speed model and the pass counts, and, through the surface, the measured
  steepness.
- Only the router reads routes.json edges (checked: graph.ts parses it; offline packs store the
  file unread).
- Non-operating runs stay dropped at fetch time, as today.

### 3. Steepness per edge

**Measured samples** *(surface stage)*
- For each area, the surface stage samples every run piece that crosses the area's measured
  surface, every 10 m along the line.
- Each sample's value is the measured fall-line steepness (the surface `steep` grid, the same
  quantity as the segment numbers), or none where the surface does not cover the point.
- It writes these profiles to `work/surface/run_profiles.json`, keyed by piece id, for the routes
  stage.

**Estimated samples** *(routes stage)*
- Where a sample has no measurement, it takes the stricter of:
  - the terrain model's fall-line steepness at that point (heights ±15 m around it);
  - the lower bound of the signed grade: easy 0%, intermediate 25.1%, advanced 40.1%,
    expert/freeride 50.1%.
- No terrain model and no signed grade gives no value.

**Typical grade of an edge**
- The 80th percentile, by length, of its samples. This is the rule the owner approved earlier
  today, applied to samples instead of profile windows.
- **Estimated flag:** less than 80% of the edge's length is measured.
- **Floor per sample:** an estimated sample's floor is the signed grade of the piece it lies on.
  Where pieces overlap (§2), the stricter sign of the overlapping pieces applies *(my call: safety)*.
- **Run grade:** the grade shown in a run's label is the grade of its longest share of length
  *(my call)*.
- An edge with no value at all is "unknown": fastest mode may use it; blue and red may not.

### 4. Time per edge

- Speed by steepness is fitted from the recorded descents: medians of length / duration in 5%
  bins of typical grade.
- Bins with fewer than 20 descents borrow from their neighbours.
- The fit is global *(my call: per-resort fits are too thin)*.
- Lift times are unchanged.

### 5. routes.json format 2

```
{"format": 2,
 "nodes": [[lon, lat], ...],
 "runs":  [[label, grade_or_null], ...],          # grade: signed 0 blue, 1 red, 2 black
 "edges": [[from, to, kind, time_s, typ, est, run, geom], ...],
 "geoms": [[[lon, lat], ...], ...]}
```

- kind: 0 lift, 1 ski, 2 walk.
- typ: typical grade %, or null.
- est: 1 if estimated, else 0.
- run: index into runs for ski edges; lift edges carry their name in runs too, as kind 0.
- Geometry is simplified to 3 m and rounded to 5 decimals, as today.

### 6. Frontend

- `parseRoutes` reads format 1 and format 2.
  - The site deploys before the tiles run, and old builds still serve format 1 until the next run.
  - An unsupported format keeps routing hidden, as today.
- Blue and red judge edges by `typ` (format 1: the field already added today).
- **Steps:**
  - consecutive ski edges with the same run merge into one step named by the run label;
  - the step's grade is the length-weighted 80th percentile over its edges;
  - "≈" before the % when any merged edge is estimated;
  - lifts and walks as today.
- **Route summary:** "steepest" gains "≈" when the steepest step is estimated.
- **Copy:** a one-line note under the steps when any step is estimated ("≈ estimated from the
  terrain model and the signed grade"), in Hungarian and English.

### 7. Segment naming (surface stage)

- `match_segments` matches segments to run groups, not to pieces. A group's cells are the union
  over its pieces.
- Groups whose cell count is at least 80% of the best group's count are tied; the bigger run wins
  among them.
- Segment numbering ("Segment k of n") is per run group.
- segments.json and the card show the run label from §1.

## Review focus (inputs most likely to bite)

1. **Runs drawn uphill or zig-zagging**, a cat track that climbs briefly: direction by height at
   the ends only, flats both ways.
2. **Duplicate parallel ways** for one physical run (each side of a wide piste): the overlap rule
   must merge them. Otherwise the router alternates names.
3. **A lift station 40–60 m from the nearest run end**, outside the 30 m join. Walk edges must
   still connect it.
4. **Resorts with no recordings at all:**
   - every edge is estimated, and timed by the global speed model;
   - blue mode must still work from signs and the terrain model.
5. **Format mismatch during rollout:** new site with old routes.json, and an old cached site with
   new routes.json. Neither may crash; the old site hides routing.

## Left to the builder

- Line-splitting and overlap algorithms (shapely or numpy).
- Exact simplification.
- Whether run_profiles.json is one file or per area.
- The per-area file split, if the size budget demands it.
- Test fixtures.

## Rollout

1. Merge.
2. Redeploy the site (it reads both formats).
3. Run the tiles workflow (it writes format 2).
4. The first tiles run re-fetches runs with the new `area` property.
