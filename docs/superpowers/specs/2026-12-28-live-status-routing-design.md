# Live status in the route planner

**Asked for:** routes leave out what is closed, but the person can overrule a report that is wrong.

## Rules

- A lift or slope that today's report calls closed (`closedAt` in frontend/src/status/status.ts, the rule that also fades the map) is left out of a route that starts today. A route for tomorrow does not look at the reports.
- The route window names what was left out, only what the way would have gone over, with the time of the report. The small sheet of the phone names it too.
- "It is open" stands beside each of them, and on the card of a slope that is reported closed. It also ends the fading on the map. The opposite case is "Avoid".
- Where no other way leads there, the way over the closed lift or slope shows, with a warning.
- "Use live status" switches the reports off for the planner. It shows only where something is reported closed.
- Corrections and the switch are kept on the device until the end of the day (`skimap.statusOwn`). They are not sent or shared.

## Parts

- tools/routes.py writes `lines`: the lifts and slopes of the map that each edge is made of. An edge is closed when all of its lines are. With route files from before, the planner works as if nothing were reported.
- frontend/src/route/reported.ts ties the reports to the edges, useWays.ts plans without them and falls back, status/corrections.ts keeps what the person knows better.
- useClosedAround (status/useStatus.ts) asks for the reports around the ends and stops of a route: the nearest four areas within 15 km that have reports. The map may never have been there.

## Approaches left out

- Closed as a high cost instead of left out: the way could still go over it without saying why.
- One switch and no single corrections: one wrong report would cost all the right ones.
