# Segment surfaces: steepness from pooled phone passes

Date: 2026-12-06. Status: approved by the owner on 2026-12-06. This is project 2 of 4: vector map live, segment surfaces, offline packages, then route planning and sharing.
Mockups (real data, Kaprun Alpincenterpiste): https://claude.ai/artifact/9p6WNUkFDahCBzkEQXfGc5

## Intent

siterkep.hu shows how steep ski runs really are, measured by ordinary phones on real descents. The owner put it as: "the whole soul of this project is based on phone tracks".

Today every descent is drawn as its own line, and tapping one in the vector demo opens a card of that one descent's numbers. The owner finds that card ugly. More to the point, a single pass says little: phone heights move in 2.7 m steps and one file can be hundreds of metres off.

The owner has long wanted "a more 2d segment version". In their words:

> "A segment's width follows the width of the slope. Points around other points across multiple runs would get placed in there and if you were to graph those points based on their elevation you would get interpolation of height between the points. I want that shown on the segment. And because it now has to have not just length but width too it is considered 2d."

So the map moves from lines per descent to **areas of slope**:

- Every pass that crosses an area is pooled.
- A height surface is fitted through the pooled points.
- Steepness, contours and sideways tilt are read off that surface.
- The area is cut into segments that each tell you something.

## Goals

1. **A smooth slope surface built from phone passes.** Each pass's height is corrected before pooling, and the surface covers wherever people actually skied. Its width comes from the spread of the passes, not from a piste polygon.
2. **The surface drawn on the map when zoomed in:**
   - a colour wash of steepness in the direction people ski, using the 8 European shades already on the site
   - contour lines every 5 m, heavier every 25 m
   - white bars where one segment ends and the next begins

   The look is "fleshed out and streamlined": smooth, full ribbons with clean edges. This was approved on the mockups after a first, ragged version was rejected.
3. **Segments cut at junctions and where the character changes.** A new segment starts where steepness or tilt shifts noticeably and stays shifted.
4. **Tapping a segment on a phone opens a bottom sheet with exactly three things:**
   - Average and steepest steepness.
   - Official vs measured: the signed colour, the measured colour, and a verdict ("As signed", "Steeper than signed", "Gentler than signed").
   - Tilt (cross-slope, *keresztlejtés*): "Tilts 17% to the right", with a small cross-section drawing and how much lower one edge sits.

   One faint line underneath gives the number of passes the segment is built from. On the map, the tapped segment is outlined, the rest of the slope dims, and an arrow shows the side the slope falls toward.
5. **Phone first.** It must work at 375 px wide: a bottom sheet rather than floating cards, touch targets of 44 px or more, and the map kept visible.

## Non-goals

- **The terrain model does not replace phone data.** The Copernicus terrain model is only a helper where phone data is unreliable (see "Where the terrain model helps").
- **No per-descent stat card.** The descent line view stays for zoomed-out viewing, but the tap panel is per segment.
- **No 3D view and no shaded-relief rendering of the surface.**
- **OpenSkiData is not the skeleton.** Official runs are used only to look up the signed colour.
- **Out of scope here:** the official-vs-measured page and resort pages. The owner likes both and they come later; per-segment results will feed them.

## Anti-goals

These would make the work a failure even if it technically runs.

- **A ragged, noisy look:** speckles, holes, jagged 3 m blocks, wobbly contours. The first mockup looked like that and was rejected outright.
- **The terrain model silently overriding what phones measured.**
- **False precision.** A tilt under about 3% is reported as "level". Stretches covered by only one or two passes are shown as uncertain (faded and striped), not as confident colour.
- **A desktop layout squeezed onto a phone.**

## Constraints and facts

- **Data.** 146 GPX files and about 3,200 descents.
  - Sources are mostly SkiTracks phone exports (71 files) and gpx.py imports (63), plus a few Samsung and gpx.studio files.
  - Points come about every 14 m (90% within 24 m).
  - Elevation moves in about 2.7 m steps, and 7% of steps are zero.
