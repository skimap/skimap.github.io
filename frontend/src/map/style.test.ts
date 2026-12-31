import {describe, expect, it} from 'vitest'
import {createExpression, featureFilter, validateStyleMin} from '@maplibre/maplibre-gl-style-spec'
import type {FillLayerSpecification, LayerSpecification, SourceSpecification, StyleSpecification} from 'maplibre-gl'
import {type LayerId, RISE_COLOR} from '../legend'

import {applyEstimate, ATTRIBUTION, buildStyle, selectionPaint, surfacePaint, applySegmentFilters, segmentFilters, trackFilters, visibleHighlight} from './style'
import {Manifest, TILES_BASE} from './manifest'
const SUN_CREDIT = 'Weather: <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo.com</a> (CC BY 4.0) · Trees: ETH Zurich, Lang et al. 2022 (CC BY 4.0)';
import {LIFT_COLOR, LIFT_LINE_COLOR, LIFT_NAME_COLOR, PISTE_LEGEND} from '../legend'
import {GRADE_COLORS} from './segments'
import {readProjectFile} from '../testSupport'

const STYLE_READS = JSON.parse(readProjectFile('../tools/basemap_style.json')) as {attributes: string[]; landuse: string[]};

const M: Manifest = {
    version: 'v1', tracks: 'v/v1/tracks.pmtiles', descents: 'v/v1/descents.json', heat: 'v/v1/heat.pmtiles',
    basemap: 'base/k/basemap.pmtiles', hillshade: 'base/k/hillshade.pmtiles',
    glyphs: 'assets/fonts/{fontstack}/{range}.pbf', sprite: 'assets/sprites/v4/light', built: '2026-12-06T12:00:00Z',
};

const layer = (s: ReturnType<typeof buildStyle>, id: string) => {
    const l = s.layers.find(x => x.id === id);
    if (!l) throw new Error(`no layer ${id}`);
    return l as LayerSpecification & { paint?: any; layout?: any; filter?: any };
};
/** The style with the Studio's marks (dividing lines, arrows) on it. */
const detailed = (m: Manifest, view: LayerId = 'piste', o: {segment?: string; highlight?: number[]; dimmed?: boolean;
    hidden?: number[]; hiddenSegments?: string[]} = {}) => buildStyle(m, view, 'en', null, o.segment ?? null, null, o.hidden ?? [],
    o.highlight ?? [], o.dimmed ?? false, undefined, o.hiddenSegments ?? [], true);
const visibility = (s: ReturnType<typeof buildStyle>, id: string) => layer(s, id).layout?.visibility ?? 'visible';
const url = (src: SourceSpecification) => (src as { url?: string }).url;

describe('buildStyle, basemap past the detail footprint', () => {
    const s = buildStyle(M, 'piste', 'hu');
    const index = (id: string) => s.layers.findIndex(l => l.id === id);

    it('overzooms the region tier from a second source on the same archive', () => {
        expect(s.sources['basemap-low']).toMatchObject({type: 'vector', url: url(s.sources.basemap), maxzoom: 10});
        expect(s.sources.basemap).not.toHaveProperty('maxzoom');
    });

    it('draws exactly the reduced copy, from zoom 11, between the background and the relief', () => {
        const low = s.layers.filter(l => 'source' in l && l.source === 'basemap-low');
        expect(low.map(l => l.id).sort()).toEqual([
            'low-boundaries', 'low-boundaries_country', 'low-earth', 'low-landcover', 'low-landuse_park',
            'low-landuse_urban_green', 'low-places_country', 'low-places_locality', 'low-places_region',
            'low-places_subplace', 'low-roads_highway', 'low-roads_major', 'low-roads_minor', 'low-roads_other',
            'low-roads_rail', 'low-water', 'low-water_river']);
        for (const l of low) expect(l.minzoom).toBeGreaterThanOrEqual(11);
        const lowGround = low.filter(l => l.type !== 'symbol');
        const firstFull = s.layers.findIndex(l => 'source' in l && l.source === 'basemap');
        for (const l of lowGround) {
            expect(index(l.id)).toBeGreaterThan(index(s.layers[0].id));
            expect(index(l.id)).toBeLessThan(index('winter-sports'));
            expect(index(l.id)).toBeLessThan(index('hillshade'));
            expect(index(l.id)).toBeLessThan(firstFull);
        }
        // Its labels sit under the full ones, which keeps the full ones when the two collide.
        const lowLabels = low.filter(l => l.type === 'symbol');
        const firstFullLabel = s.layers.findIndex(l => l.type === 'symbol' && 'source' in l && l.source === 'basemap');
        for (const l of lowLabels) expect(index(l.id)).toBeLessThan(firstFullLabel);
    });

    it('keeps the background beneath the low copy', () => {
        expect(s.layers[0].type).toBe('background');
    });

    it('has no low copy without a basemap', () => {
        const none = buildStyle({...M, basemap: undefined}, 'piste', 'hu');
        expect(none.sources['basemap-low']).toBeUndefined();
    });
});

describe('buildStyle, zoomed-out background map in a file of its own', () => {
    const TWO: Manifest = {...M, basemaplow: 'base/k/basemaplow.pmtiles'};
    /** What is drawn at a zoom in its order, whichever file it comes from. */
    const drawn = (s: StyleSpecification, z: number) => s.layers
        .filter(l => (l.minzoom ?? 0) <= z && z < (l.maxzoom ?? 25)).map(l => l.id.replace(/^far-/, ''));
    it.each([0, 5, 10.9, 11, 13, 16])('draws the same layers at zoom %s as from one file', z => {
        for (const view of ['piste', 'heat', 'sun'] as const) for (const huts of [undefined, 'v/v1/huts.json']) {
            const at = (m: Manifest) => drawn(buildStyle({...m, huts}, view, 'hu'), z);
            expect(at(TWO)).toEqual(at(M));
        }
    });
    it('asks the big file for no tile below zoom 11', () => {
        const s = buildStyle(TWO, 'piste', 'hu');
        for (const l of s.layers) if ('source' in l && l.source === 'basemap') expect(l.minzoom).toBeGreaterThanOrEqual(11);
        for (const l of s.layers) if (l.id.startsWith('far-')) expect(l).toMatchObject({source: 'basemap-low', maxzoom: 11});
        expect(url(s.sources['basemap-low'])).toBe(`pmtiles://${TILES_BASE}/base/k/basemaplow.pmtiles`);
        expect(url(s.sources.basemap)).toBe(`pmtiles://${TILES_BASE}/base/k/basemap.pmtiles`);
        expect(validateStyleMin(s)).toEqual([]);
    });
    it('reads nothing that the small file leaves out', () => {
        const fields: Record<string, Set<string>> = {}, kinds = new Set<string>();
        const walk = (x: unknown, layer: string): void => {
            if (Array.isArray(x)) {
                const [op, name, ...rest] = x;
                if (['get', 'has', '!has', 'in', '!in', '==', '!=', '<', '>', '<=', '>='].includes(op) && typeof name === 'string') {
                    (fields[layer] ??= new Set()).add(name);
                    if (layer === 'landuse' && name === 'kind') rest.forEach(k => kinds.add(k as string));
                    if (op !== 'get' && op !== 'has') return;
                }
                // ['==', ['get', 'kind'], 'park']
                if (layer === 'landuse' && op === '==' && JSON.stringify(name) === '["get","kind"]') rest.forEach(k => kinds.add(k as string));
                x.forEach(y => walk(y, layer));
            } else if (x && typeof x === 'object') Object.values(x).forEach(y => walk(y, layer));
        };
        for (const lang of ['hu', 'en'] as const) for (const view of ['piste', 'heat'] as const) {
            for (const l of buildStyle(TWO, view, lang).layers) {
                if ('source' in l && l.source === 'basemap-low') walk([l.filter, l.paint, l.layout], l['source-layer']!);
            }
        }
        expect(kinds).toContain('forest');
        expect(STYLE_READS.landuse).toEqual(expect.arrayContaining([...kinds]));
        const read = new Set(Object.values(fields).flatMap(f => [...f]));
        read.delete('$type');
        expect(read).toContain('name:hu');
        expect(STYLE_READS.attributes).toEqual(expect.arrayContaining([...read]));
    });
});

