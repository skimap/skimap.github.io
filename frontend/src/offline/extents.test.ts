import {describe, expect, it} from 'vitest'
import {FULL} from '../map/manifest.test'
import {areaBytes, areaForView, areaOfRecord, loadOfflineIndex, parseOfflineIndex, type OfflineArea, type OfflineIndex} from './extents'

const area = (id: string, point: [number, number], bbox: [number, number, number, number],
    over: Partial<OfflineArea> = {}): OfflineArea => ({id, name: id, was: null, point, bbox, sun: null, shade: 0, bytes: {}, ...over});

const index: OfflineIndex = {
    json: {},
    areas: [
        // two resorts on the 47 N parallel, ~7.6 km apart, with overlapping boxes
        area('West', [47, 19.0], [18.95, 46.97, 19.08, 47.03]),
        area('East', [47, 19.1], [19.04, 46.97, 19.15, 47.03]),
        area('Far', [48, 20.0], [19.95, 47.97, 20.05, 48.03]),
    ],
};

const row = (id: string, over: unknown[] = []) => {
    const r: unknown[] = [id, 'Name ' + id, null, 47, 19, 18.9, 46.9, 19.1, 47.1, 2, 'Sun ' + id, 300, 40, [10, 20, 30, 0, 0, 0, 50]];
    for (let i = 0; i < over.length; i++) if (over[i] !== undefined) r[i] = over[i];
    return r;
};
const format2 = (areas: unknown[]) => ({
    format: 2, json: {descents: 1, segstats: 2, routes: 3, routeseu: 4, areas: 5},
    archives: ['basemap', 'hillshade', 'tracks', 'heat', 'surface', 'segments', 'europe'], areas,
});

describe('parseOfflineIndex', () => {
    it('reads format 2', () => {
        const got = parseOfflineIndex(format2([row('a1')]))!;
        expect(got.json).toEqual({descents: 1, segstats: 2, routes: 3, routeseu: 4, areas: 5});
        expect(got.areas).toEqual([{
            id: 'a1', name: 'Name a1', was: null, point: [47, 19], bbox: [18.9, 46.9, 19.1, 47.1],
            sun: {file: 'suneu', name: 'Sun a1', bytes: 300}, shade: 40,
            bytes: {basemap: 10, hillshade: 20, tracks: 30, heat: 0, surface: 0, segments: 0, europe: 50},
        }]);
    });
    it('reads an area with no name and no sun, and a resort with sun.bin', () => {
        const got = parseOfflineIndex(format2([row('a', [undefined, null, undefined, undefined, undefined, undefined, undefined, undefined, undefined, 0, null, 0]),
            row('b', [undefined, 'Resort', 'Resort', undefined, undefined, undefined, undefined, undefined, undefined, 1, 'Resort'])]))!;
        expect(got.areas[0]).toMatchObject({name: null, was: null, sun: null});
        expect(got.areas[1]).toMatchObject({was: 'Resort', sun: {file: 'sun', name: 'Resort', bytes: 300}});
    });
    it('leaves bad rows out', () => {
        const bad = [
            null, 'x', [], row(''), row('n', [undefined, 7]), row('w', [undefined, undefined, 7]),
            row('lat', [undefined, undefined, undefined, '47']), row('nan', [undefined, undefined, undefined, undefined, NaN]),
            row('we', [undefined, undefined, undefined, undefined, undefined, 19.2]),
            row('sn', [undefined, undefined, undefined, undefined, undefined, undefined, 47.2]),
            row('sf', [undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, 3]),
            row('sh', [undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, Infinity]),
            row('by', [undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, [1, 'x']]),
        ];
        expect(parseOfflineIndex(format2([...bad, row('ok')]))!.areas.map(a => a.id)).toEqual(['ok']);
    });
    it('reads format 1 into the same shape, ignoring its tile lists', () => {
        const old = {
            format: 1, json: {descents: 100},
            areas: {
                Alpha: {point: [47, 19], bbox: [18.9, 46.9, 19.1, 47.1], bytes: 999, sun: 7,
                    archives: {basemap: {bytes: 4000, tiles: [0, 1]}, tracks: {bytes: 6000, tiles: [1, 8]}}},
                Beta: {point: [46, 11], bbox: [10.9, 45.9, 11.1, 46.1], bytes: 0, archives: {}},
                Broken: {point: [46], bbox: [1, 2, 3, 4], archives: {}},
                Flipped: {point: [46, 11], bbox: [11.1, 45.9, 10.9, 46.1], archives: {}},
            },
        };
        expect(parseOfflineIndex(old)).toEqual({json: {descents: 100}, areas: [
            {id: 'Alpha', name: 'Alpha', was: 'Alpha', point: [47, 19], bbox: [18.9, 46.9, 19.1, 47.1],
                sun: {file: 'sun', name: 'Alpha', bytes: 7}, shade: 0, bytes: {basemap: 4000, tracks: 6000}},
            {id: 'Beta', name: 'Beta', was: 'Beta', point: [46, 11], bbox: [10.9, 45.9, 11.1, 46.1], sun: null, shade: 0, bytes: {}},
        ]});
    });
    it('is null for anything else', () => {
        for (const json of [null, 1, {}, {format: 3, areas: []}, {format: 2, areas: {}}, {format: 1, areas: []}, {format: 2, areas: []}]) {
            expect(parseOfflineIndex(json)).toBeNull();
        }
    });
});

