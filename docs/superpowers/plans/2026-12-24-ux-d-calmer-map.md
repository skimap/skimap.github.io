# UX Block D (a calmer map) Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement this plan task-by-task, in one session. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status:** Tasks 1 and 2 are live (pull request 42); the height lines came back later, at the owner's wish. Tasks 3 and 4 were replaced by "Task 3, as built" below: one new small file beside the old one, instead of cutting the old one in two.

**Goal:** Slope sections show their steepness colours without recorded lines, height lines, dividing lines and arrows over them, and the background map comes in two files that Cloudflare can keep.

**Architecture:** A snow-coloured fill in the shape of the sections goes under the shading and covers the recorded lines behind it; the mark layers are left out of the public map and kept for the Studio. This works on the live tiles. For the background, the app first learns to read either one file or two; the build starts to make two in a later pull request.

**Tech Stack:** Python 3.11, pmtiles (tools); React 18, TypeScript, MapLibre GL 5.24.

**Spec:** `docs/superpowers/specs/2026-12-24-ux-review-changes-design.md`, part D.

## Global Constraints

- Phones first (375 px); laptop from 640 px. Touch targets 44 px on phones.
- Every user-facing string goes in hu and en in `frontend/src/i18n.tsx`, in the exact words given here. Colours in components come from tokens, or inline from `legend.ts`. No new dependencies.
- `docs/ux/rules.md` holds: "ski day", "run", "recorded run" and "slope section" each keep one meaning; no silent no-ops.
- Component tests render with `renderToStaticMarkup`, so behaviour lives in pure functions that are tested, and taps are checked in `frontend/e2e/smoke.mjs`.
- Stage by explicit path. Never commit a GPX file. Never use R2 credentials or upload.
- Never run the smoke test with `--live`; run `rm -rf /tmp/skimap-e2e-*` after every smoke run.
- Checks before every commit: `cd frontend && ./node_modules/.bin/vitest run`; `./node_modules/.bin/tsc --noEmit -p tsconfig.json` then `rm -f tsconfig*.tsbuildinfo`.
- End every commit message with the attribution lines the session gives.
- Tools: `python -m pytest -q`.
- Zooms in this plan are MapLibre's; the address bar shows one more.

## Pull requests

1. **D-look:** tasks 1 and 2. No map build.
2. **D-low:** task 3, as built. One pull request, in any order with older apps.

## Review Focus

1. A tapped recorded run that passes behind slope sections must be visible along its whole length, not only between them. (Task 1)
2. A shown ski day or a selected section must stay clearly visible. (Task 1)
3. The Studio, where the owner judges sections, keeps today's look. (Task 1)
4. An area saved with the whole file, opened without signal, still has its background at every zoom. (Task 3)
5. The small file cannot be made: the build publishes without it, and the app reads the whole file as before. (Task 3)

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

### Task 3, as built: a small file for the zoomed-out map

Why not two halves, measured on 31 December 2026: the whole file is 833 MB, zooms 0–10 are 330 MB and zooms 11–15 are 503 MB. Cloudflare keeps files up to 512 MB, so the second half would have been too big again after a few new resorts, and an older app needs the whole file, hence the 7 days of waiting.

- `basemaplow.pmtiles` holds zooms 0–10 with only what the style draws (`tools/basemap_style.json`: no farmland, no names in 60 languages). 196 MB; the four tiles of a phone's start view are 287 KB instead of 397 KB; its directory fits in the first request.
- `basemap.pmtiles` stays whole. An older app and a saved area read it as before, so nothing has to wait and offline saves do not change.
- `build_low_basemap` makes it with `tile-join` in about 10 seconds: from a new cut, or once from the bucket's basemap when the live one has none. A failure is a warning, and the manifest then has no `basemaplow`.
- With `basemaplow` in the manifest, `farAndNear` in `style.ts` draws every basemap layer from it below zoom 11 and from `basemap` above. Offline, `alternativeUrls` answers it from the saved whole file.
- Zooms 11–15 still come from R2 on every visit. To let Cloudflare keep them too, slim that file the same way (about 410 MB).
