# Route times at the person's own speed

Approved by the owner on 27 December 2026.

## What and why

Route times used one speed table for everybody, by steepness. Skiers differ by a factor of two, so the times were far off for many. The server now compares each person's added days with the times the route planner gives for the same slopes, and the app changes the planner's times by what it finds.

## Rules

- Four factors per person, by steepness as the planner knows it: below 15 %, 15 to 25, 25 to 40, above 40 (`BANDS` in `day/pace.py` and `frontend/src/day/pace.ts` must agree). A factor is the person's seconds over the planner's seconds.
- Only slopes count. Lifts, queues and lunch are left out; a pause counts for at most 60 s.
- From the second ski day on. Before that, signed out, switched off, or with an older server, everybody's times are shown.
- Little data pulls a factor towards everybody's speed, with the weight of 30 minutes of skiing.
- "Not my skiing" on a day takes that day out.
- Switching it off in Account deletes the per-day numbers from the server at once.
- Lift and walking times never change.
- While a route is followed, the phone compares the person with their own usual speed and corrects the time left. This stays on the phone and starts afresh each day.
- Only the person sees the speeds. They are in no public file. A group sees the arrival time only.

## Parts

- `day/pace.py`: matching a day to the ski edges of the route files, the profile, and `PaceWatch`, a job on the server's timer. It works through waiting days, and compares every day again when the map publishes a new speed table, because the factors only mean something beside it.
- `day/pacestore.py`: the per-day comparison (`uploads.pace`, cleared by a trigger when the points change), the switch and the mark.
- `GET` and `POST /day/speed`, `POST /day/uploads/<id>/mine`.
- `frontend/src/day/pace.ts`: keeps the factors on the phone, so that they work offline, and changes the route graph's times.
- `frontend/src/route/paceMeter.ts`: today's correction.
- `frontend/src/components/MySpeed.tsx`: the four speeds and the switch.

## Approaches

Tested on old recordings of three people, never with the tested day in the profile, on stretches of 3 km. The typical miss with everybody's times was 28 to 61 %.

- **Four factors from slopes matched to the planner's own edges: chosen.** 18 to 22 % with all days, 24 to 33 % with two days.
- Four factors from the raw recording, without matching: 20 to 27 %. Simpler, but its steepness is not the planner's.
- Machine learning (ridge, boosted trees, forest, a small neural net): 19 to 20 % at best, better than the factors only for somebody with very many days. Not worth its weight now; look again when many people have many days.

Not measured: resorts whose steepness is only estimated.
