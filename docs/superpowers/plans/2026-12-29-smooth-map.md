# Plan: smooth map

Design: `../specs/2026-12-29-smooth-map-design.md`. Tests first in each step.

1. `map/growLine.ts`, `map/routeLayer.ts`: .9 s, another way draws itself, clearing fades, grey ways fade in.
2. `ui/Rolling.tsx` in the planner's summary, the small sheet's line and the bar.
3. `map/melt.ts`, called in `MapView` before the effects that change the look.
4. `map/liveLayer.ts`: 2.2 s, join and leave.
5. Film each in the built app, browser test, all checks of the handoff.
