# Sun and shade: where to ski for snow and light

## Intent

Help a skier choose where to ski from the sun. That covers two things:

- **Light.** In sun you see the bumps. In shade, or under thick cloud, the light is flat.
- **Snow.** Sun softens snow. Shade keeps it hard, icy, or cold and powdery.

The owner wants features like this to make the project stand out. They asked that trees count as well as mountains.

## Approved look

The owner approved the interactive mockup on 2026-12-09: https://claude.ai/artifact/Ww3NSuyQp9s66kKW8jt5as (light colours gold #f2a93b sun, #e8c98c dim, #9aa4b2 flat, #2f5fa8 shade; time slider with Now and a day row; run card with a 10 min day strip, a time marker and hint lines). Copy and layout in the build follow it.

## Goals

- A third map mode, **Sun**, next to Steepness and Heat map.
  - Runs are coloured by **light** at a chosen time: sun (warm gold) or shade (cool blue).
  - Shade counts both terrain and trees.
- A **time slider**: today from 08:00 to 17:00, defaulting to now (or 08:00 outside those hours). A day switch offers tomorrow and the next few days.
- **Tapping a run** in Sun mode opens a card with that run's day as a sun/shade strip, plus plain-language hints for light and snow.
- **Online**, an hourly forecast (cloud cover, temperature) for the resort sharpens the hints. It also shows a weather line on the map ("☁ 80% · −4 °C · flat light likely").
- **Offline**, a saved forecast is used while it is under 6 hours old. After that the mode works from geometry alone and says so.

## Non-goals

- Live tracking, and any background feature.
- Avalanche or snow-safety advice. Hints are about comfort and visibility, never safety.
- Sun on lifts, huts or the open slopes between runs: only runs are coloured.
- Routing that prefers sun. It could come later.
- A forecast per run. The forecast is one point per resort.

## Anti-goals (a failure even if it works)

- The map says "sunny" with confidence while it is overcast. When the forecast says thick cloud, the map and the card must show flat light, and the gold must be muted.
- The snow hints read as certain. They are estimates, worded as "probably" or "likely".
- The slider is slow or drains the battery.
- A big extra download. The sun data per resort must stay small and be included in "save area for offline".

## Approaches (chosen: 3)

1. **The phone computes it live.** For each run point, trace towards the sun across the elevation tiles and a tree-height layer. Works for any time, but the maths is heavy on every slider move, which is slow and drains the battery.
2. **Precomputed sun hours.** The pipeline stores sun/shade per run segment for a grid of dates and times. The phone only looks values up, but the grid is coarse, the files are big, and every change needs a rebuild.
3. **Precomputed skyline, sun maths on the phone (chosen).**
   - For each sample point along the runs, the pipeline stores the horizon elevation angle in 64 compass directions, covering terrain and trees.
   - The phone computes the sun's position (azimuth and elevation) for any minute and compares it with the skyline in that direction.
   - It is exact for any date and minute, the slider is instant, it works offline, and it is cheap on battery.
   - The owner chose this.

Forecast: the owner chose geometry plus the forecast, with geometry alone when offline.

## What was decided

- **Colour by light.** The owner picked this. Snow condition goes in the card and in small labels, not in the run colour.
- **Forecast source: Open-Meteo.** It is free, needs no key, and is hourly. Licence: CC-BY 4.0, credited in the map credits. The owner confirmed (2026-12-09) the site is non-commercial, so the free tier applies and the phone calls the API directly (no proxy, no key).
  - Query the resort's centre at its mid elevation.
  - Fields: hourly `temperature_2m`, `cloud_cover_low`, `cloud_cover_mid`, `cloud_cover_high`, `snowfall` and `is_day`, for 3 days, in the resort's timezone.
  - The forecast is cached per resort with its fetch time.
- **Tree heights: ETH Global Canopy Height 2020 (Lang et al.).** 10 m grid, CC-BY 4.0, credited. OSM forest areas are not required for the computation; the canopy map already says where trees are.
- **Terrain: Copernicus GLO-30.** This is the same source the hillshade already uses. It is a surface model, so it already blurs tall forest into the ground.
- **Sampling.** About every 20 m along every edge of the routing network (`routes`), which covers marked runs, ski routes and recorded descents.

## Behaviour details

**Sun or shade.** A point is in sun when the sun's elevation is above the point's skyline angle in the sun's azimuth, interpolated between the two nearest of the 64 directions. A point is in shade when the sun is below that angle or below the true horizon.

**Light state at a time.** Uses the forecast hour, when there is one.
- `sun`: geometric sun, and low+mid cloud < 50%.
- `dim`: geometric sun, and low+mid cloud 50–80%. Muted gold.
- `flat`: geometric sun, and low+mid cloud > 80%. Grey, with a "flat light" line.
- `shade`: no geometric sun. Blue, whatever the cloud.
- With no forecast, only `sun` and `shade` exist. The weather line says "No forecast: showing where the sun would be".

