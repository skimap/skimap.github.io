# E0: the test set

The answers every segmenting experiment is scored against (see
`docs/superpowers/specs/2026-12-22-junction-segments-design.md`, "E0. The test set comes first").
A program made the draft and people correct it on a phone page. The first person has answered everything
(2026-12-23, `answers.json`, person `a`). **Open: the second person's 15 places (`b`), and four days the first person
called wrong without marking a stretch (day-10, 11, 16, 17) plus day-01, "not sure". Until then no final score counts.**

| File | What |
|---|---|
| `places.json` | 77 places in 4 resorts: 40 drafted as junctions, 8 as unsure, 29 that only look like one. `two_people` marks the 15 that two people answer |
| `days.json` | 20 archive days cut into `lift`, `ski`, `rise` (uphill on skis) and `stop`. A cut is `[kind, first point, last point]`, counted over the file's points that have a height and a rising time |
| `official.py`, `draft_places.py`, `draft_days.py`, `passes.py` | How the drafts were made |
| `answers.json` | People's answers, by person (`a`, `b`) and id |
| `tally.py` | Merges new answers from the page into `answers.json` and compares them with the draft |
| `page.html`, `build_page.py` | The phone page |

- `split`: **tune** = Hochkar and Kreischberg (and 10 of the days), for trying settings. **final** = Kaprun and Nassfeld
  (and 10 days), looked at once, at the end.
- The page never shows the drafted answer, so people are not led by it.
- Hochkar has only 14 places: 76 recorded runs give no more clear ones. Kaprun has 5 look-alikes, not 8.
- Hochkar's lines come from the public map tiles. No GPX file is kept here: `days.json` names files of `tracks/raw/all`, which left the
  repository in December 2026. For a copy, in the repository's root: `git archive 7edcb0c tracks/raw/all | tar x` (git ignores it there).

## Reading the answers
The page keeps one document per answer in its own store, collection `answers`:
`{id, who: "a" | "b", a: "yes" | "no" | "unsure", t, fix?}`. For a day, `fix` maps a stretch's number to its right kind.
The page's link is in `docs/HANDOFF-history.md`, "The E0 test set". If the store is empty, ask the owner for "Copy my answers" from the page.
Save the listing (one document per line) or the copied text to a file, then `python3 tally.py FILE`.

Scoring: a person's answer replaces the draft. `unsure` is not scored. Of the 15 double places, those where the two people
differ are dropped. A day answered "no" without a `fix` is left out until its wrong stretches are marked.

What the first person's answers say about the draft: 60 of the 69 firm drafted places were confirmed. Of the other 9,
6 drafted junctions are none, 2 are "not sure", and 1 look-alike is a junction. In the days the usual mistake is a lift drafted as `rise` (T-bars and short lifts missing
from the lift data): 37 stretches, 19 of them on one day.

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
