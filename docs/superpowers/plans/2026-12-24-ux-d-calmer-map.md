# UX Block D (a calmer map) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status:** Tasks 1 and 2 are live (pull request 42); the height lines came back later, at the owner's wish. Tasks 3 and 4 are not started.

**Goal:** Slope sections show their steepness colours without recorded lines, height lines, dividing lines and arrows over them, and the background map comes in two files that Cloudflare can keep.

**Architecture:** A snow-coloured fill in the shape of the sections goes under the shading and covers the recorded lines behind it; the mark layers are left out of the public map and kept for the Studio. This works on the live tiles. For the background, the app first learns to read either one file or two; the build starts to make two in a later pull request.

**Tech Stack:** Python 3.11, pmtiles (tools); React 18, TypeScript, MapLibre GL 5.24.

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
- Tools: `python -m pytest -q` (only the 2 known "Exec format error" failures of the Mac binaries).
- Zooms in this plan are MapLibre's; the address bar shows one more.

## Pull requests

1. **D-look:** tasks 1 and 2. No map build.
2. **D-reader:** task 3. Merge it, then wait at least 7 days.
3. **D-split:** task 4. Never in the same merge as task 3.

## Review Focus

1. A tapped recorded run that passes behind slope sections must be visible along its whole length, not only between them. (Task 1)
2. A shown ski day or a selected section must stay clearly visible. (Task 1)
3. The Studio, where the owner judges sections, keeps today's look. (Task 1)
4. An area saved with the old single file, opened without signal after the split, still has its background at every zoom. (Task 3)
5. The Protomaps source is unreachable on the night of the first split: the build publishes over the old single file, not without a background. (Task 4)

---

### Task 1: Only the steepness colours on a slope section

**Files:**
- Modify: `frontend/src/map/style.ts`, `frontend/src/components/MapView.tsx`, `frontend/src/studio/StudioMap.tsx`
- Test: `frontend/src/map/style.test.ts`, `frontend/src/studio/StudioMap.test.ts`

**Interfaces:**
- `buildStyle(…, hiddenSegments: string[] = [], detail = false)` and `surfacePaint(showing: boolean, detail = false)`. `StudioMap` passes `detail = true` to both, which gives today's layers and values exactly.
- New layer `segment-ground`: fill, source `segments`, source-layer `segments`, minzoom 14, colour `SNOW`, opacity 1, `fill-antialias: false`, piste view only, directly under `surface-wash`. `segmentFilters` gains `'segment-ground': undefined`, so a hidden section loses its ground.

Without `detail`:
- the layers `surface-contours`, `segment-breaks` and `segment-way` are not in the style; `segment-way-selected`, `segment-tilt`, `segment-flat`, `segment-grade` and the outline stay as they are;
- `surface-wash` has `raster-opacity` 1 at every zoom it is drawn, 0.15 while a track is shown;
- a selected descent (`selected`) counts as shown: it is in the filters of `highlight-casing` and `highlight-piste` beside `highlight`, and `showing` is `selected !== null || highlight.length > 0 || dim`, in `buildStyle` and in `MapView`'s effect. `descent-selected` stays under the ground, for the stretches outside sections.

- [ ] **Step 1: Failing tests** (`S` is `M` with `surface` and `segments`)

```ts
const ids = (s: StyleSpecification) => s.layers.map(l => l.id);
it('covers the recorded lines behind a section, and draws no height lines, dividing lines or arrows', () => {
    const s = buildStyle(S, 'piste', 'hu');
    for (const id of ['surface-contours', 'segment-breaks', 'segment-way']) expect(ids(s)).not.toContain(id);
    for (const id of ['segment-flat', 'segment-tilt', 'segment-way-selected', 'segment-selected']) expect(ids(s)).toContain(id);
    expect(ids(s).indexOf('segment-ground')).toBeGreaterThan(ids(s).indexOf('pieces-piste'));
    expect(ids(s).indexOf('segment-ground')).toBe(ids(s).indexOf('surface-wash') - 1);
    expect(layer(s, 'segment-ground').paint['fill-opacity']).toBe(1);
});
it('shows the colours in full, and fades them under a shown track', () => {
    expect(surfacePaint(false)['surface-wash']).toEqual(['raster-opacity', 1]);
    expect(surfacePaint(true)['surface-wash']).toEqual(['raster-opacity', 0.15]);
});
it('draws a tapped recorded run above the sections', () => {
    const f = trackFilters(7)['highlight-piste'];
    expect(featureFilter(f as never).filter({zoom: 15} as never, {type: 2, properties: {d: 7, c: 3}} as never)).toBe(true);
});
```
  Also: heat and sun views hide the ground; a hidden section is filtered out of it; `validateStyleMin` finds nothing; `buildStyle` with `detail = true` equals a snapshot of today's layers, saved in this step before anything changes; `studioStyle` has the three mark layers and no `segment-ground`. The older tests on contours, arrows and the fade from zoom 14 now build with `detail = true`.
- [ ] **Step 2:** See them fail. **Step 3:** Implement. `MapView` sets `icon-image` on `segment-way` without asking whether it is there: guard it with `getLayer`, and check the same for every other call that names a removed layer.
- [ ] **Step 4:** Take pictures at 390x844 of Kitzsteinhorn at `#15`, `#16` and `#17` `/47.198/12.6865`, the same with a shown ski day, a tapped recorded run and a selected section, against the live tiles (read only). Compare them with the picture the owner chose and send them with the pull request.
- [ ] **Step 5:** Full checks. **Commit** (`Map: slope sections show only their steepness colours`).

### Task 2: The key and the smoke test follow

**Files:** Modify `frontend/src/components/Legend.tsx` + test, `frontend/src/legend.ts`, `frontend/src/i18n.tsx`, `frontend/e2e/smoke.mjs`

- [ ] **Step 1:** Failing test: the piste key no longer holds the height line entry; the flat area, few recordings and tap entries stay.
- [ ] **Step 2:** Remove the entry, the string `legend.contours` and `CONTOUR_KEY_GROUND`. `CONTOUR_COLOR` stays for the Studio.
- [ ] **Step 3:** Smoke step `calm` (both sizes): at `#15` and `#17` on a section of the test site, `queryRenderedFeatures` finds `segment-ground`, the style has no `surface-contours`, and a tap opens the section's card and shows its direction arrow. Steps that look for height lines or unselected arrows on the public map go, or move to the Studio step. Run every smoke step, then `rm -rf /tmp/skimap-e2e-*`.
- [ ] **Step 4:** Full checks. **Commit** (`Colour key: no height lines any more`).

### Task 3: The app reads a background map in one file or two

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
- [ ] **Step 6:** In the same pull request, change the status line at the top of this plan. Task 4 may merge 7 days after this one is live; `git log` has the date.

### Task 4: The build makes two files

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
