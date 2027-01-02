# The slope section's card, redrawn: plan

Design: `docs/superpowers/specs/2027-01-02-section-card-design.md`. All in `frontend/`.

1. `components/SteepScale.tsx`: the bar with the two numbers, with tests for the places of the arrows and the words.
2. `components/TiltPicture.tsx`: smaller, and a level one.
3. `components/SnowTile.tsx`: `row`, one line that opens in place.
4. `components/SegmentSheet.tsx`: the new order; `embed/EmbedMap.tsx` uses the same body.
5. `i18n.tsx`: new words, and the unused ones out.
6. `e2e/smoke.mjs`: the steps that read the old words.
