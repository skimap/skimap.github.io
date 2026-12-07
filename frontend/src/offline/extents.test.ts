import {describe, expect, it} from 'vitest'
import {FULL} from '../map/manifest.test'
import {areaForView, expandRuns, loadOfflineIndex, type OfflineArea, type OfflineIndex} from './extents'

const area = (point: [number, number], bbox: [number, number, number, number]): OfflineArea =>
    ({point, bbox, bytes: 0, archives: {}});

const index: OfflineIndex = {
    format: 1,
    json: {},
    areas: {
        // two resorts on the 47 N parallel, ~7.6 km apart, with overlapping boxes
        West: area([47, 19.0], [18.95, 46.97, 19.08, 47.03]),
        East: area([47, 19.1], [19.04, 46.97, 19.15, 47.03]),
        Far: area([48, 20.0], [19.95, 47.97, 20.05, 48.03]),
    },
};

describe('expandRuns', () => {
    it('expands start/count pairs', () => {
        expect(expandRuns([10, 3, 20, 1])).toEqual([10, 11, 12, 20]);
    });
    it('expands nothing to nothing', () => {
        expect(expandRuns([])).toEqual([]);
    });
});

describe('areaForView', () => {
    it('picks the area whose box holds the centre', () => {
        expect(areaForView(index, 47.0, 18.97)).toBe('West');
        expect(areaForView(index, 47.0, 19.14)).toBe('East');
    });
    it('picks the nearer point when two boxes hold the centre', () => {
        expect(areaForView(index, 47.0, 19.05)).toBe('West');
        expect(areaForView(index, 47.0, 19.06)).toBe('East');
    });
    it('falls back to a point within 30 km', () => {
        // ~20 km north of Far's point (0.18 deg), outside every box
        expect(areaForView(index, 48.18, 20.0)).toBe('Far');
    });
    it('gives none when every point is 40 km or more away', () => {
        expect(areaForView(index, 48.36, 20.0)).toBeNull();
        expect(areaForView(index, 10, 10)).toBeNull();
    });
});

describe('loadOfflineIndex', () => {
    it('is null when the manifest has no offline key', async () => {
        const f = (async () => { throw new Error('must not fetch'); }) as unknown as typeof fetch;
        expect(await loadOfflineIndex(FULL, f)).toBeNull();
    });
    it('reads the file named by the manifest', async () => {
        let asked = '';
        const f = (async (url: string) => { asked = url; return new Response(JSON.stringify(index)); }) as unknown as typeof fetch;
        expect(await loadOfflineIndex({...FULL, offline: 'v/x/offline.json'}, f)).toEqual(index);
        expect(asked).toMatch(/\/v\/x\/offline\.json$/);
    });
    it('is null when the fetch fails or the answer is not ok', async () => {
        const m = {...FULL, offline: 'v/x/offline.json'};
        const failing = (async () => { throw new TypeError('Failed to fetch'); }) as unknown as typeof fetch;
        const notOk = (async () => new Response('', {status: 404})) as unknown as typeof fetch;
        expect(await loadOfflineIndex(m, failing)).toBeNull();
        expect(await loadOfflineIndex(m, notOk)).toBeNull();
    });
});