describe('buildStyle, piste view', () => {
    const s = buildStyle(M, 'piste', 'hu');

    it('reads every archive through the pmtiles protocol', () => {
        for (const [id, key] of [['basemap', 'basemap'], ['hillshade', 'hillshade'], ['tracks', 'tracks'], ['heat', 'heat']] as const) {
            expect(url(s.sources[id])).toBe(`pmtiles://${TILES_BASE}/${M[key]}`);
        }
        expect(s.sources.hillshade).toMatchObject({type: 'raster-dem', encoding: 'terrarium'});
        expect(s.sources.heat).toMatchObject({type: 'raster', tileSize: 512});
    });

    it('serves glyphs and sprite from the tile host', () => {
        expect(s.glyphs).toBe(`${TILES_BASE}/${M.glyphs}`);
        expect(s.sprite).toBe(`${TILES_BASE}/${M.sprite}`);
    });

    it('colours pieces by steepness class with the legend colours', () => {
        const colours = PISTE_LEGEND.flatMap(g => g.items.map(i => i.color));
        expect(colours).toHaveLength(8);
        const expr = layer(s, 'pieces-piste').paint['line-color'];
        expect(expr.slice(0, 2)).toEqual(['match', ['get', 'c']]);
        for (let c = 0; c < 8; c++) {
            expect(expr[2 + 2 * c]).toBe(c);
            expect(expr[3 + 2 * c]).toBe(colours[c]);
        }
    });

    it('draws a rise in its own colour, not as a shade or a lift', () => {
        for (const id of ['pieces-piste', 'highlight-piste']) {
            const expr = layer(s, id).paint['line-color'];
            expect(expr.slice(-3)).toEqual([9, RISE_COLOR, expr[3]]);
        }
    });

    it('splits lifts from pistes', () => {
        expect(layer(s, 'pieces-lifts').filter).toEqual(['==', ['get', 'c'], 8]);
        expect(layer(s, 'pieces-piste').filter).toEqual(['!=', ['get', 'c'], 8]);
        expect(layer(s, 'pieces-lifts').paint['line-color']).toBe(LIFT_COLOR);
        expect(layer(s, 'pieces-lifts').paint['line-dasharray']).toEqual([2, 2]);
    });

    it('hides the heat map', () => {
        expect(visibility(s, 'heat')).toBe('none');
        expect(visibility(s, 'pieces-piste')).toBe('visible');
    });

    it('has every layer later tasks use', () => {
        for (const id of ['descents-hit', 'pieces-casing', 'pieces-lifts', 'pieces-piste', 'descent-selected', 'heat',
            'hillshade', 'ski-areas-clusters', 'ski-areas-points', 'ski-areas-count', 'ski-areas-names', 'resort-names']) layer(s, id);
    });

    it('dims every other descent while one is selected', () => {
        const sel = buildStyle(M, 'piste', 'hu', 42);
        for (const id of ['pieces-piste', 'pieces-casing', 'pieces-lifts']) {
            expect(layer(s, id).paint['line-opacity']).not.toEqual(expect.arrayContaining(['case']));
            expect((sel.layers.find(l => l.id === id) as any).paint['line-opacity'])
                .toEqual(['case', ['==', ['get', 'd'], 42], expect.any(Number), 0.3]);
        }
        expect(selectionPaint(null)['pieces-piste']).toBe(1);
        expect(selectionPaint(7)['pieces-casing']).toEqual(['case', ['==', ['get', 'd'], 7], 0.92, 0.3]);
    });

    it('leaves hidden descents out of every descent layer, and changes nothing without any', () => {
        const ids = ['descent-selected', 'pieces-casing', 'pieces-lifts', 'pieces-piste', 'descents-hit'];
        const none = buildStyle(M, 'piste', 'hu', null, null, null, []);
        expect(none.layers).toEqual(buildStyle(M, 'piste', 'hu').layers);
        const hid = buildStyle(M, 'piste', 'hu', null, null, null, [4, 9]);
        const notHidden = ['!', ['in', ['get', 'd'], ['literal', [4, 9]]]];
        for (const id of ids) {
            const f = (hid.layers.find(l => l.id === id) as any).filter;
            expect(f[0] === 'all' ? f.at(-1) : f).toEqual(notHidden);
        }
        expect((hid.layers.find(l => l.id === 'pieces-casing') as any).filter).toEqual(notHidden);
        expect((hid.layers.find(l => l.id === 'pieces-piste') as any).filter)
            .toEqual(['all', ['!=', ['get', 'c'], 8], notHidden]);
        expect('filter' in (none.layers.find(l => l.id === 'pieces-casing') as any)).toBe(false);
    });

    it('selects no descent until one is tapped', () => {
        expect(layer(s, 'descent-selected').filter).toEqual(['==', ['get', 'd'], -1]);
        expect(buildStyle(M, 'piste', 'hu', 42).layers.find(l => l.id === 'descent-selected'))
            .toMatchObject({filter: ['==', ['get', 'd'], 42]});
    });

    it('draws the light winter basemap with labels above the tracks', () => {
        expect(layer(s, 'earth').paint['fill-color']).toBe('#f6f8fb');
        const ids = s.layers.map(l => l.id);
        expect(ids.indexOf('hillshade')).toBeLessThan(ids.indexOf('pieces-casing'));
        expect(ids.indexOf('places_locality')).toBeGreaterThan(ids.indexOf('pieces-piste'));
        expect(ids.indexOf('ski-areas-points')).toBeGreaterThan(ids.indexOf('places_locality'));
    });

    it('labels places in Hungarian, falling back to the local name', () => {
        const text = JSON.stringify(layer(s, 'places_locality').layout['text-field']);
        expect(text).toContain('"name:hu"');
        expect(text).toContain('["get","name"]');
    });
});

describe('buildStyle, heat view', () => {
    const s = buildStyle(M, 'heat', 'en');
    it('shows the heat map and hides the pistes', () => {
        expect(visibility(s, 'heat')).toBe('visible');
        for (const id of ['pieces-piste', 'pieces-casing', 'pieces-lifts', 'descent-selected', 'descents-hit']) {
            expect(visibility(s, id)).toBe('none');
        }
    });
    it('uses the dark flavour and English labels', () => {
        expect(layer(s, 'earth').paint['fill-color']).not.toBe('#f6f8fb');
        expect(JSON.stringify(layer(s, 'places_locality').layout['text-field'])).toContain('"name:en"');
    });
});

describe('buildStyle without basemap', () => {
    const {basemap: _b, hillshade: _h, heat: _x, ...minimal} = M;
    const s = buildStyle(minimal, 'piste', 'hu');
    it('still draws the tracks over a plain background', () => {
        expect(Object.keys(s.sources).sort()).toEqual(['resort-names', 'ski-areas', 'tracks']);
        expect(s.layers[0]).toMatchObject({id: 'background', type: 'background'});
        layer(s, 'pieces-piste');
        expect(s.layers.some(l => 'source' in l && ['basemap', 'hillshade', 'heat'].includes(l.source as string))).toBe(false);
    });
});

describe('attribution', () => {
    it('credits OpenStreetMap, OpenSkiData and Copernicus across the sources', () => {
        const all = Object.values(buildStyle(M, 'piste', 'en').sources)
            .map(s => (s as { attribution?: string }).attribution ?? '').join(' ');
        for (const name of ['OpenStreetMap', 'OpenSkiData', 'Copernicus']) expect(all).toContain(name);
    });
    it('credits OpenStreetMap and OpenSkiData without a basemap', () => {
        const {basemap: _b, hillshade: _h, ...minimal} = M;
        const tracks = (buildStyle(minimal, 'piste', 'en').sources.tracks as { attribution?: string }).attribution ?? '';
        expect(tracks).toContain('OpenStreetMap');
        expect(tracks).toContain('OpenSkiData');
    });
    it('credits everybody OpenSkiData names, once: MapLibre drops an attribution that another one contains', () => {
        for (const name of ['OpenSkiMap.org', 'Skimap.org', 'Who’s On First', 'Mapterhorn']) expect(ATTRIBUTION.europe).toContain(name);
        expect(ATTRIBUTION.tracks).toContain(ATTRIBUTION.europe);
    });
    it('opens every credit in a new tab: another site does not load inside an embedded map', () => {
        const links = Object.values(ATTRIBUTION).join(' ').match(/<a [^>]*>/g) ?? [];
        expect(links.length).toBeGreaterThan(0);
        for (const a of links) expect(a).toContain('target="_blank" rel="noopener"');
    });
});

