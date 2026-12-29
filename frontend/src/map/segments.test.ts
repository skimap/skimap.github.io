import {describe, expect, it} from 'vitest'
import {FLAT_DASH_COLOR} from '../legend'
import {believableMax, dropText, flatPattern, GRADE_COLORS, gradeOf, loadSegmentStats, roughKey, showVerdict, stretchOf, lowEdge, tiltChevron, tiltText, wayIcon, verdictKey, type SegmentStats} from './segments'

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

// [east, north] metres from a point
const line = (...m: [number, number][]): [number, number][] =>
    m.map(([e, n]) => [12.69 + e / (111195 * Math.cos(47.2 * Math.PI / 180)), 47.2 + n / 111195]);
const section = (more: Partial<SegmentStats>) => ({...ROW, tilt: 12, width: 30, heading: 0, line: NORTH, ...more}) as SegmentStats;
const edgeOf = (more: Partial<SegmentStats>) => lowEdge(section(more)).features[0]?.geometry.coordinates;

describe('lowEdge', () => {
    it('is the edge that the map build measured, with its side and the width of its band', () => {
        const low = line([20, 0], [22, 95]);
        const [f] = lowEdge(section({low})).features;
        expect(f.geometry.coordinates).toEqual(low);
        expect(f.properties).toEqual({s: 1, w: 15});
        expect(lowEdge(section({low, tilt: -12})).features[0].properties.s).toBe(-1);
    });
    it.each([[3, 11], [-9.9, 11], [10, 15], [-19.9, 15], [20, 20], [-60, 20]])('has a band for a tilt of %s%% that is %s px wide', (tilt, w) =>
        expect(lowEdge(section({tilt})).features[0].properties.w).toBe(w));
    it('is half the width out from the centre line on a map from an older build, right of travel for a positive tilt', () => {
        for (const [e] of edgeOf({})) { expect(e).toBeGreaterThan(12.69); expect(metres([12.69, 47.2], [e, 47.2])).toBeCloseTo(15, 0); }
        for (const [e] of edgeOf({tilt: -12})) expect(e).toBeLessThan(12.69);
        for (const [e] of edgeOf({line: [...NORTH].reverse() as [number, number][], heading: 180})) expect(e).toBeLessThan(12.69);
        expect(metres(edgeOf({})[0], edgeOf({}).slice(-1)[0])).toBeCloseTo(95, 0);
    });
    it('keeps off the centre line on a narrow section', () => expect(metres([12.69, 47.2], edgeOf({width: 6})[0])).toBeGreaterThan(7));
    it('leaves out a short hook against the heading at either end, and keeps a true hairpin', () => {
        const north = (p: number[]) => (p[1] - 47.2) * 111195;
        const start = edgeOf({line: line([0, 0], [0, -27], [1, 73])});
        expect(start.every((p, i) => i === 0 || p[1] > start[i - 1][1])).toBe(true);
        for (const p of edgeOf({line: line([0, 0], [0, 100], [1, 73])})) expect(north(p)).toBeLessThan(101);
        expect(edgeOf({line: line([0, 0], [0, 80], [20, 80], [20, 0])})).toHaveLength(37); // 180 m of line, every 5 m
    });
    it('is nothing without a tilt, without a line, or for a link and a flat area', () => {
        for (const more of [{tilt: null}, {line: undefined}, {line: line([0, 0])}, {kind: 'link'}, {kind: 'hub'}] as Partial<SegmentStats>[])
            expect(lowEdge(section(more)).features).toEqual([]);
    });
});

describe('tiltChevron', () => {
    const dark = (name: string) => {
        const {width, data} = tiltChevron(name)!;
        const rows = Array.from({length: width}, (_, y) => y).filter(y => data[(y * width + width / 2) * 4 + 3] === 255);
        return rows.reduce((a, b) => a + b, 0) / rows.length - (width - 1) / 2;
    };
    it('has its tip below the line for the right side, above it for the left', () => {
        expect(dark('tilt-right')).toBeGreaterThan(2);
        expect(dark('tilt-left')).toBeCloseTo(-dark('tilt-right'), 5);
    });
    it('knows no other names', () => expect(tiltChevron('way-arrow-dark')).toBeNull());
});

