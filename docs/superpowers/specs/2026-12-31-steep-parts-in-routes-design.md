# Short steep parts in "Up to blue" and "Up to red"

**Reported:** from the top of Tremol 2 (Piancavallo) "Up to red" says "steepest 33%", while slope 10 has about 100 m at 48 %.

**Cause:** a piece of slope counts by its typical grade, the one 80 % of its length stays within (the owner's rule of 7 December: one pitch or a GPS spike must not close a slope). On an 857 m piece up to 171 m of any steepness can hide, and "steepest" showed the same number.

**Decided by the owner (31 December):** go around such a part when another way exists. If none does, still show the way and say how steep the part is. A hard limit was left out: 5 % of the tried trips would have no way, Tremol 2 among them.

## Map build (tools/edge_grades.py, tools/routes.py)

- Every slope edge of 100 m or more gets two more numbers at its end, after a 0 that keeps the place of the mark for ungroomed routes (split up and meet again): the steepest 100 m of it in whole %, and the metres from its start to where that begins. Apps from before ignore them; files from before lack them, and the planner then works as it did.
- It is height lost along the slope: measured by phones where they were, else from the terrain model along the line (not its fall line: a traverse is not steep), and unknown where neither says anything. The sign's colour plays no part.
- The typical grade stays what decides whether a slope is allowed at all.

## Planner (frontend/src/route/graph.ts, ways.ts)

- With a limit, an edge whose steepest 100 m is over it counts 3 minutes more for every point over, in the search only; shown times stay true. A part just over the limit is no reason for a detour, one 8 points over is worth 24 minutes.
- It counts only when at least half of the part is skied: who starts below it does not ski it.
- It never takes a way away. "Fastest" has no limit, so nothing changes there but the number.
- "Steepest" is the larger of the typical grades and the steepest 100 m of the way.
- Another way over the limit is not offered beside one that keeps to it.

## App (RouteSheet.tsx)

- Under "steepest", when a part over the limit is left: the slope's name, how steep, over 100 m, and that there is no good way around.
- On the phone's small sheet the second line names it, unless a lift on the way will have closed.
- The step of a slope tells its steepest 100 m when they are of a harder colour than its grade, with "Fastest" too.

## Known limit

A pitch that runs across the joint of two edges is not seen as one.