const MS: Manifest = {...M, surface: 'v/v1/surface.pmtiles', segments: 'v/v1/segments.pmtiles', segstats: 'v/v1/segments.json'};
const SURFACE_IDS = ['surface-wash', 'surface-contours', 'segment-breaks', 'segments-dim',
    'segment-selected-casing', 'segment-selected', 'segment-tilt-halo', 'segment-tilt-casing', 'segment-tilt', 'segment-tilt-chevrons', 'segment-way',
    'segment-way-selected', 'segments-hit'];

describe('buildStyle, segment surfaces with every mark (the Studio)', () => {
    const s = detailed(MS);
    const ids = s.layers.map(l => l.id);

    it('adds the surface layers after the tracks and before the labels, in order', () => {
        const at = SURFACE_IDS.map(id => ids.indexOf(id));
        expect(at.every(i => i >= 0)).toBe(true);
        expect([...at].sort((a, b) => a - b)).toEqual(at);
        expect(at[0]).toBeGreaterThan(ids.indexOf('pieces-piste'));
        expect(at[at.length - 1]).toBeLessThan(ids.indexOf('places_locality'));
    });

    it('reads the surface and segments archives', () => {
        expect(url(s.sources.surface)).toBe(`pmtiles://${TILES_BASE}/${MS.surface}`);
        expect(url(s.sources.segments)).toBe(`pmtiles://${TILES_BASE}/${MS.segments}`);
        expect(s.sources.surface).toMatchObject({type: 'raster', tileSize: 512});
        expect(s.sources['segment-tilt']).toMatchObject({type: 'geojson'});
    });

    it('marks flat ground with its own dashes and no edge, over the wash and under the contours', () => {
        expect(ids.filter(id => id.startsWith('segment-flat'))).toEqual(['segment-flat']);
        const l = layer(s, 'segment-flat') as FillLayerSpecification;
        expect(l).toMatchObject({source: 'segments', 'source-layer': 'segments', filter: ['==', ['get', 'f'], 1]});
        expect(ids.indexOf('segment-flat')).toBeGreaterThan(ids.indexOf('surface-wash'));
        expect(ids.indexOf('segment-flat')).toBeLessThan(ids.indexOf('surface-contours'));
        expect(l.paint?.['fill-pattern']).toBe('flat-ground');
    });
    it('fills a slope section whose grade was set by hand in its grade colour, under the contours', () => {
        expect(ids.indexOf('segment-grade')).toBe(ids.indexOf('surface-wash') + 1);
        expect(ids.indexOf('segment-grade')).toBeLessThan(ids.indexOf('surface-contours'));
        const l = layer(s, 'segment-grade') as FillLayerSpecification;
        expect(l.source).toBe('segments');
        expect(l['source-layer']).toBe('segments');
        expect(l.filter).toEqual(['has', 'g']);
        expect(l.paint?.['fill-color']).toEqual(['match', ['get', 'g'], 0, GRADE_COLORS[0], 1, GRADE_COLORS[1], GRADE_COLORS[2]]);
        expect(l.paint?.['fill-opacity']).toBe(0.82);
        expect(l.minzoom).toBe(14);
    });

    it('fades the hand-set grade with the shading while a recorded track is shown', () => {
        const shown = detailed(MS, 'piste', {highlight: [7]});
        expect(layer(shown, 'segment-grade').paint['fill-opacity']).toBe(0.25);
        expect(layer(s, 'segment-grade').paint['fill-opacity']).toBe(0.82);
    });

    it('fades the wash in from zoom 14', () => {
        const w = layer(s, 'surface-wash') as any;
        expect(w.minzoom).toBe(14);
        expect(w.paint['raster-opacity']).toEqual(['interpolate', ['linear'], ['zoom'], 14, 0, 14.6, 1]);
        expect(w.paint['raster-resampling']).toBe('linear');
    });

    it('fades the wash and the contours far back while a recorded track is shown, so its lines stand out', () => {
        const shown = detailed(MS, 'piste', {highlight: [7]});
        expect((layer(shown, 'surface-wash') as any).paint['raster-opacity'])
            .toEqual(['interpolate', ['linear'], ['zoom'], 14, 0, 14.6, 0.15]);
        expect(layer(shown, 'surface-contours').paint['line-opacity']).toBe(0.25);
        // the same values the map sets live when Show is pressed or released
        expect(surfacePaint(true, true)).toEqual({
            'surface-wash': ['raster-opacity', ['interpolate', ['linear'], ['zoom'], 14, 0, 14.6, 0.15]],
            'surface-contours': ['line-opacity', 0.25],
            'segment-grade': ['fill-opacity', 0.25],
            'segment-flat': ['fill-opacity', 0.2],
            'eu-runs': ['line-opacity', 0.3],
            'eu-pieces': ['line-opacity', 0.3],
            'eu-covered': ['line-opacity', 0.3],
        });
        expect(surfacePaint(false, true)).toEqual({
            'surface-wash': ['raster-opacity', ['interpolate', ['linear'], ['zoom'], 14, 0, 14.6, 1]],
            'surface-contours': ['line-opacity', 0.8],
            'segment-grade': ['fill-opacity', 0.82],
            'segment-flat': ['fill-opacity', 1],
            'eu-runs': ['line-opacity', 0.85],
            'eu-pieces': ['line-opacity', 0.9],
            'eu-covered': ['line-opacity', 0.9],
        });
    });

    it('draws the 5 m contours as thin dark lines without a white casing, apart from the white thin-data hatching', () => {
        const c = layer(s, 'surface-contours').paint;
        expect(c['line-color']).toBe('#1f2735');
        expect(c['line-opacity']).toBe(0.8);
        // legible on a phone: never under 0.9 px, and wider as the map zooms in
        expect(c['line-width']).toEqual(['interpolate', ['linear'], ['zoom'],
            14, ['case', ['==', ['get', 'm'], 1], 1.4, 0.9], 17, ['case', ['==', ['get', 'm'], 1], 2.4, 1.4]]);
        expect(ids).not.toContain('surface-contours-casing');
    });

    it('fades the hillshade where the measured surface takes over', () => {
        expect(layer(s, 'hillshade').paint['hillshade-exaggeration'])
            .toEqual(['interpolate', ['linear'], ['zoom'], 13, 0.35, 14.6, 0.08]);
        expect(layer(buildStyle(M, 'piste', 'en'), 'hillshade').paint['hillshade-exaggeration']).toBe(0.35);
    });

    it('has no surface layers or sources without the manifest keys', () => {
        const p = detailed(M);
        for (const id of SURFACE_IDS) expect(p.layers.some(l => l.id === id)).toBe(false);
        for (const id of ['surface', 'segments', 'segment-tilt']) expect(p.sources[id]).toBeUndefined();
    });

    it('dims all but the selected segment', () => {
        const sel = detailed(MS, 'piste', {segment: 'k-3'});
        expect(layer(sel, 'segments-dim').filter).toEqual(['!=', ['get', 'id'], 'k-3']);
        expect(layer(sel, 'segments-dim').paint['fill-color']).toBe('#f6f8fc');
        expect(layer(sel, 'segments-dim').paint['fill-opacity']).toBe(0.6);
        expect(layer(s, 'segments-dim').paint['fill-opacity']).toBe(0);
        expect(layer(sel, 'segment-selected').filter).toEqual(['==', ['get', 'id'], 'k-3']);
        expect(layer(sel, 'segment-selected-casing').filter).toEqual(['==', ['get', 'id'], 'k-3']);
        expect(layer(s, 'segment-selected').filter).toEqual(['==', ['get', 'id'], '']);
        expect(layer(s, 'segment-selected').paint['line-color']).toBe('#ffffff');
        expect(layer(s, 'segment-selected').paint['line-width']).toBe(2);
        expect(layer(s, 'segment-selected-casing').paint['line-width']).toBe(5);
    });

    it('draws the tilt as a band outside the low edge, white under dark under yellow, with chevrons on it', () => {
        const ids = ['segment-tilt-halo', 'segment-tilt-casing', 'segment-tilt', 'segment-tilt-chevrons'];
        expect(s.layers.filter(l => l.id.includes('tilt')).map(l => l.id)).toEqual(ids);
        const at = (id: string, prop: string, props: object, kind: 'paint' | 'layout' = 'paint') =>
            (createExpression((layer(s, id)[kind] as Record<string, unknown>)[prop]).value as {evaluate: (g: object, f: object) => unknown})
                .evaluate({zoom: 15}, {type: 2, properties: props});
        expect(ids.slice(0, 3).map(id => at(id, 'line-width', {s: 1, w: 20}))).toEqual([27, 23.5, 20]);
        for (const id of ids.slice(0, 3)) { // right of the line is positive for MapLibre
            expect(at(id, 'line-offset', {s: 1, w: 20})).toBe(9);
            expect(at(id, 'line-offset', {s: -1, w: 20})).toBe(-9);
        }
        expect(at(ids[3], 'icon-image', {s: -1, w: 20}, 'layout')).toBe('tilt-left');
        expect(layer(s, ids[3]).layout).toMatchObject({'symbol-placement': 'line', 'icon-allow-overlap': true});
        expect(s.sources['segment-tilt']).toMatchObject({type: 'geojson'});
    });

    it('draws the way people ski from the arrows tile layer, from zoom 15, turned with the map', () => {
        expect(layer(s, 'segment-way')).toMatchObject({type: 'symbol', source: 'segments', 'source-layer': 'arrows', minzoom: 15,
            layout: {'icon-rotate': ['get', 'b'], 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true}});
        const image = () => createExpression(layer(s, 'segment-way').layout['icon-image'])
            .value as {evaluate: (g: object, f: object) => unknown};
        const name = (props: object) => String(image().evaluate({zoom: 15}, {type: 1, properties: props}));
        expect(name({k: 'a'})).toBe('way-arrow-dark');
        expect(name({k: 'a', w: 1})).toBe('way-arrow-white');
        expect(name({k: '2', w: 1})).toBe('way-two-white');
        expect(name({k: 'u'})).toBe('way-chevron-dark');
    });

    it('keeps every arrow dark while the shades are faded, so none is lost on the pale ground', () => {
        for (const faded of [detailed(MS, 'piste', {segment: 'k-3'}), detailed(MS, 'piste', {dimmed: true})]) {
            const image = createExpression(layer(faded, 'segment-way').layout['icon-image'])
                .value as {evaluate: (g: object, f: object) => unknown};
            expect(String(image.evaluate({zoom: 15}, {type: 1, properties: {k: 'a', w: 1}}))).toBe('way-arrow-dark');
        }
    });

    it('hides an arrow on a segment shorter on screen than 1.5 arrows, never a chevron', () => {
        const keep = (props: object, zoom: number) => featureFilter(layer(s, 'segment-way').filter as never)
            .filter({zoom}, {type: 1, properties: props} as never);
        expect(keep({k: 'a', len: 30}, 15)).toBe(false);
        expect(keep({k: 'a', len: 60}, 15)).toBe(true);
        expect(keep({k: 'a', len: 30}, 16)).toBe(true);
        expect(keep({k: '2', len: 12}, 17)).toBe(true);
        expect(keep({k: 'u'}, 15)).toBe(true);
        expect(keep({k: 'x', len: 500}, 15)).toBe(false); // hubs have no feature; unknown kinds draw nothing
    });

    it('shows the selected arrow larger, with its white edge, from zoom 14 and at any length', () => {
        const sel = layer(detailed(MS, 'piste', {segment: 'k-3'}), 'segment-way-selected');
        expect(sel).toMatchObject({type: 'symbol', source: 'segments', 'source-layer': 'arrows', minzoom: 14,
            filter: ['==', ['get', 'id'], 'k-3']});
        expect(JSON.stringify(sel.layout['icon-image'])).toContain('selected');
        expect(sel.layout['icon-size']).toBeGreaterThan(1);
        expect(layer(s, 'segment-way-selected').filter).toEqual(['==', ['get', 'id'], '']);
    });

    it('is a valid style', () => {
        const got = validateStyleMin(detailed(MS, 'piste', {segment: 'k-3'}) as never)
            .filter(e => /segment-(way|tilt)/.test(e.message));
        expect(got).toEqual([]);
    });

    it('has an invisible fill to tap', () => {
        expect(layer(s, 'segments-hit')).toMatchObject({type: 'fill', paint: {'fill-opacity': 0}});
    });

    it('hides the surface in the heat view', () => {
        const h = detailed(MS, 'heat');
        for (const id of SURFACE_IDS) expect(visibility(h, id)).toBe('none');
        for (const id of SURFACE_IDS) expect(visibility(s, id)).toBe('visible');
    });
});

