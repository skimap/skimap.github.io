# Plan: short steep parts in routes

Design: docs/superpowers/specs/2026-12-31-steep-parts-in-routes-design.md. Tests first in every step.

1. `tools/edge_grades.py`: `steepest_part(edge, profiles, heights)` -> `(grade %, metres from the start)` or None. Tests: measured, reversed, terrain along the line, unknown samples, under 100 m.
2. `tools/routes.py`: append the two numbers to slope edges, docstring. Tests in test_routes.py and test_europe_routes.py; readers by position (`build_sun.py`, `day/pace.py`) keep working.
3. `frontend/src/route/graph.ts`: `steep` on edges and steps, the cost over the limit in `look` and `timesFrom`, `steepest`. `ways.ts`: no other way over the limit beside one that keeps to it.
4. `RouteSheet.tsx`, `i18n.tsx`: the line under "steepest" and in the step, Hungarian and English.
5. Try it: Tremol 2, random trips on the live graph with the numbers added, a European area built for real, the sheet at 375 px.
6. The handoff's checks, explanation page, pull request.
