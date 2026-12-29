# Marked Low Edge Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** The tilt of a section shows as a yellow band with chevrons on its low edge, and as a picture in its card.

**Architecture:** The map build adds `low`, the low edge as a line, to `segments.json`. The app draws it with three line layers and one symbol layer, moved out by half the band's width in px. Without `low` the app moves the centre line out in metres.

**Spec:** [2026-12-29-tilt-low-edge-design.md](../specs/2026-12-29-tilt-low-edge-design.md)

## Review Focus

- A hook at an end of the centre line must not fold the band back over the section (tasks 1, 2).
- A section in several pieces, or a centre line that leaves its outline: no jump across the slope (task 1).
- A map from an older build has no `low` (task 2).
- Tilt to the left: the band and its chevrons go to the other side (tasks 2, 3).
- The surface stage's cache keys do not change (task 1).

### Task 1: The low edge in the build

**Files:** create `tools/low_edge.py`, `tests/test_low_edge.py`; modify `tools/build_tiles.py`.

**Produces:** `low_edge(line, heading, tilt, outline) -> [[lon, lat], ...] | None` in the direction of travel; `add_low_edges(segstats: Path, drawn: Path) -> int`.

### Task 2: The app's band

**Files:** modify `frontend/src/map/segments.ts` (`lowEdge(s)` in place of `tiltArrows`, `tiltChevron(name)` in place of the tilt icon), `style.ts`, `MapView.tsx`, `SkiMap.tsx`, and their tests.

### Task 3: The card

**Files:** create `frontend/src/components/TiltPicture.tsx`; modify `SegmentSheet.tsx` and its test, the segment part of `frontend/e2e/smoke.mjs`.
