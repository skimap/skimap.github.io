# Facts for the film

Read from the live map by `node video/facts.mjs --write` on 2026-12-27. Map build `20261227-0228-d975fc3`, built 2026-12-27T02:28:52Z.
The map changes every night: run it again on the day of the render and on the day of posting.

| Fact | Value | From |
|---|---|---|
| Recorded runs, their length, their height | 4,800; 5,889 km; 1,045 km | `descents.json`: count, sum of `len`, sum of `drop` |
| Ski areas somebody recorded in; of these in Hungary | 59; 3 (Nagyvillám Sípálya Visegrád, Síaréna Vibe Park, Sípark Mátraszentistván) | `areas.json`: `tracked` in `areas` and `more`, `country` |
| Slope sections; resting on one recorded run | 9,513; 4,194 (44 %) | `segments.json`: count, `passes` = 1 |
| The opening case | section `7d11b96438-43`: run 1 · Alpincenterpiste, marked blue, average 37.3 %, steepest part 47.5 %, 16 recorded runs, at 47.197949, 12.678478 | `segments.json`: `run`, `signed` 0, verdict `steeper`, most `passes` |
