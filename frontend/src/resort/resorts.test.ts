import {describe, expect, it, vi} from 'vitest'
import {filterRuns, gradesOf, inSight, knownRuns, loadResorts, parseResortLink, parseResortPath, parseResorts, resortBy, resortUrl, summary, type Resort, type ResortRun} from './resorts'

const run = (over: Partial<ResortRun> = {}): ResortRun =>
    ({name: '1 · Blaue', signed: 0, len: 400, avg: 23, max: 38, sections: 2, steeper: 0, rec: 3, at: 's1', c: [14.9, 47.7], ...over});
const resort = (over: Partial<Resort> = {}): Resort =>
    ({id: 'h', slug: 'hochkar', name: 'Hochkar', country: 'AT', box: [14.8, 47.6, 15, 47.8], recordings: 5, last: 2027, marked: 21, runs: [run()], ...over});
const doc = (...rows: unknown[]) => ({format: 1, resorts: rows});

describe('parseResorts', () => {
    it('reads what the map build writes', () => {
        expect(parseResorts(doc(resort()))).toEqual([resort()]);
        const bare = {...resort({runs: [run({signed: null, rough: true})]}), country: undefined, last: undefined};
        expect(parseResorts(doc(bare))[0].runs[0]).toMatchObject({signed: null, rough: true});
    });
    it('reads the runs that nobody has recorded yet; files without them have none to tell', () => {
        const missing = [{name: '9a', signed: 1, c: [14.9, 47.7]}, {name: 'Zufahrt', signed: null, c: [14.9, 47.7]}];
        expect(parseResorts(doc({...resort(), missing}))[0].missing).toEqual(missing);
        expect(parseResorts(doc({...resort(), missing: [...missing, {name: 'x'}, null]}))[0].missing).toEqual(missing);
        expect(parseResorts(doc(resort()))[0].missing).toBeUndefined();
    });
    it('leaves out what it cannot show, and keeps the rest', () => {
        const bad = [null, 3, {...resort(), slug: ''}, {...resort(), box: [1, 2, 3]}, {...resort(), runs: 'x'}, {...resort(), box: [1, 2, 3, NaN]}];
        expect(parseResorts(doc(...bad, resort()))).toHaveLength(1);
        const runs = [run(), {...run(), avg: 'x'}, {...run(), signed: 5}, {...run(), c: [1]}, {...run(), at: 3}];
        expect(parseResorts(doc({...resort(), runs}))[0].runs).toHaveLength(1);
        expect(parseResorts(doc({...resort(), runs: []}))).toEqual([]);
    });
    it('reads no other format', () => {
        for (const json of [null, [], {format: 2, resorts: [resort()]}, {format: 1}]) expect(parseResorts(json)).toEqual([]);
    });
});

describe('knownRuns', () => {
    it('are the marked runs that are not missing: some are recorded under the name of the run beside them', () => {
        const missing = [{name: 'x', signed: 1 as const, c: [14, 47] as [number, number]}];
        expect(knownRuns(resort({marked: 4, missing, beside: [0, 2]}))).toBe(3);
        expect(knownRuns(resort({marked: 21}))).toBe(1); // files of older builds do not say
    });
    it('reads that a page is a pass', () => {
        expect(parseResorts(doc({...resort(), pass: true}))[0].pass).toBe(true);
        expect(parseResorts(doc(resort()))[0].pass).toBeUndefined();
    });
    it('reads their colours', () => {
        expect(parseResorts(doc({...resort(), missing: [], beside: [0, 7, 'x', 2]}))[0].beside).toEqual([0, 2]);
    });
});

describe('loadResorts', () => {
    it('loads once, and again after a failure', async () => {
        const good = vi.fn(async () => new Response(JSON.stringify(doc(resort()))));
        const bad = vi.fn(async () => new Response('', {status: 500}));
        await expect(loadResorts('u1', bad)).rejects.toThrow();
        expect(await loadResorts('u1', good)).toHaveLength(1);
        await loadResorts('u1', good);
        expect(good).toHaveBeenCalledTimes(1);
    });
});

describe('resortBy', () => {
    const big = resort({id: 'pass', slug: 'pass', name: 'Pass', box: [14, 47, 16, 49]});
    const list = [big, resort()];
    it('finds an area by its id, its address, or its name', () => {
        expect(resortBy(list, {id: 'h'})?.slug).toBe('hochkar');
        expect(resortBy(list, {slug: 'HOCHKAR'})?.id).toBe('h');
        expect(resortBy(list, {name: 'hochkar', at: [47.7, 14.9]})?.id).toBe('h');
        expect(resortBy(list, {slug: 'nincs'})).toBeNull();
    });
    it('falls back to the smallest area the point lies in, never to a far one of the same name', () => {
        expect(resortBy(list, {id: 'unknown', name: 'Göstling', at: [47.7, 14.9]})?.id).toBe('h');
        expect(resortBy(list, {name: 'Hochkar', at: [48.9, 15.9]})?.id).toBe('pass');
        expect(resortBy(list, {name: 'Hochkar', at: [40, 5]})).toBeNull();
    });
});

describe('the page', () => {
    const list = [run({name: 'c', avg: 30, signed: 1, steeper: 1}), run({name: 'a', avg: 12}), run({name: 'b', avg: 12, max: 50, signed: null})];
    it('has the gentlest run first', () => {
        expect(filterRuns(list, 'all').map(r => r.name)).toEqual(['a', 'b', 'c']);
        expect(filterRuns(list, 1).map(r => r.name)).toEqual(['c']);
    });
    it('offers only the colours that are there', () => {
        expect(gradesOf(list)).toEqual([0, 1]);
    });
    it('counts what is steeper than marked, what is not, and what is known too little; an unmarked run is none of these', () => {
        expect(summary([...list, run({rough: true})])).toEqual({within: 1, steeper: 1, few: 1});
    });
});

describe('the address', () => {
    it('is short and carries nothing else', () => {
        expect(resortUrl('https://siterkep.hu/', {slug: 'val-gardena'})).toBe('https://siterkep.hu/t/val-gardena');
        expect(resortUrl('https://siterkep.hu/', {slug: 'skicircus-saalbach', short: 'saalbach'})).toBe('https://siterkep.hu/t/saalbach');
        expect(parseResortPath('/t/val-gardena')).toBe('val-gardena');
        expect(parseResortPath('/t/Saalbach/')).toBe('saalbach');
        for (const s of ['/t/saalbach/en', '/t/saalbach/en/']) expect(parseResortPath(s)).toBe('saalbach');
        expect(parseResortPath('/t/en')).toBe('en');
        expect(parseResortLink('?terep=val-gardena')).toBe('val-gardena');
    });
    it('refuses what is no name of an area', () => {
        for (const s of ['/', '/t/', '/t/a/b', '/x/a', '/t/<b>']) expect(parseResortPath(s)).toBeNull();
        for (const s of ['', '?terep=', '?terep=<b>', `?terep=${'a'.repeat(200)}`, '?pin=1,2']) expect(parseResortLink(s)).toBeNull();
    });
});

describe('inSight', () => {
    const box: Resort['box'] = [14.8, 47.6, 15, 47.8];
    it('holds while any of the area is on the screen', () => {
        expect(inSight(box, [14.9, 47.7, 14.95, 47.72])).toBe(true);
        expect(inSight(box, [14.99, 47.79, 16, 49])).toBe(true);
        expect(inSight(box, [15.1, 47.6, 15.3, 47.8])).toBe(false);
    });
    it('does not hold for half of Europe', () => {
        expect(inSight(box, [5, 40, 25, 55])).toBe(false);
    });
});