- **Pass counts.** A typical official run has 3 passes, a busy one 9 or more. 285 runs have at least 5 passes, and 226 have at least 5 full passes.
- **Spread.** Across those runs, passes spread over a band about 38 m wide at the median (28–50 m).
- **Height errors are the main problem.**
  - Across runs, a pass's median offset from the others is 0.5 m. But 1 in 10 passes is off by 14 m or more.
  - Whole files can be badly off. In the Kitzsteinhorn glacier area, the file `2019_04_06_07_44_44.gpx` is about 925 m too low and `2021_12_19_08_14_09.gpx` about 280–360 m too high.
  - The error drifts within a file, so one constant per pass is not enough.
  - After correction (below), passes agree within 1.4 m at the median (p90 8 m). In that area, 42 of 142 passes still disagreed by more than 4 m and had to be left out.
- **Hosting is static:** GitHub Pages for the site, Backblaze B2 for tiles, with PMTiles supported. There is no server-side computation; everything is precomputed in the build pipeline (`ski_renderer` in Rust, `merge.py`).
- **Map.** The site is React with react-leaflet today. The vector demo (MapLibre GL 5.24.1 with PMTiles) is what the owner liked ("I like the vectors now"). **Decided by the owner:** moving the live site to MapLibre is its own release and comes first. It includes the self-hosted OpenStreetMap winter basemap (Protomaps extracts plus Copernicus hillshading) and the "you are here" dot. This design builds on that release and does not repeat it.
- **Pipeline runs on GitHub Actions (owner's answer).**
  - The GPX archive is in the repo (`tracks/`, about 1,590 files, 220 MB), so CI can rebuild from scratch.
  - A tiles workflow runs on pushes that change `tracks/`, and on demand. It builds `ski_renderer` (with a cargo cache), runs the new surface stage on Ubuntu, packs PMTiles and uploads them to B2.
  - B2 keys are stored as repository secrets.
  - The existing Pages deploy (`merge.py --html-only`) stays as it is, and the site points to the newest tile version.
- **Colours** are the European steepness classes already used everywhere: limits 10, 18, 25, 30, 35, 40 and 50%, with blue, red and black groups.
- **Languages:** the UI is Hungarian and English (`frontend/src/i18n.tsx`), so every new string needs both.
- **Licences:** OpenSkiData is ODbL and the site is GPL-3. Attribution is already in place for lifts.
- **Prior art in the repo:**
  - `identify_tracks.py` tried to match whole tracks to reference slopes with a random-forest classifier.
  - `dense_ref_points.py` and `ref_points_from_gpx.py` built reference points.

  Both work per track. This design works per area of slope instead.

## Approaches considered

All three start by correcting each pass's height.

**A. Network first, then surfaces.**

- How: cluster the passes into a piste network of centre lines and junctions, cut it into segments, then fit a surface inside each segment in "down × across" coordinates.
- Strength: cross-slope is natural and segments are clean objects.
- Weakness: building the network is the hardest part and fails in wide bowls, merges and off-piste wander.

**B. Surface first, then segments.** *Picked.*

- How: pool all corrected points onto a fine grid per resort and fit heights wherever points are dense enough. Each cell also gets the direction people skied through it, and contours come straight from the surface. Segments come last, by cutting the covered area at junctions and changes in character.
- Strength: the wash and contours are robust wherever there is data, and junctions emerge from where flows meet.
- Weakness: segment edges come from cutting, so they are less tidy than A's.

**C. OpenSkiData as the skeleton.**

- How: use official piste lines and junctions; phone points only fill in surfaces.
- Strength: quickest.
- Weakness: it loses tracks off mapped pistes and lets the official map decide the shape, which works against phone tracks being the core.

**Why B:** what people look at, the wash and contours, depends only on phone data and is the most robust part. Segment cutting is a separate step that can improve later without redoing the surface.

## The design

### 1. Correct each pass's height

For every pass, compare each of its points with the median height of other passes' points within 15 m. Fit a correction of the form offset + slow drift along the pass:

- a robust line in distance along the pass
- drift capped at 5 cm per metre
- passes shorter than 150 m in the area get the offset only

Iterate about 8 times, damped (0.8 of each step). Keep the median correction across passes at zero, so the majority sets the absolute level.

A pass whose leftover disagreement is still over 4 m (median of its points) is marked **unreliable**. Its heights stay out of the surface and its points are not counted as passes, but its positions and travel directions still count. They mark where people skied (coverage) and which way (the direction field). *My call:* a phone's position is far more trustworthy than its height.

*Prototype result:* corrections of up to 925 m were found and removed. Leftover disagreement was 1.4 m at the median.

### 2. Fit the surface

- **Grid.** One grid per resort, 3 m cells, in a local metric projection.
- **Height and slope per cell.** A Gaussian-weighted local plane fit to the corrected points: σ 11 m, radius 26 m, at least 8 points. A cell counts as covered if a point lies within 14 m. The plane gives height and the full slope vector.
- **Direction skied.** The weighted mean of the travel directions of the points around the cell, each point's direction taken from its neighbours in the same pass.
  - If those directions disagree (resultant under 0.55 of the weight), the cell is a crossing or a flat, not one slope, and gets no wash.
  - Cells skied uphill (steepness in the travel direction below -2%) are dropped. Those are lift tracks or climbs.
- **Steepness down the piste** = the slope's component along the direction skied.
- **Tilt** = its component across, with the sign giving the side the ground falls toward.
- **Passes per cell** = the number of distinct passes within 20 m. Under 3 counts as thin data.

### 3. Make it streamlined

These steps are what turned the rejected look into the approved one.

- **Coverage shape:**
  1. morphological closing (radius 3 cells), then opening (radius 2)
  2. fill holes
  3. drop pieces under 120 cells (about 1,000 m²)
  4. blur the edge (σ 1.6 cells) and draw it at the 0.5 level
- **Steepness for the wash:** smoothed over valid cells with σ 3 cells (about 9 m), then classified into the 8 shades per output pixel, so class boundaries are smooth curves.
- **Height for the contours:** smoothed with σ 3 cells. Contours are drawn only well inside the ribbon (edge level above 0.62), with corner-cutting smoothing, antialiased.
- **Thin data:** faded colour with white diagonal stripes.

### 4. Cut segments

- **Where to cut.** At junctions, and where the character changes: average steepness or tilt moves more than 6 points from the segment's running mean, and the change lasts at least 40 m. Segments are at least 120 m long, and a short tail folds into its neighbour.
- **Prototype.** On the 1 km Alpincenterpiste this gave 6 segments, which looked right on the mockups. The prototype ordered cells along the official centre line only for convenience; the real build must not depend on OpenSkiData for this (see "Left to the builder").
- **Numbers per segment:**
  - **Average** = mean steepness down the piste over the segment's cells.
  - **Steepest** = 92nd percentile of the same. *My call:* robust to a few bad cells.
  - **Tilt** = median of the cells' tilt. Shown as "level" under 3%. The sentence gives the edge drop as tilt × segment width, rounded ("the right edge sits about 8 m lower").
  - **Measured grade** = the European grade of the steepest value: blue to 25%, red to 40%, black above. *My call:* official grading also goes by the steepest part.
  - **Official grade** = the grade of the OpenSkiData run the segment overlaps most. No overlap means the sheet shows "Not on a marked piste" in place of item 3.
  - **Verdict per segment.** An official grade sets a ceiling for the whole run, so a gentle run-out on a red run is not "wrong". *My call:*
    - **"Steeper than signed"** when the segment's measured grade is above the run's signed grade, with the number of grades.
    - **"Within its grade"** otherwise.
    - **"Gentler than signed"** is a whole-run verdict only: the run's steepest segment is below its signed grade. It belongs on the later comparison page, not in the segment sheet.
  - **Run name and "Segment 3 of 6":** taken from the same overlapping official run, with segments numbered from the top along it. This is a lookup only; it never shapes the surface or the cuts. With no official run, the sheet shows the length only.
  - **Passes** = the number of distinct reliable passes within 6 m of the segment's cells.
- **Thin data.** *My call:*
  - A surface is drawn only where at least 3 reliable passes meet, or 1–2 passes as faded stripes inside a segment that is otherwise well covered.
  - A segment where most cells are thin is still tappable. Its numbers carry a "Rough: few passes" label and its tilt is not shown.
  - Wherever there is no surface, the descent lines stay visible when zoomed in, so no part of the map goes empty.

### 5. On the map

- **Zoomed out:** the descent lines as in the vector demo.
- **Zoomed in** (about 0.6–1.7 m per screen pixel on a phone; exact zoom left to the builder):
  - the wash as image tiles
  - contours, segment breaks and segment shapes, with their numbers, as vector tiles on top

  All of it goes in PMTiles on B2, like the demo.
- **Background:** a light winter basemap. MapTiler Winter when a key is set, otherwise the current basemap.
- **Tapping a segment** dims everything else, outlines the segment (dark edge, white inner line) and draws the tilt arrow from its middle toward the falling side.

### 6. The bottom sheet (phone first)

- **Nothing tapped:** a slim sheet with the steepness legend (8 shades with limits, blue/red/black groups), "Height every 5 m" and "Only 1–2 passes" keys, and a "Tap a segment for its numbers" hint above it.
- **Segment tapped,** top to bottom:
  1. Run name (from OpenSkiData where known, otherwise none), "Segment 3 of 6 · 180 m long", and a close button.
  2. Two tiles: **Average** and **Steepest**, each a big number with a swatch of its shade.
  3. **Signed → Measured** as two coloured circles, with the verdict beside them in words.
  4. **Tilt:** a cross-section glyph (L and R edges, the lower side drawn lower), "Tilts 17% to the right", and "Looking downhill, the right edge sits about 8 m lower than the left."
  5. "Built from 23 phone passes" in small muted text.
- **Behaviour:** swipe down or close to dismiss. A back button returns to the whole map. All strings are in Hungarian and English. Text is at least 13 px, and targets are at least 44 px.

### 7. Where the terrain model helps

Phone data wins wherever it exists. The terrain model (Copernicus GLO-30) is used only:

- **(a) In the first version:** fill gaps in the colour where a segment is covered by passes (positions) but no reliable heights, drawn visibly differently. *My call:* the same faded stripes as thin data.
- **(b) Tested in the first version, kept only if it passes the stability test:** use the terrain model as an absolute height reference for an unreliable pass, so its shape can be checked and kept rather than thrown away. In the glacier area 30% of passes were dropped, which is a lot of phone data to lose.

The Copernicus GLO-30 tiles for the resorts become a pipeline input, downloaded once and cached like the lift file.

## Success looks like

- On a 375 px phone, tapping any segment of a well-ridden run shows the sheet with the three items, and the map still shows the segment.
- The zoomed-in map has the approved look: smooth ribbons, smooth antialiased contours, no specks or holes.
- **Numbers are stable.** Dropping any one pass changes a segment's average by under 2 points. A tilt of 5% or more is reported consistently.
- The whole-run verdict (from each run's steepest segment) agrees for most runs with the earlier whole-run check, where 75% of 929 runs measured as signed.
- Pushing new GPX files to `main` rebuilds and uploads the affected resorts in GitHub Actions, with no hand work.

## Inputs the new stage needs

`ski_renderer --export-geojson` writes 2D coordinates, and heights only in profiles sampled every 20 m. The new stage needs every point's height and time, with its descent ID and lift/descent class. Either extend the export or read the GPX files directly, reusing the renderer's descent split. Builder's choice.

## Left to the builder

- **How to find junctions and order cells into segments without OpenSkiData.** For example: flow lines traced through the direction field, or a skeleton of the coverage shape with branch points as junctions. This is the least-proven part, so prototype it on several resorts first.
- **Language and placement of the new pipeline stage.** *My call to start:* a Python stage (numpy/scipy) after `ski_renderer --export-geojson`, run in the GitHub Actions tiles workflow. It took about 15 s for one area in the prototype. Port it to Rust only if a full run gets too slow for CI. The tile tools (tippecanoe, pmtiles) install on Ubuntu runners.
- **Tiling:** zoom levels, tile format of the wash (PNG or WebP), and vector layer schema.
- **Tuning thresholds on more terrain:** grid size, σ values, the 4 m reliability cut, the 6-point and 40 m change rule, and the 0.55 direction-agreement cut. They were tuned on one glacier run only; check SkiWelt, Saalbach and a run with only 3–5 passes.
- **Testing:** golden numbers for a few segments, and the drop-one-pass stability test above.
- **Sheet details:** animation, how far it slides up, and the exact Hungarian wording.
- **The MapLibre migration itself:** layer switching, legend, share links and language switch carried over from the Leaflet version.

## Keep for later projects

Route planning (project 4) will use the segments as its roads. *My call:* so that routing doesn't have to redo this stage, each segment also stores:
- the junctions at its two ends
- the direction skied
- the median time real passes took to ski it

## Prototype artefacts (throwaway)

- **Scripts** in the session scratchpad: `seg/surface.py` builds the surface and segments, and `seg/render2.py` does the approved rendering.
- **Mockup canvas:** see the link at the top.

None of this is product code.
