# Facts for the film

Read from the live map by `node video/facts.mjs --write` on 2026-12-28. Map build `20261228-1656-f341c34`, built 2026-12-28T16:56:25Z.
The map changes every night: run it again on the day of the render and on the day of posting.

| Fact | Value | From |
|---|---|---|
| Recorded runs, their length, their height | 4,931; 6,069 km; 1,068 km | `descents.json`: count, sum of `len`, sum of `drop` |
| Ski areas somebody recorded in; of these in Hungary | 58; 3 (Nagyvillám Sípálya Visegrád, Síaréna Vibe Park, Sípark Mátraszentistván) | `areas.json`: `tracked` in `areas` and `more`, `country` |
| Slope sections; resting on one recorded run | 9,524; 4,181 (44 %) | `segments.json`: count, `passes` = 1 |
| The opening case | section `7d11b96438-46`: run 1 · Alpincenterpiste, marked blue, average 34.4 %, steepest part 46.3 %, 17 recorded runs, at 47.197503, 12.678317 | `segments.json`: `run`, `signed` 0, verdict `steeper`, most `passes` |
