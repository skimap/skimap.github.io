# Smooth route planner: plan

Design: docs/superpowers/specs/2026-12-29-smooth-route-planner-design.md. Test first, a commit after each part.

1. `ui/fold.ts` + test: place at 0, at 1, past 1, bar higher than the small size.
2. `ui/sheetStage.ts`: `barOpened`, `barLeft`, `foldFrom`; pictures turn into bars. `useSheetMotion`/`BottomSheet`: `folds` and `bar`, the bar as the lowest stop, opening out of a bar, the grip handed over by a bar. DOM tests.
3. `components/useBarMotion.ts` in RouteBar and FollowLayer: rising, leaving, pulling up.
4. `ui/pieces.ts` + `components/usePiece.ts` in SearchRow, BottomBar, RouteCard; followers of the finger. DOM tests.
5. `components/useGlide.ts` for the row under the search and the map key. DOM test.
6. Look at it in the built app with touches; largest step per frame; slow phone (CPU throttled); reduced motion.
7. Browser test: part `cards` pulls the planner into the bar and back. All checks of the handoff, pull request.
