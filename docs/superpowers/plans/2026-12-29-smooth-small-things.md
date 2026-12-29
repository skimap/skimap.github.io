# Plan: smooth small things

Design: `../specs/2026-12-29-smooth-small-things-design.md`. Tests first in each step.

1. `ui/spring.ts`: settle time `r`, `SMALL`, `POP`, `curve()`; the curve and the classes `press`, `press-in`, `turns` in `index.css`.
2. Switch: knob by `transform`, wider while pressed. Buttons and chips get `press`; rows fade.
3. `ui/useMark.ts` in `Segmented`, `RouteModes`, `WayBoxes`.
4. `ui/Fold.tsx` in `ResortStatus`, `GpxHelp`, `InstallGuide`, `SegmentTracks`; a sheet follows a list that unfolds in it.
5. `components/lineMotion.ts` for the status line.
6. Weather: bones in the shape of the tile, fade in, fold away.
7. Film each in the built app, browser test, all checks of the handoff.