describe('buildStyle, slope sections on the public map', () => {
    const s = buildStyle(MS, 'piste', 'hu');
    const ids = (x: StyleSpecification) => x.layers.map(l => l.id);
    const draws = (x: StyleSpecification, id: string, type: number, properties: Record<string, unknown>) =>
        featureFilter(layer(x, id).filter ?? true).filter({zoom: 15} as never, {type, properties} as never);

    it('the veil over the other sections has no soft edges: they would lie twice where two meet, as white seams', () => {
        expect(layer(buildStyle(MS, 'piste', 'hu', null, 'k-3'), 'segments-dim').paint).toMatchObject({'fill-opacity': 0.6, 'fill-antialias': false});
    });
    it('covers the recorded lines behind a section, and draws no dividing lines or arrows', () => {
        for (const id of ['segment-breaks', 'segment-way']) expect(ids(s)).not.toContain(id);
        for (const id of ['segment-flat', 'segment-tilt', 'segment-way-selected', 'segment-selected']) expect(ids(s)).toContain(id);
        expect(ids(s).indexOf('segment-ground')).toBeGreaterThan(ids(s).indexOf('pieces-piste'));
        expect(ids(s).indexOf('segment-ground')).toBe(ids(s).indexOf('surface-wash') - 1);
        expect(layer(s, 'segment-ground')).toMatchObject({type: 'fill', source: 'segments', 'source-layer': 'segments', minzoom: 14,
            paint: {'fill-color': '#f6f8fb', 'fill-opacity': 1, 'fill-antialias': false}});
    });
    it('draws a height line every 10 m, over the colours and under a lift line and the selection', () => {
        const order = ids(buildStyle({...MS, europe: 'v/v1/europe.pmtiles'}, 'piste', 'hu'));
        const lines = [2400, 2405, 2410, 2425, 2450].filter(e => draws(s, 'surface-contours', 2, {e, m: e % 25 === 0 ? 1 : 0}));
        expect(lines).toEqual([2400, 2410, 2450]);
        // every fifth one is thicker, so that the lines can be counted
        const thick = ['==', ['%', ['get', 'e'], 50], 0];
        expect(layer(s, 'surface-contours').paint['line-width']).toEqual(['interpolate', ['linear'], ['zoom'],
            14, ['case', thick, 1.4, 0.9], 17, ['case', thick, 2.4, 1.4]]);
        expect(layer(s, 'surface-contours').paint['line-color']).toBe('#1f2735');
        expect(layer(detailed(MS), 'surface-contours').filter).toBeUndefined();
        for (const below of ['segment-ground', 'surface-wash', 'segment-grade', 'segment-flat']) {
            expect(order.indexOf('surface-contours'), `over ${below}`).toBeGreaterThan(order.indexOf(below));
        }
        for (const above of ['segments-dim', 'lift-lines', 'segment-selected-casing', 'highlight-casing']) {
            expect(order.indexOf('surface-contours'), `under ${above}`).toBeLessThan(order.indexOf(above));
        }
        expect(visibility(buildStyle(MS, 'heat', 'hu'), 'surface-contours')).toBe('none');
        expect(layer(buildStyle(MS, 'piste', 'hu', 7), 'surface-contours').paint['line-opacity']).toBe(0.25);
    });
    it('keeps a lift line in one piece where it crosses a section, and its recorded rides behind it', () => {
        const order = ids(buildStyle({...MS, europe: 'v/v1/europe.pmtiles'}, 'piste', 'hu'));
        expect(order.filter(id => id === 'lift-lines')).toHaveLength(1);
        for (const below of ['segment-ground', 'surface-wash', 'segment-grade', 'segment-flat', 'segments-dim']) {
            expect(order.indexOf('lift-lines'), `over ${below}`).toBeGreaterThan(order.indexOf(below));
        }
        for (const above of ['segment-selected-casing', 'segment-way-selected', 'highlight-casing', 'run-names', 'lift-names']) {
            expect(order.indexOf('lift-lines'), `under ${above}`).toBeLessThan(order.indexOf(above));
        }
        expect(order.indexOf('pieces-lifts')).toBeLessThan(order.indexOf('segment-ground'));
    });
    it('draws a lift line dark enough to read on the slope colours, and as before in the Studio', () => {
        const eu = {...MS, europe: 'v/v1/europe.pmtiles'};
        expect(layer(buildStyle(eu, 'piste', 'hu'), 'lift-lines').paint['line-color']).toBe(LIFT_NAME_COLOR);
        expect(layer(detailed(eu), 'lift-lines').paint['line-color']).toBe(LIFT_LINE_COLOR);
        expect(layer(buildStyle(eu, 'piste', 'hu', null, 'k-3'), 'lift-lines').paint['line-opacity']).toBe(0.35);
    });
    it('shows the colours in full, and fades them under a shown track', () => {
        expect(surfacePaint(false)['surface-wash']).toEqual(['raster-opacity', 1]);
        expect(surfacePaint(true)['surface-wash']).toEqual(['raster-opacity', 0.15]);
        expect(layer(s, 'surface-wash').paint['raster-opacity']).toBe(1);
    });
    it('draws a tapped recorded run above the sections, whose colours step back', () => {
        const f = trackFilters(7)['highlight-piste'];
        expect(featureFilter(f as never).filter({zoom: 15} as never, {type: 2, properties: {d: 7, c: 3}} as never)).toBe(true);
        const tapped = buildStyle(MS, 'piste', 'hu', 7);
        for (const id of ['highlight-casing', 'highlight-piste']) {
            expect(draws(tapped, id, 2, {d: 7, c: 3}), id).toBe(true);
            expect(draws(tapped, id, 2, {d: 8, c: 3}), id).toBe(false);
            expect(ids(tapped).indexOf(id), id).toBeGreaterThan(ids(tapped).indexOf('segment-ground'));
        }
        expect(layer(tapped, 'surface-wash').paint['raster-opacity']).toBe(0.15);
        expect(ids(tapped).indexOf('descent-selected')).toBeLessThan(ids(tapped).indexOf('segment-ground'));
    });
    it('keeps the colours of a selected section in full', () => {
        expect(layer(buildStyle(MS, 'piste', 'hu', null, 'k-3'), 'surface-wash').paint['raster-opacity']).toBe(1);
    });
    it('hides the ground in the heat and sun views', () => {
        for (const view of ['heat', 'sun'] as const) {
            expect(visibility(buildStyle({...MS, sun: 'v/v1/sun.bin'}, view, 'hu'), 'segment-ground')).toBe('none');
        }
        expect(visibility(s, 'segment-ground')).toBe('visible');
    });
    it('takes the ground of a hidden section away', () => {
        const h = buildStyle(MS, 'piste', 'hu', null, null, null, [], [], false, undefined, ['k-1']);
        expect(draws(h, 'segment-ground', 3, {id: 'k-1'})).toBe(false);
        expect(draws(h, 'segment-ground', 3, {id: 'k-2'})).toBe(true);
        expect(layer(s, 'segment-ground').filter).toBeUndefined();
    });
    it('covers nothing in a build without steepness colours', () => {
        const {surface: _s, ...without} = MS;
        expect(ids(buildStyle(without, 'piste', 'hu'))).not.toContain('segment-ground');
    });
    it('is a valid style', () => {
        expect(validateStyleMin(buildStyle(MS, 'piste', 'hu', 7, 'k-3', null, [4], [9], false, undefined, ['k-1']))).toEqual([]);
    });
});

