# Europe follow-ups: search, estimates everywhere, rollout priority, report lines

Owner's asks (2026-12-18/19), after the Europe coverage shipped:

1. "All available resorts in the search bar, and estimate slopes for all."
2. "Slow rollout is fine, I need an admin option to prioritize wanted resorts getting out earlier."
3. "The reporting should also show which of the lines the uploaded visitor is contributing, as it is blind reporting from a list."
4. (Found while answering) A European area whose sun block failed is cached as an empty marker forever, so the app says "coming soon" for good.

## Intent

Every ski area the map knows about can be found by name, and every run in it has a steepness estimate,
tracks or not. The owner decides which areas get the slow per-area extras (sun, terrain shading)
first. A person reporting a track from a segment card can see which lines on the map that track made
before they report it.

## Goals

- **Search:** the search bar lists the track resorts plus every area in `areas.json` (the European
  ski areas that have runs). Picking a European area flies there; its runs show with their estimate
  colours and the estimate sheet on tap, as today. The European list loads only when the search
  opens. Names that occur twice get their country after them.
- **Estimates for all runs:** runs that OpenSkiData ships without heights are no longer dropped.
  `build_europe` fills their heights from the Copernicus terrain model the build already reads, so
  every European downhill run gets an estimate. Runs the terrain model can't place (no tile) are
  still left out and counted in the log.
- **Rollout priority:** the owner keeps an ordered list of wanted areas in the owner tools ("Get
  these first"). Every night the European sun stage and the terrain-shading stage do the listed areas
  first, in list order, then the rest as today (largest first). The list is stored on the day server
  and reaches the build through the existing export token.
- **Sun retry:** a failed or empty sun block is retried on later nights, at most once every 7 days
  per area, instead of being cached as done forever. The app's "coming soon" line is then true.
- **Report lines:** each row of a segment card's track list (the rows a visitor reports from) gets a
  Show toggle. While on, that track's descents through this segment are highlighted on the map, in
  the same style as a selected descent. Only one row shows at a time; closing the card clears it.

## Non-goals

- Worldwide coverage. "All available" means the areas the build already fetches (Europe). Going
  worldwide is one constant (`EUROPE`) but multiplies tile size and the nightly budgets; it's a
  separate decision.
- Faster sun or shading. The budgets stay as they are; priority only changes the order.
- New server fields for tracks. The highlight uses descent ids the segment statistics already carry.

## Anti-goals

- The search on a phone gets slow or janky with thousands of names (filter on input, cap the list
  that is rendered).
- A priority list that silently does nothing: the owner sees, per listed area, whether sun and
  shading are done, waiting, or failed.

## Constraints

- Phones first (375–390 px); every string in English and Hungarian.
- The build never uses R2 credentials outside the workflow; no new secrets: the priority travels in
  the day server's export, which the workflow already reads with `DAY_EXPORT_TOKEN`.
- `--no-dem` and `--dry-run` keep working (no height filling without the terrain model).

## Approaches

- **Priority storage.** (a) A file in the repo the owner edits — cheapest, but needs a commit and
  the owner asked for an admin option. (b) The day server, set from the owner tools, read by the
  build through the export — chosen: matches how hidden tracks already reach the build.
- **Search data.** (a) Bake European areas into the app bundle — larger first load for everyone.
  (b) Fetch `areas.json` (already published) when the search opens — chosen.
- **Report lines.** (a) Show the whole track (fetch the GPX) — visitor tracks only, and a second
  request. (b) Highlight the track's descents in this segment from data already in the tiles —
  chosen: works for archive and visitor tracks alike, no request.

## Left to the builder

The exact owner-tools placement of "Get these first" (a section in the owner sheet next to
Reports), how the area picker inside it searches (reuse the search component), the cache marker
format for retry dates.
