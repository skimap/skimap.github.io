# UX Block D (a calmer map) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Zoomed out, each slope section is one flat colour; closer in, today's map appears unchanged; and the background map comes in two files that Cloudflare can keep.

**Architecture:** The build writes each section's average into the section tiles. The style draws it as an opaque band that fades out exactly while the shading, contours and marks fade in. For the background, the app first learns to read either one file or two; the build starts to make two in a later pull request.

**Tech Stack:** Python 3.11, tippecanoe, pmtiles (tools); React 18, TypeScript, MapLibre GL 5.24.

**Spec:** `docs/superpowers/specs/2026-12-24-ux-review-changes-design.md`, part D.

## Global Constraints

- Phones first (375 px); laptop from 640 px. Touch targets 44 px on phones.
- Every user-facing string goes in hu and en in `frontend/src/i18n.tsx`, in the exact words given here. Colours in components come from tokens, or inline from `legend.ts`. No new dependencies.
- `docs/ux/rules.md` holds: "ski day", "run", "recorded run" and "slope section" each keep one meaning; no silent no-ops.
- Component tests render with `renderToStaticMarkup`, so behaviour lives in pure functions that are tested, and taps are checked in `frontend/e2e/smoke.mjs`.
- Stage by explicit path. Never stage `ski_renderer/target`. Never commit a GPX file. Never use R2 credentials or upload.
- Never run the smoke test with `--live`; run `rm -rf /tmp/skimap-e2e-*` after every smoke run.
- Checks before every commit: `cd frontend && ./node_modules/.bin/vitest run`; `./node_modules/.bin/tsc --noEmit -p tsconfig.json` then `rm -f tsconfig*.tsbuildinfo`.
- End every commit message with the attribution lines the session gives.
- Tools: `python -m pytest -q` (only the 2 known "Exec format error" failures of the Mac binaries). `tools/surface` output that changes must change its cache key: run `tests/test_stage_cache.py`.
- Zooms in this plan are MapLibre's; the address bar shows one more.

## Pull requests

1. **D-look:** tasks 1 to 3. The owner must have chosen Look 2 first (the picture of 24 December). With Look 1 instead, drop task 1 and the band from task 2; everything else in task 2 stays, and `surface-wash` keeps its zooms.
2. **D-reader:** task 4. Merge it, then wait at least 7 days.
3. **D-split:** task 5. Never in the same merge as task 4.

## Review Focus

1. The new app meets the old map for some hours after the merge, and again after "Back to the previous map": sections without an average draw no band, and the recorded lines show instead. No blank slopes, no error. (Task 2)
2. A shown ski day or a selected section must stay clearly visible over the flat colours. (Task 2)
3. The Studio, where the owner judges sections, keeps the detailed look at every zoom. (Task 2)
4. An area saved with the old single file, opened without signal after the split, still has its background at every zoom. (Task 4)
5. The Protomaps source is unreachable on the night of the first split: the build publishes over the old single file, not without a background. (Task 5)

---

### Task 1: Each section carries its average

**Files:**
- Modify: `tools/surface/export.py` (`segment_features`)
- Test: `tests/test_surface_export.py`

**Interfaces:** Produces the property `a` on every feature of the `segments` layer: the average steepness in percent with one decimal, never below 0 for a two-way link (absolute value, as the card shows it). It is the same number as `avg` in `segments.json` for every other section.

- [ ] **Step 1: Failing test** `test_segment_shapes_carry_the_average_of_the_stats`: for the two-slope ribbon of `test_segment_shapes`, `{id: a}` of the features equals `{id: avg}` of `segment_stats(a, segs, {})`; with `segs[0].kind = 'link'` and `segs[0].avg = -0.12`, its `a` is `12.0`.
- [ ] **Step 2:** `python -m pytest -q tests/test_surface_export.py`: fails on the missing key. **Step 3:** Implement with the module's `_r`.
- [ ] **Step 4:** All tool tests. On the small smoke site, compare the size of `segments.pmtiles` before and after: at most 5 % more. **Step 5: Commit** (`Map build: each slope section carries its average steepness`).

### Task 2: One colour per section from afar

**Files:**
- Modify: `frontend/src/map/style.ts`, `frontend/src/components/MapView.tsx`, `frontend/src/studio/StudioMap.tsx`
- Test: `frontend/src/map/style.test.ts`, `frontend/src/studio/StudioMap.test.ts`

**Interfaces:**
- `BAND_FADE: [number, number] = [15.4, 15.9]`.
- `buildStyle(…, hiddenSegments: string[] = [], calm = true)`; `surfacePaint(showing: boolean, calm = true)` gains the key `'segment-band'` and `'segment-breaks'`. `StudioMap` passes `calm = false`, which gives today's layers and values exactly, without a band.
- `segmentFilters` gains `'segment-band': ['has', 'a']`.