describe('buildStyle with every mark, as before the calmer map', () => {
    const {basemap: _b, ...all} = {...MS, europe: 'v/v1/europe.pmtiles', sun: 'v/v1/sun.bin'};
    it.each([['plain', {}], ['hidden', {hidden: [4], hiddenSegments: ['k-1']}], ['a lit track', {highlight: [7]}]] as const)(
        'draws the same layers: %s', (_name, o) => {
            expect(detailed(all, 'piste', {...o} as Parameters<typeof detailed>[2]).layers.map(l => JSON.stringify(l))).toMatchSnapshot();
        });
});

describe('buildStyle, sun view', () => {
    const MSUN: Manifest = {...M, sun: 'v/v1/sun.bin', segments: 'v/v1/segments.pmtiles', surface: 'v/v1/surface.pmtiles'};
    const s = buildStyle(MSUN, 'sun', 'en', null, null, 4);
    const piste = buildStyle(M, 'piste', 'en');

    it('shows the sun layers and the neutral runs, hides the piste colours and the taps for descents', () => {
        for (const id of ['sun-pieces', 'sun-casing', 'sun-hit', 'sun-selected', 'pieces-neutral']) expect(visibility(s, id)).toBe('visible');
        for (const id of ['pieces-piste', 'descents-hit', 'descent-selected', 'surface-wash', 'segment-way-selected']) {
            expect(visibility(s, id)).toBe('none');
        }
    });
    it('still knows the slope under a finger, for its snow', () => {
        const eu = {...MSUN, europe: 'v/v1/europe.pmtiles'};
        for (const recorded of [true, false]) {
            const v = buildStyle(eu, 'sun', 'en', null, null, 4, [], [], false, undefined, [], false, null, recorded);
            expect(visibility(v, 'eu-runs-hit')).toBe('visible');
            expect(visibility(v, 'segments-hit')).toBe(recorded ? 'visible' : 'none');
            expect(visibility(v, 'eu-covered-hit')).toBe('visible');
        }
    });
    it('carries an empty sun source with the weather and tree credits', () => {
        expect(s.sources.sun).toMatchObject({type: 'geojson', attribution: SUN_CREDIT});
        expect(ATTRIBUTION.sun).toBe(SUN_CREDIT);
    });
    it('colours the steps from shade to the light under the clouds, with a white casing and a wide invisible hit line', () => {
        expect(JSON.stringify(layer(s, 'sun-pieces').paint['line-color'])).toBe(
            JSON.stringify(['interpolate', ['linear'], ['coalesce', ['feature-state', 'lit'], 0], 0, '#2f5fa8',
                1, ['interpolate', ['linear'], ['coalesce', ['feature-state', 'tone'], 0], 0, '#f2a93b', 1, '#e8c98c', 2, '#9aa4b2']]));
        expect(layer(s, 'sun-pieces')).toMatchObject({source: 'sun-light', layout: {'line-cap': 'round'}});
        expect(s.sources['sun-light']).toMatchObject({type: 'geojson', tolerance: 0});
        expect(layer(s, 'sun-casing').paint['line-color']).toBe('#ffffff');
        expect(layer(s, 'sun-hit').paint).toMatchObject({'line-opacity': 0, 'line-width': 16});
        expect(layer(s, 'sun-selected').filter).toEqual(['==', ['get', 'e'], 4]);
        expect(layer(s, 'pieces-neutral')).toMatchObject({'source-layer': 'descents', paint: {'line-color': '#b9c1ce'}});
    });
    it('draws the sun layers above the neutral runs', () => {
        const ids = s.layers.map(l => l.id);
        expect(ids.indexOf('sun-casing')).toBeGreaterThan(ids.indexOf('pieces-neutral'));
        expect(ids.indexOf('sun-selected')).toBeLessThan(ids.indexOf('sun-casing'));
        expect(ids.indexOf('sun-hit')).toBeGreaterThan(ids.indexOf('sun-pieces'));
    });
    it('uses the light basemap', () => {
        expect(layer(s, 'earth').paint['fill-color']).toBe('#f6f8fb');
    });
    it('shows the sun layers with only the European sun file', () => {
        const eu = buildStyle({...M, suneu: 'v/v1/sun-eu.bin'}, 'sun', 'en');
        expect(eu.sources.sun).toBeDefined();
        expect(visibility(eu, 'sun-pieces')).toBe('visible');
        expect(visibility(eu, 'pieces-piste')).toBe('none');
    });
    it('behaves as piste without sun data', () => {
        const without = buildStyle(M, 'sun', 'en');
        expect(JSON.stringify(without)).toBe(JSON.stringify(piste));
        expect(without.sources.sun).toBeUndefined();
        expect(without.layers.find(l => l.id.startsWith('sun-'))).toBeUndefined();
    });
    it('hides the sun layers in the piste view', () => {
        const p = buildStyle(MSUN, 'piste', 'en');
        for (const id of ['sun-pieces', 'sun-casing', 'sun-hit', 'sun-selected', 'pieces-neutral']) expect(visibility(p, id)).toBe('none');
        expect(visibility(p, 'pieces-piste')).toBe('visible');
    });
});

