# Section edges that follow the line people ski

The owner, 28 December: "Some sort of rule that makes segments have more straight edges or ones that follow a curve well", then "The edge of a segment should follow the mid line of the skiings just offset to the side no?", and to the plan: "Yes."

## Why

An edge between two slopes lay where single skiers happened to pass, so it had bays, strips and steps. A person reads such an edge as a mistake of the map.

**Goals:** edges that run beside the middle line of the skiing, at a width that changes slowly; the same for the outside edge and the steepness colours; no strip of one slope inside another.

**Non-goals:** other rules for cuts by steepness, for what counts as a slope; keeping every section's number.

**A failure even if it works:** ground people skied that is no longer in any section; slopes joined across a lift; a build that runs out of memory.

## Approaches

Tried on every resort, with tracks rebuilt from the public map (turning of the edges in degrees per 100 m, inside / outside; strips of one slope inside another):

- As it is: 160 / 118, 10 strips.
- Only smoothing the edges: 98 / 118, 3 strips.
- A slope stops where the next stream of skiers begins: almost no change.
- **The owner's idea, a band beside the middle line, with light smoothing: 95 / 80, no strips. Chosen.**

## What it does

**Band.** Each arm (`junctions.py`) has a line. The ground it owns beside every 5 m of the line, left and right apart, gives a width; the median over 120 m each way, then smoothed, gives the band. At least 9 m a side.

**Between slopes.** A cell goes to the band it lies deepest in: distance to the line over the width there. Another arm's band takes nothing further out than 1.1 widths. Flat areas keep their ground. Bits cut off go to a neighbour, as before.

**After the cuts,** the borders between sections are smoothed over 12 m. A section that would lose half its ground to that keeps it.

**No pockets** (the owner, on the first pictures: "These small pockets should be eliminated"). Most were flat areas of 20 to 50 m where two lines cross. A flat area now needs 60 x 60 m of ground, else the slopes that meet there share it. A side piece under 250 cells (about 50 x 50 m) and 120 m joins the neighbour it touches most. A climb and a stretch cut out by steepness stay, however small.

**Outside.** The skied ground ends where the bands end, but the edge moves about 10 m at most, and never over a cut along a lift. New ground takes its steepness, height and number of passes from the nearest skied cell. The painted steepness ends at the same edge. No separate part of the skied ground may disappear. Holes under 120 cells are filled.

**Memory.** The outside edge is worked out in blocks: the largest areas have 70 million cells.

## Left to the builder

Names, module borders, tests.
