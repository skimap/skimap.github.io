# Offline: sun data, and resorts with dashed slopes

Status: decisions noted 2026-12-22 for the next session. Owner request: "I need offline caching for sun data and saving of
openskimap based dashed resorts too."

## Today
- Only the 35 resorts of `map_data.json` can be saved. The other European areas (3116 in the index), Hochkar with its uploaded
  tracks included, have no Save.
- Saving one of the 35 keeps its sun data (`sun.bin`). The sun data of all other areas (`sun-eu.bin`) is never saved.
- The dashed slopes (`europe.pmtiles`) are not in the saved archives (`ARCHIVES` in `tools/offline_index.py`), so they are
  missing offline even inside a saved resort.
- Route files for European areas are already saved when they meet a saved area.

## Decisions
1. **Every area can be saved**, with the same Save button, list, size, update and delete as today. The key is the
   OpenSkiMap area id. Existing saves of the 35 keep working.
2. **What a save holds:** dashed slopes with their names (once the `names` layer exists), sun data, route file, and
   the background map and terrain shading as far as they exist there. Where phone tracks exist: also segments and tracks.
3. **The 35 get the dashed slopes too**, on their next update.
4. **Tile list:** `offline.json` lists every tile of 35 resorts; for 3116 that gets too big. The build writes a small index
   (id, box, size) and the app works out the tiles of a box itself from the archive's directory.
5. **Sun data is also kept without saving:** looking at a resort's sun view keeps its block, for the last 10 resorts.
6. **What works offline:** sun and shade for any day and time, since they come from the terrain and not from the weather. Clouds,
   temperature and snowfall come from the last forecast seen; the app shows how old it is, and leaves it out after 3 days.
7. **Sizes** are shown before saving, as now. An area without sun data yet says so and gets it with the next update.
8. **No data wasted:** an update fetches only what changed. This needs S4 of the build speed notes, or the route files
   change every night.

The change of `tools/offline_index.py` happens once, here. Segmenting task 0 changes only the run and lift lists.

## Tasks
1. Build: the index for all areas, and `europe` as a saved archive.
2. App: save, update and delete by area id, with sun data from `sun-eu.bin`.
3. App: keep the last 10 viewed sun blocks, and the age of the forecast.

Test on the phone width with the network off: save Hochkar and one area without any tracks, go offline, reload, then
check slopes, sun view, search and a route.
