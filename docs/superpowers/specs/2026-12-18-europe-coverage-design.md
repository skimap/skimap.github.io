# Europe coverage: every slope, with or without tracks

**Owner's request (2026-12-18):** include all OpenSkiMap slopes across Europe, with sun and weather and a rough estimate from the terrain model, available even where nobody uploaded a track.

**Owner's decisions:**
- Under the European slopes: **terrain shading only**. Add hillshade plus the coarse background map; full basemap detail stays at the resorts with tracks.
- Estimates are marked **≈**. Phone tracks stay the measure wherever they exist (see the phone-tracks-core principle). The estimate is the fallback, never shown as measured.

## What exists (done, commit bfb12df)

`tools/europe.py` handles 55,446 operating downhill runs in the box W −25, S 34, E 45, N 72. It uses the heights that OpenSkiData carries: they are terrain-model heights, within 1.1 m median of GLO-30 on a 37,799-point sample.

Each run is cut into pieces of about 100 m. A piece's grade is |Δh| / length. A run's avg is the mean piece grade, its max is the steepest piece, and its drop is the highest height minus the lowest.

Outputs, published as manifest keys `europe` and `areas`:
- `europe.pmtiles`:
  - layer `eu_runs`, z9–14: id, name, diff, area, avg, max, len, drop.
  - layer `eu_pieces`, z12–14: id, g.
- `areas.json`: `{"areas":[{id,name,lon,lat,elev,country}]}`, the 3,104 ski areas that have runs.

## Still to build

1. **Map layer:**
   - Estimated runs drawn in piste colours by grade, visibly different from measured slopes (dashed), under the measured layers.
   - A tap opens a sheet: run name, ≈ average, ≈ steepest, length, drop, official difficulty, and "Estimated from the terrain model. No tracks here yet."
   - Shown in the piste layer only.
2. **Weather and sun everywhere:**
   - `sun-eu.bin` uses the existing sun.bin format and lists **every** ski area in its directory. The forecast needs only the area's point and height, so weather works for all of them at once.
   - Sun blocks are computed a batch per build and cached in the bucket, so the set fills in over a few nights. An area with no block yet shows weather and "Sun data for this area is coming soon".
   - The app prefers the track resorts' `sun` file within 40 km, otherwise the nearest European area within 15 km.
3. **Hillshade:** terrarium tiles at zooms 8–10 covering every run (the map stretches them above that), drawn under the track resorts' finer hillshade. *Changed while building:* a single archive measured ~640 MB and over an hour to rebuild whenever an area appeared, so each tile is stored once in the bucket (`europe/hillshade/v1/{z}/{x}/{y}.png`, 2,790 tiles, ~240 MB), rendered lowest zoom first within a nightly time budget, and the manifest key `euhillshade` names the tile template.

## Non-goals

- Offline packs for European areas.
- Routing on European runs.
- A detailed basemap beyond the track resorts.
- Reporting estimates: no tracks, nothing to report.