Layer `segment-band` (fill, source `segments`, source-layer `segments`, minzoom 14, maxzoom 16, `fill-antialias: false`, piste view only) sits directly after `surface-wash` and so under `segment-grade`, above every recorded line. Colour: `RISE_COLOR` where `u` is 1, `FLAT_COLOR` where `f` is 1, else the legend's step colours of `a` (let `estimateColor` take `'a'` too).

| Layer | calm: from afar | calm: from 15.9 | while a track is shown |
|---|---|---|---|
| `segment-band` `fill-opacity` | 1 up to 15.4 | 0 | 0.25 up to 15.4, then 0 |
| `surface-wash` `raster-opacity`, minzoom 15 | 0 up to 15.4 | 1 | 0.15 at 15.9 |
| `surface-contours` `line-opacity`, minzoom 15 | 0 up to 15.4 | 0.8 | 0.25 at 15.9 |
| `segment-breaks` `line-opacity`, minzoom 15 | 0 up to 15.4 | 0.7 | 0.7 at 15.9 |
| `segment-flat`, minzoom 15.4; `segment-way`, minzoom 15.5 | not drawn | as today | as today |

All are linear `interpolate` expressions on zoom between the two `BAND_FADE` values. The hillshade that fades back at 14.6 today does so at 15.9. The selected section's outline, dimming, tilt arrows and its larger direction arrow keep their zooms, so a tapped section shows its details at any zoom.

- [ ] **Step 1: Failing tests:** the band's place in the layer order; its colour for `{a: 9.9}`, `{a: 10}`, `{a: 55}`, `{a: 3, f: 1}`, `{a: -5, u: 1}` through `createExpression` as the file already does; the opacities of the table at zoom 14, 15.4, 15.9 and 17, for `showing` false and true; a feature without `a` is filtered out; a hidden section is filtered out; heat and sun views hide the band; `validateStyleMin` finds nothing; `buildStyle` with `calm = false` deep-equals the layers today (save them as a snapshot in this step, before changing anything) and `studioStyle` has no `segment-band`.
- [ ] **Step 2:** See them fail. **Step 3:** Implement; `MapView` already applies `surfacePaint` and `segmentFilters` by key, check it guards with `getLayer`.
- [ ] **Step 4:** Take pictures at 390x844 of Kitzsteinhorn at `#15`, `#16`, `#16.6` and `#17.2` `/47.198/12.6865` on a site built with task 1, and beside them the same places with a shown ski day and with a selected section. Send them to the owner with the pull request.
- [ ] **Step 5:** Full checks. **Commit** (`Map: one colour per slope section from afar, the details closer in`).

### Task 3: The key and the smoke test follow

**Files:** Modify `frontend/src/i18n.tsx`, `frontend/src/components/Legend.tsx` + test, `frontend/e2e/smoke.mjs`

- `legend.closer` (new, a footnote above the contour, flat area and recordings keys): hu `Közelebbről ezek is látszanak:`, en `Closer in, the map also shows:`.
- [ ] **Step 1:** Failing test: the piste key holds `legend.closer` before `legend.contours`; the sun and heat keys do not.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Smoke step `band` (both sizes): at `#15` on a section of the test site, `queryRenderedFeatures` finds `segment-band` and no `surface-contours`; at `#17.2` it finds contours and no band; a tap opens the section's card at both. Older steps that look for contours, arrows or the wash at `#16` or lower go to `#17`. Run every smoke step, then `rm -rf /tmp/skimap-e2e-*`.
- [ ] **Step 4:** Full checks. **Commit** (`Colour key: says what shows closer in`).

### Task 4: The app reads a background map in one file or two

**Files:**
- Modify: `frontend/src/map/manifest.ts`, `frontend/src/map/style.ts`, `frontend/src/offline/store.ts` (`ArchiveKey`), `offline/areas.ts`, `offline/extents.ts`, `offline/tiles.ts`
- Test: the test file beside each

**Interfaces:**
- `Manifest.basemaplow?: string`; `PathKey` and `ArchiveKey` gain `'basemaplow'`. **With** it, `basemaplow` holds zooms 0–10 and `basemap` zooms 11–15. **Without** it, `basemap` holds 0–15, as today, and nothing at all changes.
- With two files, `buildStyle` draws: every basemap layer from `basemap-low` below zoom 11 (id `low-<id>`, `maxzoom` 11 except for the layers of `LOW_GROUND` and `LOW_LABELS`, which go on above it as they do today), and every basemap layer from `basemap` with `minzoom` at least 11. `winter-sports` gets the same pair. `background` stays single.
- `areaTiles` uses `regionBox` for `basemaplow` as for `basemap`. `alternativeUrls` for a `basemaplow.pmtiles` address also returns saved `basemap.pmtiles` addresses of records that have no `basemaplow`, after the exact matches.

