# Plan: smooth laptop

Design: `../specs/2026-12-29-smooth-laptop-design.md`.

1. `ui/windows.ts` with its tests; `SidePanel`, `Popover` and `Modal` get an inner component that uses it.
2. Tabs of `Modal`: sliding mark (`useMark`), content of a new tab.
3. `useGlide` with a side; map key, status line, toolbar; search and route bar on a laptop too.
4. `ui/Growing.tsx` for the map key.
5. Film each in the built app at 1180 px, browser test, all checks of the handoff.
