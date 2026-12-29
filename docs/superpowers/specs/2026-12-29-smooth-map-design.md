# Smooth map: the route draws itself, views melt, friends glide

Fourth of five steps to smooth motion. Approved by the owner on 2026-12-29 with the clickable mockup and the "Between"
values: the route line takes .9 s, fades and numbers .35 s.

## What moves
- **Route line**: draws itself from A to B, now also when another way is chosen; the last one fades under it. Cleared, it
  fades, and A and B with it. The first grey ways fade in.
- **Minutes and arrival** in the planner and in its bar: only the word that changed rolls over.
- **Another view of the map**, and what is switched on or off in it: the last look melts into the new one.
- **Friends**: a dot takes 2.2 s to its new place (the list comes every 15 s), whoever joins grows out of a point and
  whoever leaves goes back into it.

## How
- `map/growLine.ts` already draws a growing line over the map; it can now also only fade one out.
- `map/melt.ts` lays a picture of the last look over the map, waits until the new one is drawn (.5 s at most) and fades
  it. MapLibre cannot fade a change of the whole style by itself. A map that moves loses the picture at once.
- `ui/Rolling.tsx`: the old word is painted by CSS from an attribute, so a screen reader and a search read the new line only.
- Less motion asked for on the phone: everything is in place at once.

## Not included
Friends moving all 15 s between two lists: that would show them a list late and draw the map all the time.
While following a route it changes at once, as before.
