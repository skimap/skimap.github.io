# The card of a ski area, with signs: plan

1. Map build: `build_resorts` writes the ids of each run's lines (`work/run-ids.json`); `match` adds `spots`; `name_runs` adds `runs` to the files of the recorded areas after the cached work, so that the cache stays good when only the recordings change. Tests in `test_resorts.py`, `test_status_match.py`, `test_build_tiles.py`.
2. `status/status.ts` reads both (files of older builds have neither), `resort/signs.ts` joins the reports with our runs. Tests: `signs.test.ts`.
3. `components/ResortSigns.tsx`: the tiles, the signs, what a tapped one says, the key and the sources. `ResortSheet.tsx` uses it; the note shared with other cards is now `StatusNote.tsx`. Tests: `ResortSigns.dom.test.tsx`.
4. `SkiMap.tsx`: "Show on the map" for a lift and for a slope without a recording. A lift picked by the beginning of its id is drawn in full too (`map/closed.ts`).
5. Browser test: parts `resort`, `status`, `suggest` and `embed`. Look at Saalbach and Piancavallo at 375 px, light and dark, with large text.
