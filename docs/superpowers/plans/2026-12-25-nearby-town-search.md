# Nearby town search Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. The owner approved the design and said yes to building it, so it is executed inline without another gate.

**Goal:** A ski area is found by the towns near it as well as by its own name.

**Architecture:** `tools/towns.py` makes a town list once from Protomaps' `places` layer and keeps it in the repository. Each map build joins it to `areas.json`, after `mark_tracked`. The app matches the towns in `matchOptions` and shows the one that matched.

**Tech Stack:** Python 3 with numpy and pytest; React 18, TypeScript, vitest.

**Spec:** `docs/superpowers/specs/2026-12-25-nearby-town-search-design.md`

## Global Constraints

- Three nearest and two largest, within 15 km of the slopes; at most five.
- A build downloads nothing new, and `tools/europe.py` does not import `tools/towns.py`.
- No new package in `requirements-ci.txt` or `frontend/package.json`.

## Review Focus

- An `areas.json` from before this change, or from a build where the towns failed: the search works by name (Task 2).
- A malformed `towns` row: that row is ignored, the area stays (Task 2).
- An area that is recorded and joined with its European area keeps the towns (Task 2).
- An area without slopes of its own (`more`): measured from its centre (Task 1).
- Names in two languages in one ("Sëlva/Wolkenstein"): each part is found (Task 1).

### Task 1: The towns in the map build

**Files:** create `tools/towns.py`, `tools/towns.tsv.gz`, `tests/test_towns.py`; modify `tools/build_tiles.py`, `tests/test_build_tiles.py`, `DATA-LICENSE.md`.

**Produces:** `towns` on a row of `areas.json`: `[[km, name, other name...], ...]`, nearest first. `load_towns(path) -> list[Town]`, `add_towns(areas: Path, runs: Path, towns: list[Town]) -> int`.

- [x] Tests: nearest and largest, the limit of 15 km, measured from the slopes, the centre without slopes, other names, the file read back as written, the shipped file has Eplény and Murau
- [x] The module, the call in `build_tiles.main`, and its failure as a warning
- [x] The list, made with `python -m tools.towns OUT_DIR`
- [x] `python3 -m pytest -q`, commit

### Task 2: The search in the app

**Files:** modify `frontend/src/map/euAreas.ts`, `frontend/src/components/SkiAreaSelector.tsx` and their tests.

**Consumes:** `towns` from Task 1. **Produces:** `EuArea.towns?: Town[]` with `Town {km: number; names: string[]}`; `Option.towns?`, and `Option.town?: string`, set by `matchOptions` on an option found by a town.

- [x] Tests: found by town, own names first, nearest first, accents, other names, no towns, bad rows, the note
- [x] The parsing, the matching, the note
- [x] Lint, types, tests, build, commit
