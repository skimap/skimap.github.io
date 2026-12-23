# E0: the test set

The answers every segmenting experiment is scored against (see
`docs/superpowers/specs/2026-12-22-junction-segments-design.md`, "E0. The test set comes first").
**This is a draft made by a program. People correct it on a phone page; until then no final score counts.**

| File | What |
|---|---|
| `places.json` | 77 places in 4 resorts: 40 drafted as junctions, 8 as unsure, 29 that only look like one. `two_people` marks the 15 that two people answer |
| `days.json` | 20 archive days cut into `lift`, `ski`, `rise` (uphill on skis) and `stop`. A cut is `[kind, first point, last point]`, counted over the file's points that have a height and a rising time |
| `official.py`, `draft_places.py`, `draft_days.py`, `passes.py` | How the drafts were made |
| `page.html`, `build_page.py` | The phone page |

- `split`: **tune** = Hochkar and Kreischberg (and 10 of the days), for trying settings. **final** = Kaprun and Nassfeld
  (and 10 days), looked at once, at the end.
- The page never shows the drafted answer, so people are not led by it.
- Hochkar has only 14 places: 76 recorded runs give no more clear ones. Kaprun has 5 look-alikes, not 8.
- Hochkar's lines come from the public map tiles. No GPX file is kept here.

## Reading the answers
The page keeps one document per answer in its own store, collection `answers`:
`{id, who: "a" | "b", a: "yes" | "no" | "unsure", t, fix?}`. For a day, `fix` maps a stretch's number to its right kind.
The page's link is in `docs/HANDOFF.md`. If the store is empty, ask the owner for "Copy my answers" from the page.

Scoring: a person's answer replaces the draft. `unsure` is not scored. Of the 15 double places, those where the two people
differ are dropped.

## Making it again
```
python3 official.py RUNS_GEOJSON LIFTS_GEOJSON OSM_JSON     # both files from OpenSkiMap
python3 draft_days.py LIFTS_GEOJSON OUT
python3 draft_places.py POINTS_CSV TRACKS_PMTILES OSM_JSON OUT
python3 build_page.py OUT                # -> OUT/index.html
```
`POINTS_CSV` is the renderer's `points.csv`; `TRACKS_PMTILES` is the live `tracks.pmtiles`.
Needs numpy, scipy,
shapely and `tippecanoe-decode`. Do not draft again once people have answered: the ids would point at other places.
