import {describe, expect, it} from 'vitest'
import type {LineString, Polygon} from 'geojson'
import {loadSegmentStats, tiltArrow} from './segments'

const ROW = {avg: 21.4, max: 30, tilt: null, drop: 12, len: 80, width: 20, passes: 5, rough: false, c: [12.69, 47.2],
    heading: 180, fall: 180, run: null, signed: 1, measured: 2, verdict: 'within', steps: 1, k: 2, n: 5, ends: ['a', 'b'], time_s: 30};

function counting(body: unknown, status = 200) {
    const f = Object.assign(async () => {
        f.calls++;
        return new Response(JSON.stringify(body), {status});
    }, {calls: 0});
    return f;
}

const metres = (a: number[], b: number[]) => {
    const R = 6371008.8, rad = Math.PI / 180;
    const dLat = (b[1] - a[1]) * rad, dLon = (b[0] - a[0]) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
};

describe('loadSegmentStats', () => {
    it('keys by segment id', async () => {
        const s = await loadSegmentStats('https://t/s1.json', counting({'k-3': ROW}) as unknown as typeof fetch);
        expect(s['k-3'].avg).toBe(21.4);
    });
    it('fetches a file once', async () => {
        const f = counting({'k-3': ROW});
        await loadSegmentStats('https://t/s2.json', f as unknown as typeof fetch);
        await loadSegmentStats('https://t/s2.json', f as unknown as typeof fetch);
        expect(f.calls).toBe(1);
    });
    it('rejects a failure and retries on the next call', async () => {
        await expect(loadSegmentStats('https://t/s3.json', counting('x', 503) as unknown as typeof fetch)).rejects.toThrow();
        const good = counting({'k-3': ROW});
        expect((await loadSegmentStats('https://t/s3.json', good as unknown as typeof fetch))['k-3'].len).toBe(80);
        expect(good.calls).toBe(1);
    });
});

describe('tiltArrow', () => {
    it('points 40 m along the bearing', () => {
        const fc = tiltArrow([12.69, 47.2], 90);
        const [a, b] = (fc.features[0].geometry as LineString).coordinates;
        expect(metres(a, b)).toBeCloseTo(40, 0);
        expect(b[0]).toBeGreaterThan(a[0]);
        expect(b[1]).toBeCloseTo(a[1], 5);
    });
    it('points south at 180 and honours the length', () => {
        const [a, b] = (tiltArrow([12.69, 47.2], 180, 100).features[0].geometry as LineString).coordinates;
        expect(metres(a, b)).toBeCloseTo(100, 0);
        expect(b[1]).toBeLessThan(a[1]);
    });
    it('adds a head polygon ending at the tip', () => {
        const fc = tiltArrow([12.69, 47.2], 90);
        const line = (fc.features[0].geometry as LineString).coordinates;
        const head = fc.features[1].geometry as Polygon;
        expect(head.type).toBe('Polygon');
        expect(head.coordinates[0][0]).toEqual(line[1]);
        expect(head.coordinates[0]).toHaveLength(4);
    });
});