describe('buildStyle, European estimates', () => {
    const EU: Manifest = {...M, surface: 'v/v1/surface.pmtiles', segments: 'v/v1/segments.pmtiles',
        europe: 'v/v1/europe.pmtiles', euhillshade: 'europe/hillshade/v1/{z}/{x}/{y}.png'};
    const EU_LAYERS = ['eu-runs', 'eu-pieces', 'eu-runs-hit'];

    it('reads the europe archive and draws the three layers in the piste view', () => {
        const s = buildStyle(EU, 'piste', 'en');
        expect(url(s.sources.europe)).toBe(`pmtiles://${TILES_BASE}/v/v1/europe.pmtiles`);
        expect(layer(s, 'eu-runs')).toMatchObject({type: 'line', source: 'europe', 'source-layer': 'eu_runs', maxzoom: 12});
        expect(layer(s, 'eu-pieces')).toMatchObject({type: 'line', source: 'europe', 'source-layer': 'eu_pieces', minzoom: 12});
        expect(layer(s, 'eu-runs-hit')).toMatchObject({source: 'europe', 'source-layer': 'eu_runs'});
        expect(layer(s, 'eu-runs-hit').paint).toMatchObject({'line-opacity': 0, 'line-width': 18});
        for (const id of EU_LAYERS) expect(visibility(s, id)).toBe('visible');
    });

    it('hides them in the heat and sun views', () => {
        for (const view of ['heat', 'sun'] as const) {
            const s = buildStyle({...EU, sun: 'v/v1/sun.bin'}, view, 'en');
            for (const id of ['eu-runs', 'eu-pieces']) expect(visibility(s, id)).toBe('none');
        }
    });

    it('dashes the pieces, so an estimate never looks measured', () => {
        expect(layer(buildStyle(EU, 'piste', 'en'), 'eu-pieces').paint['line-dasharray']).toEqual([2, 1]);
        expect(layer(buildStyle(EU, 'piste', 'en'), 'eu-runs').paint['line-dasharray']).toEqual([2, 1]);
    });

    it('colours by grade with the legend steps', () => {
        const s = buildStyle(EU, 'piste', 'en');
        const colours = PISTE_LEGEND.flatMap(g => g.items.map(i => i.color));
        expect(layer(s, 'eu-runs').paint['line-color']).toEqual(['step', ['get', 'avg'], colours[0], 10, colours[1], 18,
            colours[2], 25, colours[3], 30, colours[4], 35, colours[5], 40, colours[6], 50, colours[7]]);
        expect(layer(s, 'eu-pieces').paint['line-color'][1]).toEqual(['get', 'g']);
    });

    it('draws them under every measured layer', () => {
        const s = buildStyle(EU, 'piste', 'en');
        const index = (id: string) => s.layers.findIndex(l => l.id === id);
        const measured = ['pieces-casing', 'pieces-piste', 'surface-wash', 'segments-dim', 'segments-hit', 'descents-hit']
            .map(index).filter(i => i >= 0);
        expect(measured.length).toBeGreaterThan(4);
        for (const id of EU_LAYERS) expect(index(id)).toBeLessThan(Math.min(...measured));
    });

    describe('a tapped run', () => {
        const style = (estimate: string | null) => buildStyle(EU, 'piste', 'en', null, null, null, [], [], false, undefined, [], false, estimate);
        const HALO = ['eu-selected-casing', 'eu-selected'];
        const mine = ['==', ['get', 'id'], 'way/7'];

        it('gets a dark and white band under its dashes, like a tapped slope section', () => {
            const s = style('way/7');
            const index = (id: string) => s.layers.findIndex(l => l.id === id);
            for (const id of HALO) {
                expect(layer(s, id)).toMatchObject({source: 'europe', 'source-layer': 'eu_runs', filter: mine});
                expect(layer(s, id).paint['line-dasharray']).toBeUndefined();
            }
            expect(HALO.map(id => layer(s, id).paint['line-color'])).toEqual(['#141a26', '#ffffff']);
            expect(index(HALO[0])).toBeLessThan(index(HALO[1]));
            expect(index(HALO[1])).toBeLessThan(index('eu-runs'));
            expect(index(HALO[1])).toBeLessThan(index('eu-pieces'));
        });

        it('keeps its own dashes full and fades the other estimates', () => {
            const s = style('way/7');
            expect(layer(s, 'eu-runs').paint['line-opacity']).toEqual(['case', mine, 0.85, 0.35]);
            expect(layer(s, 'eu-pieces').paint['line-opacity']).toEqual(['case', mine, 0.9, 0.35]);
        });

        it('leaves the map as it is when none is tapped', () => {
            const s = style(null);
            for (const id of HALO) expect(layer(s, id).filter).toEqual(['boolean', false]);
            expect(layer(s, 'eu-pieces').paint['line-opacity']).toBe(0.9);
        });

        it('is set on a live map with the same values', () => {
            const set: unknown[] = [];
            const map = {getLayer: (id: string) => ({id}), setFilter: (id: string, f: unknown) => set.push([id, f])};
            applyEstimate(map as never, 'way/7');
            const s = style('way/7');
            expect(set).toEqual(['eu-selected-casing', 'eu-covered-selected-casing', 'eu-selected', 'eu-covered-selected']
                .map(id => [id, layer(s, id).filter]));
            for (const id of ['eu-runs', 'eu-pieces'] as const) expect(surfacePaint(false, false, 'way/7')[id]).toEqual(['line-opacity', layer(s, id).paint['line-opacity']]);
        });

        it('is hidden with the estimates in the other views', () => {
            for (const id of HALO) expect(visibility(buildStyle(EU, 'heat', 'en'), id)).toBe('none');
        });
    });

    it('has no europe source or layer without the manifest key', () => {
        const s = buildStyle(M, 'piste', 'en');
        expect(s.sources.europe).toBeUndefined();
        expect(s.sources.euhillshade).toBeUndefined();
        for (const id of [...EU_LAYERS, 'eu-selected-casing', 'eu-selected', 'eu-hillshade']) expect(s.layers.some(l => l.id === id)).toBe(false);
    });

    it('shades the European terrain from the tile template, under the resorts\u2019 finer hillshade', () => {
        const s = buildStyle(EU, 'piste', 'en');
        expect(s.sources.euhillshade).toMatchObject({type: 'raster-dem', encoding: 'terrarium', minzoom: 8, maxzoom: 10,
            tiles: [`${TILES_BASE}/europe/hillshade/v1/{z}/{x}/{y}.png`]});
        const index = (id: string) => s.layers.findIndex(l => l.id === id);
        expect(index('eu-hillshade')).toBeGreaterThan(-1);
        expect(index('eu-hillshade')).toBeLessThan(index('hillshade'));
        const alone = buildStyle({...EU, hillshade: undefined}, 'piste', 'en');
        expect(alone.layers.some(l => l.id === 'eu-hillshade')).toBe(true);
    });
});

