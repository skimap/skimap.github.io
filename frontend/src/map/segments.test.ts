import {describe, expect, it} from 'vitest'
import type {LineString, Polygon} from 'geojson'
import {dropText, GRADE_COLORS, loadSegmentStats, riseChevron, tiltArrow, tiltText, verdictKey, type SegmentStats} from './segments'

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

const S = ROW as unknown as SegmentStats;

describe('tiltText', () => {
    it('names the side the ground falls to, with whole percent', () => {
        expect(tiltText({...S, tilt: 17.2})).toEqual({key: 'seg.tilt', side: 'right', pct: 17});
        expect(tiltText({...S, tilt: -4})).toEqual({key: 'seg.tilt', side: 'left', pct: 4});
    });
    it('says level when there is no tilt and the data is not rough', () => {
        expect(tiltText({...S, tilt: null, rough: false})).toEqual({key: 'seg.level'});
    });
    it('says nothing for a rough segment', () => {
        expect(tiltText({...S, tilt: null, rough: true})).toEqual({key: null});
    });
});

describe('dropText', () => {
    it('puts the low edge on the falling side', () => {
        expect(dropText({...S, tilt: 17.2, drop: 7.6})).toEqual({side: 'right', other: 'left', m: 8});
        expect(dropText({...S, tilt: -4, drop: 1.2})).toEqual({side: 'left', other: 'right', m: 1});
    });
    it('is absent without a tilt', () => {
        expect(dropText({...S, tilt: null, drop: null})).toBeNull();
    });
});

describe('verdictKey', () => {
    it('is off piste without a matched run', () => {
        expect(verdictKey({...S, signed: null, verdict: null, k: null, n: null, run: null})).toBe('seg.offPiste');
    });
    it('says no grade is signed for a matched run without one, named or not', () => {
        expect(verdictKey({...S, signed: null, verdict: null, k: 1, n: 3, run: 'Jump Run'})).toBe('seg.ungraded');
        expect(verdictKey({...S, signed: null, verdict: null, k: 1, n: 3, run: null})).toBe('seg.ungraded');
    });
    it('follows the verdict and the number of grades', () => {
        expect(verdictKey({...S, signed: 1, verdict: 'within'})).toBe('seg.within');
        expect(verdictKey({...S, signed: 1, verdict: 'steeper', steps: 1})).toBe('seg.steeper');
        expect(verdictKey({...S, signed: 0, verdict: 'steeper', steps: 2})).toBe('seg.steeper2');
    });
});

describe('GRADE_COLORS', () => {
    it('is blue, red, black', () => expect(GRADE_COLORS).toEqual(['#0d4fb0', '#d7262b', '#141a26']));
});

describe('riseChevron', () => {
    it('is a chevron pointing north: its tip is above its two ends', () => {
        const {width, height, data} = riseChevron();
        expect(data.length).toBe(width * height * 4);
        const rows = (x: number) => Array.from({length: height}, (_, y) => y).filter(y => data[(y * width + x) * 4 + 3] === 255);
        const mid = Math.min(...rows(width / 2)), left = Math.min(...rows(2)), right = Math.min(...rows(width - 3));
        expect(mid).toBeLessThan(left);
        expect(left).toBe(right);
    });
});