describe('flatPattern', () => {
    it('draws level dashes in the key\'s colour with nothing between them, and nothing for another name', () => {
        const p = flatPattern('flat-ground')!;
        expect(p.data.length).toBe(p.width * p.height * 4);
        const at = (x: number, y: number) => Array.from(p.data.slice((y * p.width + x) * 4, (y * p.width + x) * 4 + 4));
        const dash = [1, 3, 5].map(i => parseInt(FLAT_DASH_COLOR.slice(i, i + 2), 16)).concat(255);
        expect(at(4, 8)).toEqual(dash);
        expect(at(20, 24)).toEqual(dash); // the second row, shifted by half
        expect(at(4, 24)[3]).toBe(0);
        expect(at(0, 0)[3]).toBe(0);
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
        expect(wayIcon('way-arrow-tilt')).toBeNull();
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

describe('gradeOf', () => {
    it.each([[25, 0], [25.1, 1], [40, 1], [40.1, 2]])('grades %s%% as %s', (pct, g) => expect(gradeOf(pct)).toBe(g));
});

describe('the average against the marked colour, and the steep stretch', () => {
    const PLAIN = {...S, kind: undefined, up: undefined, rough: false} as SegmentStats;
    it.each([
        [{signed: 0, measured: 1, avg: 20, max: 39, verdict: 'within'}, 'seg.within', {grade: 1, pct: 39}],
        [{signed: 0, measured: 1, avg: 26, max: 33, verdict: 'within'}, 'seg.edge', null],
        [{signed: 2, measured: 1, avg: 30, max: 38, verdict: 'within'}, 'seg.easier', null],
        [{signed: 1, measured: 1, avg: 20, max: 30, verdict: 'within'}, 'seg.within', {grade: 1, pct: 30}],
        [{signed: 0, measured: 2, avg: 33, max: 47, verdict: 'steeper', steps: 1}, 'seg.steeper', {grade: 2, pct: 47}],
    ])('%o', (over, key, stretch) => {
        const s = {...PLAIN, ...over} as SegmentStats;
        expect(verdictKey(s)).toBe(key);
        expect(stretchOf(s)).toEqual(stretch);
    });
    it.each([{kind: 'link', avg: -30, max: -45}, {kind: 'hub'}, {up: 6}, {rough: true}, {avg: null}, {max: null}, {measured: null}])('no stretch for %o', over =>
        expect(stretchOf({...PLAIN, signed: 0, measured: 2, avg: 20, max: 45, ...over} as SegmentStats)).toBeNull());
    it('has no verdict to show without an average', () => {
        expect(showVerdict({...PLAIN, measured: 1, avg: 20})).toBe(true);
        expect(showVerdict({...PLAIN, measured: 1, avg: null})).toBe(false);
    });
});

describe('roughKey', () => {
    it.each([
        [{rough: true, passes: 2}, 'seg.rough'], [{rough: true, passes: 3}, 'seg.roughPart'], [{rough: false, passes: 1}, null],
    ])('%o gives %s', (over, key) => expect(roughKey({...S, ...over} as SegmentStats)).toBe(key));
});

describe('GRADE_COLORS', () => {
    it('is blue, red, black', () => expect(GRADE_COLORS).toEqual(['#0d4fb0', '#d7262b', '#141a26']));
});

describe('believableMax', () => {
    it('refuses what no slope is, and a spike from a few recordings', () => {
        expect(believableMax({avg: 40, max: 235, d: [1, 2, 3, 4, 5]})).toBe(false);
        expect(believableMax({avg: 12, max: 60, d: [1, 2]})).toBe(false);
        expect(believableMax({avg: 12, max: 60, d: [1, 2, 3, 4]})).toBe(true);
        expect(believableMax({avg: 20, max: 39, d: [1]})).toBe(true);
        expect(believableMax({avg: -5, max: -2})).toBe(true);
        expect(believableMax({avg: 4, max: null})).toBe(true);
    });
});
