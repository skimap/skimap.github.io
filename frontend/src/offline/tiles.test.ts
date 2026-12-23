import {PMTiles, type Source} from 'pmtiles'
import {describe, expect, it} from 'vitest'

import leaves from './testdata/leaves.pmtiles.b64?raw'
import {areaTiles, boxTiles, type Directory, pmtilesDirectory, regionBox} from './tiles'

// The expected numbers are what tools/offline_index.py gives (_tile_span, _deg, _Archive.lengths).
const AREA = {point: [47.19, 12.69] as [number, number], bbox: [12.62, 47.15, 12.76, 47.23] as [number, number, number, number]};

describe('boxTiles', () => {
    it('lists the same tiles as the build', () => {
        expect(boxTiles(AREA.bbox, 9)).toEqual([[273, 179], [274, 179]]);
        const z14: Array<[number, number]> = [];
        for (let x = 8766; x <= 8772; x++) for (let y = 5747; y <= 5752; y++) z14.push([x, y]);
        expect(boxTiles(AREA.bbox, 14)).toEqual(z14);
    });
    it('stays inside the world', () => {
        expect(boxTiles([-200, -90, 200, 90], 1)).toEqual([[0, 0], [0, 1], [1, 0], [1, 1]]);
    });
});

describe('regionBox', () => {
    it('reaches 20 km beyond the box', () => {
        const want = [12.355326201091307, 46.970135797472906, 13.024673798908692, 47.40986420252709];
        regionBox(AREA).forEach((v, i) => expect(v).toBeCloseTo(want[i], 12));
        expect(boxTiles(regionBox(AREA), 9)).toEqual([[273, 179], [273, 180], [274, 179], [274, 180]]);
    });
});

// testdata/leaves.pmtiles.b64, made with the Python pmtiles package: header, root and four gzipped leaf directories, zooms 8 to 12, no tile data.
// It holds the region's tiles up to zoom 10 and the box's above, except (12, 2191, 1436).
const BYTES = Uint8Array.from(atob(leaves.replace(/\s/g, '')), c => c.charCodeAt(0));

function open() {
    const reads: Array<[number, number]> = [];
    const source: Source = {
        getKey: () => 'leaves',
        getBytes: async (offset, length) => {
            reads.push([offset, length]);
            return {data: BYTES.slice(offset, offset + length).buffer};
        },
    };
    return {dir: pmtilesDirectory(new PMTiles(source)), reads};
}

const rows = (refs: Array<{z: number; x: number; y: number; bytes: number}>) => refs.map(t => [t.z, t.x, t.y, t.bytes]);

const OTHER = [
    [8, 136, 89, 100], [8, 137, 89, 114], [9, 273, 179, 128], [9, 274, 179, 142], [10, 547, 359, 163], [10, 548, 359, 184],
    [11, 1095, 718, 219], [11, 1095, 719, 226], [11, 1096, 718, 233], [11, 1096, 719, 240],
    [12, 2191, 1437, 247], [12, 2191, 1438, 254], [12, 2192, 1436, 261], [12, 2192, 1437, 268], [12, 2192, 1438, 275],
    [12, 2193, 1436, 282], [12, 2193, 1437, 289], [12, 2193, 1438, 296],
];
const BASEMAP_LOW = [
    [8, 136, 89, 100], [8, 136, 90, 107], [8, 137, 89, 114], [8, 137, 90, 121],
    [9, 273, 179, 128], [9, 273, 180, 135], [9, 274, 179, 142], [9, 274, 180, 149],
    [10, 547, 358, 156], [10, 547, 359, 163], [10, 547, 360, 170], [10, 548, 358, 177], [10, 548, 359, 184],
    [10, 548, 360, 191], [10, 549, 358, 198], [10, 549, 359, 205], [10, 549, 360, 212],
];

describe('areaTiles from an archive', () => {
    it('reads every tile and its length out of the leaf directories, and skips holes', async () => {
        const {dir} = open();
        const found = rows(await areaTiles(await dir, 'tracks', AREA));
        expect(found).toEqual(OTHER);
        expect(found).not.toContainEqual(expect.arrayContaining([12, 2191, 1436]));
    });
    it('takes the region around the box for the basemap up to zoom 10', async () => {
        const {dir} = open();
        expect(rows(await areaTiles(await dir, 'basemap', AREA))).toEqual([...BASEMAP_LOW, ...OTHER.filter(t => t[0] > 10)]);
    });
    it('downloads directories only', async () => {
        const {dir, reads} = open();
        await areaTiles(await dir, 'basemap', AREA);
        const tileData = Number(new DataView(BYTES.buffer).getBigUint64(56, true));
        expect(reads.length).toBeGreaterThan(1);
        for (const [offset] of reads.slice(1)) expect(offset).toBeLessThan(tileData);
    });
    it('gives nothing outside the archive zooms or tiles', async () => {
        const dir = await open().dir;
        expect([dir.minZoom, dir.maxZoom]).toEqual([8, 12]);
        expect(await dir.length(7, 68, 44)).toBeNull();
        expect(await dir.length(13, 4383, 2874)).toBeNull();
        expect(await dir.length(12, 2191, 1436)).toBeNull();
        expect(await dir.length(8, 0, 0)).toBeNull();
    });
});

describe('areaTiles', () => {
    it('asks each zoom of the archive', async () => {
        const dir: Directory = {minZoom: 9, maxZoom: 9, length: async (_z, x) => (x === 273 ? 5 : null)};
        expect(await areaTiles(dir, 'heat', AREA)).toEqual([{z: 9, x: 273, y: 179, bytes: 5}]);
    });
});
