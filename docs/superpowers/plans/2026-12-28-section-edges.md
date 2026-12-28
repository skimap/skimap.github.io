# Section edges: plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** the edges of sections follow the middle line of the skiing.

**Architecture:** a new module `tools/surface/bands.py` holds the band of an arm, the outside edge and the smoothing. `Piece.run` deals out the ground by bands; `_along_arms` moves the outside edge before it cuts and smooths the borders after.

**Tech Stack:** Python, numpy, scipy, pytest.

**Spec:** docs/superpowers/specs/2026-12-28-section-edges-design.md

## Global Constraints

- Median over 120 m each way, at least 9 m a side, 1.1 widths, 12 m smoothing, 9 m (3 cells) for the outside edge.
- `s`, `sh` and `owner` are changed in place, as `cut_segments` already does. No recordings or names in the repo.

## Review Focus

- A cut along a lift: still open afterwards, and the paint still runs over it.
- An arm that owns nothing after the edge moved: no crash.
- A small lone slope: does not disappear.
- New cells: never NaN beside cells that have a value.
- The result does not depend on the block size.

### Task 1: ground by bands (`bands.py`, `junctions.py`, `test_surface_bands.py`)
- [x] Tests: the border beside a slope with a bay of single skiers stays within 6 m of a straight line; a flat area keeps its cells.
- [x] `band_of(path, xy, mine, cell) -> Band`, `Band.depth(xy) -> (q, past_end)`, `deal(piece)`; `Arm.band`; `Piece.run` calls `deal` after `merge_parallel` and finds the junctions again.

### Task 2: smooth borders (`bands.py`, `segments.py`)
- [x] Tests: a zigzag border becomes straight, a narrow section keeps its ground, ground outside stays outside.
- [x] `smooth_borders(labels, cell)`, in `_along_arms` after `_no_blobs`, then `_no_blobs` again.

### Task 3: the outside edge (`bands.py`, `segments.py`, the callers of `cut_segments`)
- [x] Tests: a notch is filled and a bump goes, nothing moves over 15 m, and the review focus above.
- [x] `move_outside(got, s, sh, strip, cfg)`; `cut_segments(..., strip=None)`; `build_surface`, `check` and `runs_report` pass `d.strip`.

### Task 4: finish
- [x] Every resort against the experiment: strips, turning, points outside sections, time and memory.
- [x] All checks of the handoff, pull request.
