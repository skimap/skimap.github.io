# Less walking in planned routes

**Asked for:** routes should walk less, walk only along the slopes, count walking upwards as bad, and ski where that is possible.

**Why routes walked:** the search counted a second on foot like a second on skis, and the build joins any two nodes within 150 m by a straight walk. So 233 m straight up over the snow "won" against a slope and a lift.

## Rules (frontend/src/route/graph.ts)

- The shown time stays the true one; only the comparison of ways changes.
- A second on foot counts as 5, one spent climbing as 10. Every metre climbed takes 6 s more.
- Straight across the snow is for up to 60 m, the few steps between a slope and a lift. Every metre beyond counts 10 s more, so it is left only where nothing else leads there. Leaving it out altogether lost a quarter to a half of the ways in areas where a lift stands apart from its slope.
- A slope of at most 25 % can be walked up along its line, 200 m at the most in one way.
- Who stands at a slope reaches the network along it, not straight to a node that is further than 60 m, unless there is no other way.
- An avoided slope is not walked up either.

## Map build (tools/routes.py, tools/europe_routes.py)

- `z`: the height of every node, so that the app knows which walks climb: from the terrain model for the recorded areas, from the slopes' own heights for the others. A phone with an older file counts straight walks as flat.
- `lines`: which lifts and slopes of the map an edge is made of. Not used yet: it is there for the live status in the planner, so that the files are made anew only once.

## Approaches left out

- Only a higher weight for walks: leaves the straight ways uphill.
- Fewer walks in the build: phones with offline maps would keep the old ones, and the ways that need them would be lost.
