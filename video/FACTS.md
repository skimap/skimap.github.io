# Facts for the film

Read from the live map by `node video/facts.mjs --write` on 2026-12-26. Map build `20261226-0230-3cbf3d9`, built 2026-12-26T02:30:20Z.
The map changes every night: run it again on the day of the render and on the day of posting.

| Fact | Value | From |
|---|---|---|
| Recorded runs, their length, their height | 4,789; 5,869 km; 1,042 km | `descents.json`: count, sum of `len`, sum of `drop` |
| Ski areas somebody recorded in; of these in Hungary | 59; 3 (Nagyvillám Sípálya Visegrád, Síaréna Vibe Park, Sípark Mátraszentistván) | `areas.json`: `tracked` in `areas` and `more`, `country` |
| Slope sections; resting on one recorded run | 9,488; 4,198 (44 %) | `segments.json`: count, `passes` = 1 |
| The opening case | section `7d11b96438-44`: run 1 · Alpincenterpiste, marked blue, average 33.6 %, steepest part 46.9 %, 16 recorded runs, at 47.197945, 12.678416 | `segments.json`: `run`, `signed` 0, verdict `steeper`, most `passes` |
