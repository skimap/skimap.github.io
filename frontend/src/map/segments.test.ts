import {describe, expect, it} from 'vitest'
import type {LineString} from 'geojson'
import {FLAT_COLOR, FLAT_DASH_COLOR} from '../legend'
import {dropText, flatPattern, GRADE_COLORS, loadSegmentStats, tiltText, tiltTicks, wayIcon, TICK_M, TICK_EVERY_M, verdictKey, type SegmentStats} from './segments'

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

// 95 m due north
const NORTH: [number, number][] = [[12.69, 47.2], [12.69, 47.2 + 95 / 111195]];

describe('tiltTicks', () => {
    const coords = (tilt: number, width = 30, line = NORTH, heading = 0) =>
        tiltTicks(line, tilt, width, heading).features.map(f => (f.geometry as LineString).coordinates);
    it('is only two-point lines, nothing that could be an arrowhead', () => {
        const fc = tiltTicks(NORTH, 12, 30, 0);
        for (const f of fc.features) {
            expect(f.geometry.type).toBe('LineString');
            expect((f.geometry as LineString).coordinates).toHaveLength(2);
        }
    });
    it('puts a tick of about 6 m every 15 m', () => {
        const got = coords(12);
        expect(got).toHaveLength(Math.floor(95 / TICK_EVERY_M));
        for (const [a, b] of got) expect(metres(a, b)).toBeCloseTo(TICK_M, 1);
        expect(metres(got[0][0], got[1][0])).toBeCloseTo(TICK_EVERY_M, 1);
    });
    it('sits on the right of travel for a positive tilt, on the left for a negative one', () => {
        for (const [a, b] of coords(12)) { // heading north: right is east
            expect(a[0]).toBeGreaterThan(12.69);
            expect(b[0]).toBeGreaterThan(a[0]);
            expect(b[1]).toBeCloseTo(a[1], 6);
        }
        for (const [a, b] of coords(-12)) { expect(a[0]).toBeLessThan(12.69); expect(b[0]).toBeLessThan(a[0]); }
        for (const [a] of coords(12, 30, [...NORTH].reverse() as [number, number][], 180)) expect(a[0]).toBeLessThan(12.69);
    });
    it('ends at the low edge, and stays off the centre line on a narrow segment', () => {
        const [a, b] = coords(12)[0];
        expect(metres([12.69, a[1]], b)).toBeCloseTo(15, 0);
        const [c] = coords(12, 6)[0];
        expect(metres([12.69, c[1]], c)).toBeGreaterThan(1);
    });
    it('draws one tick on a very short line and none without a line or a tilt', () => {
        expect(coords(12, 30, [[12.69, 47.2], [12.69, 47.20004]])).toHaveLength(1);
        expect(coords(12, 30, [[12.69, 47.2]])).toEqual([]);
        expect(coords(0)).toEqual([]);
    });
});

describe('tiltTicks on a hooked or bent line', () => {
    // [east, north] metres from a point
    const line = (...m: [number, number][]): [number, number][] =>
        m.map(([e, n]) => [12.69 + e / (111195 * Math.cos(47.2 * Math.PI / 180)), 47.2 + n / 111195]);
    const starts = (l: [number, number][], heading: number) =>
        tiltTicks(l, 12, 30, heading).features.map(f => (f.geometry as LineString).coordinates[0][1]);
    const north = (lat: number) => (lat - 47.2) * 111195;

    it('skips the ticks on a short hook against the heading, at either end', () => {
        // 27 m southwards first, then 100 m north: ticks every 15 m, those on the hook left out
        const atStart = starts(line([0, 0], [0, -27], [1, 73]), 0);
        expect(atStart).toHaveLength(starts(line([0, -27], [1, 100]), 0).length - 2);
        const atEnd = starts(line([0, 0], [0, 100], [1, 73]), 0);
        expect(atEnd).toHaveLength(starts(line([0, 0], [1, 127]), 0).length - 2);
        for (const lat of atEnd) expect(north(lat)).toBeLessThan(101);
    });
    it('keeps every tick of a true hairpin', () => {
        const hairpin = line([0, 0], [0, 80], [20, 80], [20, 0]);
        expect(starts(hairpin, 0)).toHaveLength(12); // 180 m of line
    });
});

describe('flatPattern', () => {
    it('draws level dashes in the key\'s colours, nothing for another name', () => {
        const p = flatPattern('flat-ground')!;
        expect(p.data.length).toBe(p.width * p.height * 4);
        const at = (x: number, y: number) => '#' + Array.from(p.data.slice((y * p.width + x) * 4, (y * p.width + x) * 4 + 3)).map(v => v.toString(16).padStart(2, '0')).join('');
        expect(at(0, 0)).toBe(FLAT_COLOR);
        expect(at(10, 5)).toBe(FLAT_DASH_COLOR);
        expect(at(2, 15)).toBe(FLAT_DASH_COLOR); // the second row runs over the tile's edge
        expect(at(10, 15)).toBe(FLAT_COLOR);
        expect(flatPattern('way-arrow-dark')).toBeNull();
    });
});

describe('wayIcon', () => {
    const at = (i: NonNullable<ReturnType<typeof wayIcon>>, x: number, y: number) =>
        Array.from(i.data.slice((y * i.width + x) * 4, (y * i.width + x) * 4 + 4));
    const inked = (i: NonNullable<ReturnType<typeof wayIcon>>) => (y: number) =>
        Array.from({length: i.width}, (_, x) => at(i, x, y)[3]).filter(a => a > 0).length;
    it('draws each shape pointing north', () => {
        for (const shape of ['arrow', 'two', 'chevron']) {
            const i = wayIcon(`way-${shape}-dark`)!;
            expect(i.data.length).toBe(i.width * i.height * 4);
            const rows = Array.from({length: i.height}, (_, y) => inked(i)(y)).filter(n => n > 0);
            expect(rows[0]).toBeLessThan(8); // a tip on top
        }
        const arrow = wayIcon('way-arrow-dark')!, two = wayIcon('way-two-dark')!;
        const last = (i: typeof arrow) => Array.from({length: i.height}, (_, y) => inked(i)(y)).filter(n => n > 0).slice(-1)[0];
        expect(last(arrow)).toBeGreaterThan(4); // a flat tail
        expect(last(two)).toBeLessThan(8); // a second tip
    });
    it('comes dark, white, and dark with a white edge', () => {
        const mid = (name: string) => { const i = wayIcon(name)!; return at(i, i.width / 2, i.height / 2); };
        expect(mid('way-arrow-dark')).toEqual([20, 26, 38, 255]);
        expect(mid('way-arrow-white')).toEqual([255, 255, 255, 255]);
        expect(mid('way-arrow-selected')).toEqual([20, 26, 38, 255]);
        const count = (name: string, red: number) => {
            const d = wayIcon(name)!.data;
            let n = 0;
            for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200 && d[i] === red) n++;
            return n;
        };
        expect(count('way-arrow-selected', 255)).toBeGreaterThan(50);
        expect(count('way-arrow-dark', 255)).toBe(0);
    });
    it('knows no other names', () => expect(wayIcon('airport')).toBeNull());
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

describe('a link or a hub', () => {
    it('leans to neither side', () => {
        for (const kind of ['link', 'hub'] as const) {
            expect(tiltText({...S, kind, tilt: 12, drop: 3})).toEqual({key: null});
            expect(dropText({...S, kind, tilt: 12, drop: 3})).toBeNull();
        }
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