- [ ] **Step 1: Failing tests**

```ts
/** What is drawn at a zoom, whichever file it comes from. */
const drawn = (s: StyleSpecification, z: number) => [...new Set(s.layers
    .filter(l => (l.minzoom ?? 0) <= z && z < (l.maxzoom ?? 25)).map(l => l.id.replace(/^low-/, '')))].sort();
it.each([0, 5, 10.9, 11, 13, 16])('draws the same layers at zoom %s from two files as from one', z =>
    expect(drawn(buildStyle({...M, basemaplow: 'base/k/basemaplow.pmtiles'}, 'piste', 'hu'), z)).toEqual(drawn(buildStyle(M, 'piste', 'hu'), z)));
```
  Also: with two files no layer of source `basemap` has a `minzoom` under 11, and `basemap-low` reads `basemaplow`; without the key the style deep-equals today's; an update from a one-file save to a two-file map counts the bytes of both; a save of the old single file answers a `basemaplow` tile through `alternativeUrls`; `parseOfflineIndex` reads an `archives` list with and without `basemaplow`.
- [ ] **Step 2:** See them fail. **Step 3:** Implement. **Step 4:** Full checks; the smoke step `basemap` on the live-like site if one with a basemap is at hand, else say it did not run. **Step 5: Commit** (`Background map: the app reads one file or two`).
- [ ] **Step 6:** After the merge, note the date in `docs/HANDOFF.md`. Task 5 may merge 7 days later.

### Task 5: The build makes two files

**Files:**
- Modify: `tools/build_basemap.py`, `tools/build_tiles.py`, `tools/upload_r2.py` (`Manifest`), `tools/offline_index.py`, `docs/setup-r2.md`
- Test: `tests/test_basemap.py`, `tests/test_build_tiles.py`, `tests/test_upload_r2.py`, `tests/test_offline_index.py`

**Interfaces:**
- `build_basemap(region_tiles, detail_tiles, cfg, out_dir: Path, dry_run=False) -> dict[str, Path]`: `{'basemap': out_dir/'basemap.pmtiles', 'basemaplow': out_dir/'basemaplow.pmtiles'}`. The low file is `merge_archives([region, world], …)`, the other `merge_archives([detail], …)`.
- `_zooms(cfg)` ends with the marker `'two files'`, so `plan_base` cuts a new basemap once, by its own rule for changed zooms, and then keeps it as usual.
- `build_tiles.BASE_NAMES = ('basemap', 'basemaplow', 'hillshade')`; `base_names(client, bucket, key) -> tuple[str, ...]`: those of them the bucket has under that key. A previous basemap counts as whole (`has_prev`) with at least `basemap` and `hillshade`. Files reused from a previous key are its `base_names`, so an old single file never gets a warning or an entry for a file it does not have.
- `MAX_BASEMAP_BYTES` holds for the sum of both. `CACHED_FILE_BYTES = 500_000_000`: a file above it prints `::warning::<name> is <n> MB; Cloudflare keeps files up to 512 MB, so this one is fetched from R2 every time`, and the build goes on.
- `offline_index.ARCHIVES` gets `'basemaplow'` at the end; both basemap files use the wide boxes.

- [ ] **Step 1: Failing tests:** the two files hold exactly zooms 0–10 and 11–15 of small stand-in parts; an old live basemap with the old zooms list is cut again and one with the marker is not; `test_an_old_single_file_stays_when_the_source_is_gone`: a site published with only `basemap` and `hillshade`, then `areas['unavailable'] = True`: the new manifest names the old `basemap`, the old `hillshade`, and no `basemaplow`; the swap after a build writes all three names; the warning at 500 MB (constant lowered in the test); the undo test passes for a build with one file and a build with two.
- [ ] **Step 2:** See them fail. **Step 3:** Implement. `docs/setup-r2.md`: the two files, and that the cache rule of step 6 covers both.
- [ ] **Step 4:** `python -m pytest -q`. `python -m tools.build_basemap --dry-run` needs build.protomaps.com: run it where that is reachable, else rely on the measured sizes in the spec. **Step 5: Commit** (`Map build: the background map in two files that Cloudflare can keep`).
- [ ] **Step 6: After the first build with it** (read only): both files in `latest.json` are under 512 MB; asking twice for bytes 0–16383 of each gives `cf-cache-status: HIT` the second time and status 206; the live map shows its background at zoom 5, 10, 11 and 15; an old save opened offline still has its background.
