# Plan: removed parts in the Studio

Design: [2026-12-29-removed-parts-design.md](../specs/2026-12-29-removed-parts-design.md).

1. `day/clean.py`: `restored` spans and a `trace` of what was decided; results without them unchanged (the app's port needs neither).
2. `day/removed.py`: removed parts, the numbers, `RemovedMixin` (list, put back, rebuild). `day/reclean.py`: spans, and replacing the parts without a backup row.
3. Store: `uploads.restored`, `uploads.cleaned`, backfill at start. Log and Undo. Route `GET /day/studio/removed`, action `put_back`.
4. Studio: api, map layer, card, list warning, texts, history line.
5. Checks, pictures at 375 px and on a laptop, pull request.
