import {describe, expect, it} from 'vitest'
import {formatDate, formatLength, loadDescentStats, pickDescent} from './descents'

const ROW = {id: 3, file: 'a.gpx', date: '2019-04-06', season: 2019, len: 1234.5, drop: 310.2, top: 2000, bottom: 1690,
    avg: 21.4, max: 38.9, dur: 300, prof: [[0, 2000, 0]]};

function counting(body: unknown, status = 200) {
    const f = Object.assign(async () => {
        f.calls++;
        return new Response(JSON.stringify(body), {status});
    }, {calls: 0});
    return f;
}

describe('loadDescentStats', () => {
    it('maps descents by id', async () => {
        const stats = await loadDescentStats('https://t/a.json', counting([ROW]) as unknown as typeof fetch);
        expect(stats.get(3)?.max).toBe(38.9);
        expect(stats.get(3)).toEqual({id: 3, file: 'a.gpx', date: '2019-04-06', season: 2019, len: 1234.5, drop: 310.2, avg: 21.4, max: 38.9});
    });
    it('keeps the file and a null date', async () => {
        const row = {...ROW, id: 5, file: 'day-abc-1.gpx', date: null};
        const stats = await loadDescentStats('https://t/n.json', counting([row]) as unknown as typeof fetch);
        expect(stats.get(5)).toMatchObject({file: 'day-abc-1.gpx', date: null});
    });
    it('fetches a file once', async () => {
        const f = counting([ROW]);
        await loadDescentStats('https://t/b.json', f as unknown as typeof fetch);
        await loadDescentStats('https://t/b.json', f as unknown as typeof fetch);
        expect(f.calls).toBe(1);
    });
    it('rejects a failure and retries on the next call', async () => {
        const bad = counting('nope', 503);
        await expect(loadDescentStats('https://t/c.json', bad as unknown as typeof fetch)).rejects.toThrow();
        const good = counting([ROW]);
        expect((await loadDescentStats('https://t/c.json', good as unknown as typeof fetch)).size).toBe(1);
        expect(good.calls).toBe(1);
    });
});

describe('pickDescent', () => {
    it('takes the topmost feature', () => {
        expect(pickDescent([{properties: {d: 7}}, {properties: {d: 2}}])).toBe(7);
    });
    it('returns null for an empty tap', () => {
        expect(pickDescent([])).toBeNull();
    });
    it('ignores features without a descent id', () => {
        expect(pickDescent([{properties: {}}, {properties: {d: 0}}])).toBe(0);
    });
});

describe('formatLength', () => {
    it('shows metres under a kilometre and km above', () => {
        expect(formatLength(850.4, 'en')).toBe('850 m');
        expect(formatLength(1234.5, 'en')).toBe('1.2 km');
        expect(formatLength(1234.5, 'hu')).toBe('1,2 km');
        expect(formatLength(12345, 'hu')).toBe('12 km');
    });
});

describe('formatDate', () => {
    it('has no date for a visitor upload', () => {
        expect(formatDate(null, 'en')).toBeNull();
    });
    it('writes the day in the language', () => {
        expect(formatDate('2019-04-06', 'en')).toBe('6 April 2019');
        expect(formatDate('2019-04-06', 'hu')).toBe('2019. április 6.');
    });
    it.each(['', 'unknown', '2019-13-40'])('gives nothing for %j', d => {
        expect(formatDate(d, 'en')).toBeNull();
    });
});