describe('highlighted descents (a reported track shown on the map)', () => {
    const sha = (x: unknown) => {   // FNV-1a over the JSON, enough to tell a changed style
        let h = 0x811c9dc5;
        for (const c of JSON.stringify(x)) h = Math.imul(h ^ c.codePointAt(0)!, 0x01000193) >>> 0;
        return h.toString(16);
    };
    const IN = ['in', ['get', 'd'], ['literal', [3, 4]]];
    // The two highlight layers are new and draw nothing without a highlight, and the resort names came later; the rest is as before.
    const old = (layers: ReturnType<typeof buildStyle>['layers']) => layers.filter(l => !l.id.startsWith('highlight-') && !['resort-names', 'ski-areas-names'].includes(l.id));

    it('changes nothing without a highlight (values of the style without the feature)', () => {
        expect(trackFilters(null)).toEqual({
            'descent-selected': ['==', ['get', 'd'], -1], 'pieces-casing': undefined, 'pieces-lifts': ['==', ['get', 'c'], 8],
            'pieces-piste': ['!=', ['get', 'c'], 8], 'descents-hit': undefined, 'pieces-neutral': undefined,
            'highlight-casing': ['boolean', false], 'highlight-piste': ['boolean', false],
        });
        expect(trackFilters(7)['descent-selected']).toEqual(['==', ['get', 'd'], 7]);
        expect(trackFilters(7, [], [])).toEqual(trackFilters(7));
        expect(selectionPaint(null)).toEqual({'pieces-casing': 0.92, 'pieces-lifts': 1, 'pieces-piste': 1});
        expect(selectionPaint(7, [])).toEqual(selectionPaint(7));
        expect(sha(old(buildStyle(M, 'piste', 'hu', 7, null, null, [4, 9]).layers))).toBe('148920f8');
        expect(sha(old(buildStyle(M, 'piste', 'hu').layers))).toBe('ab242c8e');
        expect(sha(old(buildStyle(M, 'piste', 'hu', null, null, null, [4]).layers))).toBe('a5ab2a9f');
        expect(sha(old(buildStyle(M, 'piste', 'hu', 7, null, null, [4, 9], []).layers))).toBe('148920f8');
    });
    it('draws highlighted descents like a selected one', () => {
        expect(trackFilters(null, [], [3, 4])['descent-selected']).toEqual(IN);
        expect(trackFilters(7, [], [3, 4])['descent-selected']).toEqual(['any', ['==', ['get', 'd'], 7], IN]);
    });
    it('still takes hidden descents out', () => {
        const f = trackFilters(null, [4], [3, 4]);
        const notHidden = ['!', ['in', ['get', 'd'], ['literal', [4]]]];
        expect(f['descent-selected']).toEqual(['all', IN, notHidden]);
        expect(f['pieces-piste']).toEqual(['all', ['!=', ['get', 'c'], 8], notHidden]);
    });
    it('dims every other descent with the same test', () => {
        expect(selectionPaint(null, [3, 4])['pieces-piste']).toEqual(['case', IN, 1, 0.3]);
        expect(selectionPaint(7, [3, 4])['pieces-casing']).toEqual(['case', ['any', ['==', ['get', 'd'], 7], IN], 0.92, 0.3]);
    });
    it('reaches the style', () => {
        const s = buildStyle(M, 'piste', 'hu', null, null, null, [], [3, 4]);
        expect(layer(s, 'descent-selected').filter).toEqual(IN);
        expect(layer(s, 'pieces-piste').paint['line-opacity']).toEqual(['case', IN, 1, 0.3]);
    });
});

describe('the track pieces, as MapLibre filters them', () => {
    // Lift rides and climbs are pieces with c 8 and no descent (d -1); so are flat bits outside any descent.
    const LIFT = {c: 8, d: -1, s: 2024}, LOOSE = {c: 0, d: -1, s: 2024}, RUN = {c: 2, d: 3, s: 2024};
    const draws = (filter: unknown, props: Record<string, number>) => filter === undefined ||
        featureFilter(filter as never).filter({zoom: 16}, {type: 2, properties: props} as never);

    it('draws a lift ride only as a lift when no track is shown', () => {
        const f = trackFilters(null);
        expect(draws(f['pieces-lifts'], LIFT)).toBe(true);
        for (const id of ['pieces-piste', 'highlight-piste']) expect([id, draws(f[id], LIFT)]).toEqual([id, false]);
        expect(draws(f['highlight-piste'], LOOSE)).toBe(false);
    });
    it('draws a rise with its descent, also when it is the shown track, and never as a lift', () => {
        const RISE = {c: 9, d: 3, s: 2024};
        const f = trackFilters(null, [], [3]);
        for (const id of ['pieces-piste', 'highlight-piste']) expect([id, draws(f[id], RISE)]).toEqual([id, true]);
        expect(draws(f['pieces-lifts'], RISE)).toBe(false);
    });
    it('never lights a lift ride or a loose piece on top, with a selection or a shown track', () => {
        for (const f of [trackFilters(3), trackFilters(null, [], [3]), trackFilters(7, [4], [3, 9])])
            for (const props of [LIFT, LOOSE]) expect([props, draws(f['highlight-piste'], props)]).toEqual([props, false]);
        expect(draws(trackFilters(null, [], [3])['highlight-piste'], RUN)).toBe(true);
    });
});

describe('buildStyle, a shown track on top', () => {
    const IN = ['in', ['get', 'd'], ['literal', [3, 4]]];
    const ids = detailed(MS).layers.map(l => l.id);

    it('draws the shown track above every other track and the slope section shading', () => {
        const casing = ids.indexOf('highlight-casing'), piste = ids.indexOf('highlight-piste');
        expect(casing).toBeGreaterThan(-1);
        expect(piste).toBe(casing + 1);
        for (const id of ['pieces-piste', 'pieces-casing', 'pieces-lifts', 'surface-wash', 'surface-contours',
            'segments-dim', 'segment-selected', 'segment-way']) expect(casing).toBeGreaterThan(ids.indexOf(id));
        expect(piste).toBeLessThan(ids.indexOf('places_locality'));
    });
    it('lights only the highlighted descents, without their lift rides, and never a hidden one', () => {
        expect(trackFilters(null, [], [3, 4])['highlight-casing']).toEqual(IN);
        expect(trackFilters(7, [], [3, 4])['highlight-piste'])
            .toEqual(['all', ['!=', ['get', 'c'], 8], ['any', ['==', ['get', 'd'], 7], IN]]);
        expect(trackFilters(null)['highlight-piste']).toEqual(['boolean', false]);
        const notHidden = ['!', ['in', ['get', 'd'], ['literal', [4]]]];
        expect(trackFilters(null, [4], [3, 4])['highlight-casing']).toEqual(['all', IN, notHidden]);
    });
    it('reaches the style, in the piste colours on a dark casing', () => {
        const s = buildStyle(MS, 'piste', 'en', null, null, null, [], [3, 4]);
        expect(layer(s, 'highlight-casing').filter).toEqual(IN);
        expect(layer(s, 'highlight-piste').paint['line-color']).toEqual(layer(s, 'pieces-piste').paint['line-color']);
        expect(layer(s, 'highlight-piste').paint['line-opacity']).toBeUndefined();
    });
});