describe('areaBytes', () => {
    it('adds the archives, the shading, the sun block and the json files', () => {
        const got = parseOfflineIndex(format2([row('a1')]))!;
        expect(areaBytes(got.areas[0], got.json)).toBe(110 + 40 + 300 + 15);
        expect(areaBytes(index.areas[0], {})).toBe(0);
    });
});

describe('areaOfRecord', () => {
    const list: OfflineIndex = {json: {}, areas: [
        area('id1', [47, 19], [0, 0, 1, 1], {was: 'Old name'}), area('Old name', [47, 19], [0, 0, 1, 1]), area('id2', [47, 19], [0, 0, 1, 1]),
    ]};
    it('finds by id first, else by the earlier name', () => {
        expect(areaOfRecord(list, 'id2')?.id).toBe('id2');
        expect(areaOfRecord(list, 'Old name')?.id).toBe('Old name');
        expect(areaOfRecord({json: {}, areas: [list.areas[0]]}, 'Old name')?.id).toBe('id1');
        expect(areaOfRecord(list, 'nothing')).toBeNull();
    });
});

describe('areaForView', () => {
    it('picks the area whose box holds the centre', () => {
        expect(areaForView(index, 47.0, 18.97)?.id).toBe('West');
        expect(areaForView(index, 47.0, 19.14)?.id).toBe('East');
    });
    it('picks the nearer point when two boxes hold the centre', () => {
        expect(areaForView(index, 47.0, 19.05)?.id).toBe('West');
        expect(areaForView(index, 47.0, 19.06)?.id).toBe('East');
    });
    it('falls back to a point within 30 km', () => {
        // ~20 km north of Far's point (0.18 deg), outside every box
        expect(areaForView(index, 48.18, 20.0)?.id).toBe('Far');
    });
    it('gives none when every point is 40 km or more away', () => {
        expect(areaForView(index, 48.36, 20.0)).toBeNull();
        expect(areaForView(index, 10, 10)).toBeNull();
    });
    it('picks among 3000 areas the box that holds the centre, and of several the nearest point', () => {
        const many = Array.from({length: 3000}, (_, i) => {
            const lat = 45 + Math.floor(i / 60) * 0.1, lon = 5 + (i % 60) * 0.1;
            return area(`a${i}`, [lat, lon], [lon - 0.04, lat - 0.04, lon + 0.04, lat + 0.04]);
        });
        // a box over the same ground with a farther point, and one whose point is near but whose box is not
        many.unshift(area('wide', [47.06, 7.0], [6.9, 46.9, 7.1, 47.1]));
        many.push(area('outside', [47.0101, 7.0101], [8, 40, 8.1, 40.1]));
        expect(areaForView({json: {}, areas: many}, 47.01, 7.01)?.id).toBe(`a${20 * 60 + 20}`);
    });
});

describe('loadOfflineIndex', () => {
    it('is null when the manifest has no offline key', async () => {
        const f = (async () => { throw new Error('must not fetch'); }) as unknown as typeof fetch;
        expect(await loadOfflineIndex(FULL, f)).toBeNull();
    });
    it('reads the file named by the manifest', async () => {
        let asked = '';
        const f = (async (url: string) => { asked = url; return new Response(JSON.stringify(format2([row('a1')]))); }) as unknown as typeof fetch;
        expect(await loadOfflineIndex({...FULL, offline: 'v/x/offline.json'}, f)).toEqual(parseOfflineIndex(format2([row('a1')])));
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
