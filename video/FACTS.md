# Facts for the film

Read from the live map by `node video/facts.mjs --write` on 2026-12-24. Map build `20261224-1737-511b12e`, built 2026-12-24T17:38:49Z.
The map changes every night: run it again on the day of the render and on the day of posting.

| Fact | Value | From |
|---|---|---|
| Recorded runs, their length, their height | 4,569; 5,680 km; 1,003 km | `descents.json`: count, sum of `len`, sum of `drop` |
| Ski areas somebody recorded in; of these in Hungary | 57; 3 (Nagyvillám Sípálya Visegrád, Síaréna Vibe Park, Sípark Mátraszentistván) | `areas.json`: `tracked` in `areas` and `more`, `country` |
| Slope sections; resting on one recorded run | 9,431; 4,235 (45 %) | `segments.json`: count, `passes` = 1 |
| The opening case | section `7d11b96438-36`: run 1 · Alpincenterpiste, marked blue, average 33.5 %, steepest part 49.1 %, 16 recorded runs, at 47.197463, 12.678307 | `segments.json`: `run`, `signed` 0, verdict `steeper`, most `passes` |
