import {describe, expect, it} from 'vitest'
import {validateStyleMin} from '@maplibre/maplibre-gl-style-spec'
import type {LayerSpecification} from 'maplibre-gl'
import type {LayerId} from '../legend'
import type {Manifest} from './manifest'
import {recordedValue, recordedVisibility, storedRecorded} from './recorded'
import {applySegmentFilters, buildStyle} from './style'

const M: Manifest = {
    version: 'v1', tracks: 'v/v1/tracks.pmtiles', descents: 'v/v1/descents.json', heat: 'v/v1/heat.pmtiles', sun: 'v/v1/sun.bin',
    surface: 'v/v1/surface.pmtiles', segments: 'v/v1/segments.pmtiles', europe: 'v/v1/europe.pmtiles',
    glyphs: 'assets/fonts/{fontstack}/{range}.pbf', sprite: 'assets/sprites/v4/light', built: '2026-12-06T12:00:00Z',
};
const style = (recorded: boolean, view: LayerId = 'piste', o: {hiddenSegments?: string[]; estimate?: string; detail?: boolean} = {}) =>
    buildStyle(M, view, 'en', null, null, null, [], [], false, undefined, o.hiddenSegments ?? [], o.detail ?? false, o.estimate ?? null, recorded);
const layer = (s: ReturnType<typeof style>, id: string) =>
    s.layers.find(l => l.id === id) as LayerSpecification & {filter?: unknown; paint: Record<string, unknown>};
const seen = (s: ReturnType<typeof style>) => s.layers.filter(l => l.layout?.visibility !== 'none');
const COVERED = ['eu-covered-selected-casing', 'eu-covered-selected', 'eu-covered-hit'];

describe('the stored choice', () => {
    it('is on until it is switched off', () => {
        for (const raw of [null, '', 'on', '{']) expect(storedRecorded(raw), String(raw)).toBe(true);
        for (const on of [true, false]) expect(storedRecorded(recordedValue(on))).toBe(on);
    });
});

describe('recordings switched off', () => {
    it('leaves only what marks a picked track or section of the tracks and sections', () => {
        const left = seen(style(false)).filter(l => 'source' in l && ['tracks', 'segments', 'surface'].includes(l.source as string));
        expect(left.map(l => l.id).sort()).toEqual(['descent-selected', 'highlight-casing', 'highlight-piste',
            'segment-selected', 'segment-selected-casing', 'segment-way-selected']);
    });
    it('draws every covered stretch, dashed like the others, whatever is hidden since the build', () => {
        for (const hiddenSegments of [[], ['k-1']]) {
            const s = style(false, 'piste', {hiddenSegments});
            expect(layer(s, 'eu-covered').filter).toBeUndefined();
            expect(layer(s, 'eu-covered').paint).toEqual(layer(s, 'eu-pieces').paint);
        }
    });
    it('marks a tapped run and takes taps where a section covers it', () => {
        const s = style(false, 'piste', {estimate: 'way/7'});
        for (const id of COVERED) expect(layer(s, id)).toMatchObject({'source-layer': 'eu_covered', layout: {visibility: 'visible'}});
        expect(layer(s, 'eu-covered-selected').filter).toEqual(layer(s, 'eu-selected').filter);
        expect(layer(s, 'eu-covered').paint['line-opacity']).toEqual(layer(s, 'eu-pieces').paint['line-opacity']);
        const at = (id: string) => s.layers.findIndex(l => l.id === id);
        expect(at('eu-covered-selected-casing')).toBeLessThan(at('eu-selected')); // no dark band over a white one
        expect(at('eu-covered-selected')).toBeLessThan(at('eu-runs'));
        expect(validateStyleMin(s)).toEqual([]);
    });
    it('changes neither the Sun nor the Heat view', () => {
        for (const view of ['sun', 'heat'] as const) {
            // What a tap asks is never drawn; in the Sun view it goes with the switch, as in the Steepness view.
            const drawn = (recorded: boolean) => seen(style(recorded, view)).map(l => l.id).filter(id => !['segments-hit', 'eu-covered-hit'].includes(id));
            expect(drawn(false)).toEqual(drawn(true));
        }
    });
});

describe('recordings switched on', () => {
    it('takes no tap and draws no mark on a covered stretch', () => {
        const s = style(true);
        for (const id of COVERED) expect(layer(s, id).layout?.visibility).toBe('none');
        expect(layer(s, 'eu-covered').filter).toEqual(['boolean', false]);
    });
});

describe('the live map', () => {
    it('gets the visibility the style was built with', () => {
        for (const view of ['piste', 'sun', 'heat'] as const) {
            for (const recorded of [true, false]) {
                for (const detail of [true, false]) {
                    const s = style(recorded, view, {detail});
                    for (const [id, visibility] of Object.entries(recordedVisibility(recorded, view))) {
                        if (layer(s, id)) expect(layer(s, id).layout?.visibility, `${id} ${view} ${recorded}`).toBe(visibility);
                    }
                }
            }
        }
    });
    it('gets the covered stretches back out when the recordings return', () => {
        const set: Record<string, unknown> = {};
        const map = {getLayer: () => ({}), setFilter: (id: string, f: unknown) => { set[id] = f; }};
        applySegmentFilters(map as never, null, ['k-1'], false);
        expect(set['eu-covered']).toBeNull();
        applySegmentFilters(map as never, null, ['k-1'], true);
        expect(set['eu-covered']).toEqual(['in', ['get', 'seg'], ['literal', ['k-1']]]);
    });
});