describe('visibleHighlight', () => {
    it('drops hidden ids, so a fully hidden track dims nothing', () => {
        expect(visibleHighlight([3, 4], [3, 4, 9])).toEqual([]);
        expect(visibleHighlight([3, 4, 5], [4])).toEqual([3, 5]);
        expect(visibleHighlight([3, 4], [])).toEqual([3, 4]);
        expect(visibleHighlight([], [4])).toEqual([]);
    });

describe('dimming while a track is shown', () => {
    it('fades every track layer back when asked, and changes nothing otherwise', () => {
        expect(selectionPaint(null, [], false)).toEqual({'pieces-casing': 0.92, 'pieces-lifts': 1, 'pieces-piste': 1});
        expect(selectionPaint(null, [], true)).toEqual({'pieces-casing': 0.3, 'pieces-lifts': 0.3, 'pieces-piste': 0.3});
        // a selected or highlighted descent keeps its own test: only the others fade
        expect(selectionPaint(7, [], true)).toEqual(selectionPaint(7, []));
        expect(selectionPaint(null, [3], true)).toEqual(selectionPaint(null, [3]));
    });
    it('the style starts dimmed (and with the steepness wash faded) when it is built dim', () => {
        const off = buildStyle(M, 'piste', 'hu');
        expect(buildStyle(M, 'piste', 'hu', null, null, null, [], [], false).layers).toEqual(off.layers);
        const on = buildStyle(M, 'piste', 'hu', null, null, null, [], [], true);
        expect(layer(on, 'pieces-piste').paint['line-opacity']).toBe(0.3);
        expect(layer(on, 'pieces-lifts').paint['line-opacity']).toBe(0.3);
    });
});
});

describe('buildStyle, slope and lift names', () => {
    const eu: Manifest = {...M, europe: 'v/v1/europe.pmtiles', segments: 'v/v1/segments.pmtiles', surface: 'v/v1/surface.pmtiles',
        sun: 'v/v1/sun.bin'};
    const s = buildStyle(eu, 'piste', 'hu');
    const index = (id: string) => s.layers.findIndex(l => l.id === id);
    const NAME_IDS = ['lift-lines', 'run-names', 'lift-names'];

    it('is a valid style', () => {
        expect(validateStyleMin(s)).toEqual([]);
    });
    it('puts the lift lines under the estimate lines and every track where no section covers them (the Studio)', () => {
        const order = detailed(eu).layers.map(l => l.id);
        const index = (id: string) => order.indexOf(id);
        expect(index('lift-lines')).toBeGreaterThan(index('heat'));
        expect(index('lift-lines')).toBeLessThan(index('eu-runs'));
        expect(index('lift-lines')).toBeLessThan(index('descent-selected'));
    });
    it('puts the names above tracks, surface and arrows, and below the place names', () => {
        for (const id of ['pieces-piste', 'segment-way-selected', 'segments-hit', 'highlight-piste', 'sun-pieces', 'sun-hit']) {
            expect(index('run-names'), id).toBeGreaterThan(index(id));
        }
        expect(index('lift-names')).toBeGreaterThan(index('run-names'));
        for (const id of ['low-places_locality', 'places_locality']) expect(index('lift-names'), id).toBeLessThan(index(id));
    });
    it('shows them in the piste and sun views only, as switched', () => {
        for (const view of ['piste', 'sun'] as const) {
            const v = buildStyle(eu, view, 'hu');
            for (const id of NAME_IDS) expect(visibility(v, id)).toBe('visible');
        }
        for (const id of NAME_IDS) expect(visibility(buildStyle(eu, 'heat', 'hu'), id)).toBe('none');
        const off = buildStyle(eu, 'piste', 'hu', null, null, null, [], [], false, {runs: false, lifts: true});
        expect(visibility(off, 'run-names')).toBe('none');
        expect(visibility(off, 'lift-names')).toBe('visible');
    });
    it('fades them for a shown day, a shown track or a selected section', () => {
        const opacity = (v: ReturnType<typeof buildStyle>) => layer(v, 'run-names').paint['text-opacity'];
        expect(opacity(s)).toBe(1);
        expect(opacity(buildStyle(eu, 'piste', 'hu', 3))).toBe(1);
        expect(opacity(buildStyle(eu, 'piste', 'hu', null, 'a'))).toBe(0.35);
        expect(opacity(buildStyle(eu, 'piste', 'hu', null, null, null, [], [1]))).toBe(0.35);
        expect(opacity(buildStyle(eu, 'piste', 'hu', null, null, null, [], [], true))).toBe(0.35);
    });
    it('has none of the layers without the European archive', () => {
        const ids = buildStyle(M, 'piste', 'hu').layers.map(l => l.id);
        for (const id of NAME_IDS) expect(ids).not.toContain(id);
    });
});

describe('hidden slope sections', () => {
    const ME: Manifest = {...MS, europe: 'v/v1/europe.pmtiles'};
    const passes = (filter: unknown, properties: Record<string, unknown>) =>
        featureFilter(filter as never).filter({zoom: 15} as never, {type: 3, properties} as never);
    const BY_ID = ['segment-grade', 'segment-flat', 'segments-dim', 'segment-selected-casing', 'segment-selected', 'segment-way',
        'segment-way-selected', 'segments-hit'];
    const drawn = {id: 'k-2', g: 1, k: 'a', len: 500, f: 1};
    const gone = {...drawn, id: 'k-1'};

    it('filters a hidden id out of every layer of the segments that carries ids', () => {
        for (const selected of [undefined, 'k-1', 'k-2']) {
            const plain = detailed(ME, 'piste', {segment: selected});
            const s = detailed(ME, 'piste', {segment: selected, hiddenSegments: ['k-1']});
            for (const id of BY_ID) {
                expect(passes(layer(s, id).filter ?? true, gone), id).toBe(false);
                const before = layer(plain, id).filter;
                expect(passes(layer(s, id).filter, drawn), id).toBe(before ? passes(before, drawn) : true);
            }
        }
        expect(validateStyleMin(buildStyle(ME, 'piste', 'en', null, 'k-2', null, [], [], false, undefined, ['k-1']))).toEqual([]);
    });

    it('leaves every filter as it was with no ids', () => {
        const plain = detailed(ME);
        const s = detailed(ME, 'piste', {hiddenSegments: []});
        for (const id of BY_ID) expect(layer(s, id).filter).toEqual(layer(plain, id).filter);
        expect(layer(s, 'segments-hit').filter).toBeUndefined();
        expect(segmentFilters(null)['segment-way']).toEqual(layer(plain, 'segment-way').filter);
        expect(passes(layer(s, 'eu-covered').filter, {seg: 'k-1'})).toBe(false);
    });

    it('draws the hidden stretch as an official run, in the look of the estimates', () => {
        const s = buildStyle(ME, 'piste', 'en', null, null, null, [], [], false, undefined, ['k-1']);
        const covered = layer(s, 'eu-covered'), pieces = layer(s, 'eu-pieces');
        expect(covered).toMatchObject({type: 'line', source: 'europe', 'source-layer': 'eu_covered', minzoom: 12});
        expect(covered.filter).toEqual(['in', ['get', 'seg'], ['literal', ['k-1']]]);
        expect(covered.paint).toEqual(pieces.paint);
        expect(covered.layout).toEqual(pieces.layout);
    });

    it('draws the official line above the wash, contours and breaks, under the shown track and the names', () => {
        const ids = detailed(ME).layers.map(l => l.id);
        const at = (id: string) => ids.indexOf(id);
        for (const below of ['surface-wash', 'segment-grade', 'surface-contours', 'segment-breaks']) {
            expect(at('eu-covered'), below).toBeGreaterThan(at(below));
        }
        for (const above of ['segments-dim', 'highlight-casing', 'highlight-piste', 'run-names', 'lift-names']) {
            expect(at('eu-covered'), above).toBeLessThan(at(above));
        }
    });

    it('updates the filters of the layers a live map has', () => {
        const set: Record<string, unknown> = {};
        const has = ['segments-hit', 'segment-selected', 'eu-covered'];
        const map = {getLayer: (id: string) => has.includes(id) ? {} : undefined,
            setFilter: (id: string, f: unknown) => { set[id] = f; }};
        applySegmentFilters(map as never, 'k-2', ['k-1']);
        expect(Object.keys(set).sort()).toEqual([...has].sort());
        expect(set).toEqual(Object.fromEntries(has.map(id => [id, segmentFilters('k-2', ['k-1'])[id]])));
        applySegmentFilters(map as never, null, []);
        expect(set['segments-hit']).toBeNull();
    });
});