**Snow hints.** These are the starting rules, and the builder may tune them with a short note in the code.
- *Softening.* Sun exposure since sunrise of at least 90 min, a forecast temperature at or above −2 °C, and the run faces between SE and W. Then: "probably softening from ~HH:MM", using the time the 90 min are reached. Below −6 °C there is never a softening hint.
- *Icy in shade.* After at least 60 min of shade that follows at least 60 min of sun on the same day, and a temperature at or below 0 °C: "likely icy after HH:MM".
- *Cold powder.* Snowfall of at least 5 cm in the last 24 h, and the run mostly in shade until now: "fresh snow probably still cold and soft".
- *Slush.* Forecast temperature at or above +3 °C and sun exposure of at least 2 h: "probably slushy from ~HH:MM".
- With no forecast, the only hint is "in sun from HH:MM to HH:MM", with no snow wording.

**Card.**
- The run's name.
- A day strip from 08:00 to 17:00 in 10 min cells, in the light-state colours, with a "now" or slider marker.
- One or two hint lines.
- "Sun HH:MM–HH:MM", allowing several spans.
- Trees and terrain are not told apart in the strip.

**Map line.**
- A weather line sits above the slider: cloud, temperature, and "flat light likely" when it applies.
- When the forecast came from the offline cache, the line says how old it is ("forecast from 3 h ago").

**Phones first.** At 375–390 px:
- the slider is thumb-sized, with targets of at least 44 px;
- the card is a bottom sheet like the others;
- the colours are distinguishable with the colour-blind palette the map already uses.

## Data size and offline

- The target is at most **300 KB gzipped per resort** for the sun data. Each point is quantized: 64 horizon angles as one byte each, and the position stored compactly.
- The data is published as its own file next to `routes`, and it is part of the offline area index, so "save area" includes it.
- The forecast cache sits in local storage, keyed per resort.

## Constraints

- **Python pipeline.** Use the same build entry point (`tools/build_tiles.py`) and the same DEM reading as `build_hillshade.py`. Canopy tiles are fetched once and cached like the DEM.
- **Frontend.**
  - Sun position is a pure TypeScript function, using the NOAA solar position algorithm or similar, accurate to about 0.1°.
  - Tests use vitest with no jsdom: pure functions and `renderToStaticMarkup`.
- **Hidden until data exists.** The Sun mode is hidden until the manifest lists the sun file, the same way Heat map is.

## Calls made after the builder check (mine — owner may override)

- **How the map shows it.** In Sun mode the sun data is its own line layer, built from the sample points: consecutive samples on one edge form short pieces, each coloured by its own light state, so a run that goes in and out of shade shows that along its length. The usual run colouring is hidden in this mode; the runs underneath are drawn in neutral grey. No shared id with the tiles is needed.
- **The card's strip for a run.** Tapping a piece selects its whole edge (the run between two junctions). A 10 min cell shows the state that most of that edge's points have (ties → the sunnier state); the hint lines use the same majority.
- **What is sampled.** Only ski edges (marked runs, ski routes, recorded descents) — not lifts and not walking links. 
- **Size.** 32 compass directions (every 11.25°, interpolated) instead of 64 — the sun moves slowly across the sky, so this loses nothing visible and halves the size. Target ≤ 300 KB gzipped per resort, hard cap 500 KB; above that, the spacing grows from 20 m to 30 m for that resort.
- **Terrain and trees together.** Beyond 300 m, GLO-30 alone (it already contains forests, blurred). Within 300 m: ground approximated by GLO-30 with a 90 m minimum filter, plus ETH canopy height on top, so trees are not counted twice. Canopy within 10 m of the sample is ignored (runs are clearings).
- **Canopy source.** The builder finds a no-key download of the ETH 2020 canopy map, fetched in the tiles build and cached like the DEM. If it cannot be obtained, ship terrain-only and say "trees not included" in the info text rather than block the feature.
- **Which way a run faces** (for snow hints): the slope aspect from the DEM at each sample, so a winding run gets a hint per section; the card uses the majority of the edge.
- **Forecast request.** `timezone=auto`, `past_days=1` (for the last 24 h of snowfall), `forecast_days=3`, at the resort's centre; the mid elevation is the median DEM height of the resort's sample points and is stored with the sun data.

## Left to the builder

- The file format and how positions are encoded.
- The ray-march step size and maximum distance. A guide: terrain out to about 20 km; trees only within about 300 m, at 10 m steps.
- How to handle canopy at the point itself. Runs are clearings, so ignore canopy within about 10 m of the sample.
- The exact colours, and the weather-line wording within the copy rules above.
