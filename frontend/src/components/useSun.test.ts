import {describe, expect, it, vi} from 'vitest'
import {failedBlockStatus, forecastDue, nextSlot} from './useSun'
import {memoize} from '../sun/findSun'
import {FORECAST_REUSE_MS} from '../sun/forecast'

describe('memoize', () => {
    it('makes one promise per key', async () => {
        const store = new Map<string, Promise<number>>();
        const make = vi.fn(async () => 1);
        await Promise.all([memoize(store, 'a', make), memoize(store, 'a', make)]);
        expect(make).toHaveBeenCalledTimes(1);
        await memoize(store, 'b', make);
        expect(make).toHaveBeenCalledTimes(2);
    });
    it('forgets a failed one, so the next ask tries again', async () => {
        const store = new Map<string, Promise<number>>();
        await expect(memoize(store, 'a', () => Promise.reject(new Error('x')))).rejects.toThrow('x');
        await Promise.resolve();
        expect(store.has('a')).toBe(false);
        await expect(memoize(store, 'a', async () => 2)).resolves.toBe(2);
    });
});

describe('forecastDue', () => {
    it('is due when never loaded or older than the reuse window', () => {
        expect(forecastDue(null, null, 1000)).toBe(true);
        expect(forecastDue(1000, null, 1000 + FORECAST_REUSE_MS - 1)).toBe(false);
        expect(forecastDue(1000, null, 1000 + FORECAST_REUSE_MS)).toBe(true);
    });
    it('does not retry within the window after an attempt, even offline with an old forecast', () => {
        const old = 0, tried = 5 * FORECAST_REUSE_MS;
        expect(forecastDue(old, tried, tried + 1000)).toBe(false);
        expect(forecastDue(null, tried, tried + 1000)).toBe(false);
        expect(forecastDue(old, tried, tried + FORECAST_REUSE_MS)).toBe(true);
    });
});

describe('nextSlot', () => {
    const now = {ymd: '2026-12-11', minutes: 480};
    it('the first entry takes the present moment', () => {
        expect(nextSlot({ymd: '2026-12-11', minutes: 720}, now, false)).toEqual(now);
    });
    it('a later entry on the same day keeps the chosen time', () => {
        expect(nextSlot({ymd: '2026-12-11', minutes: 720}, now, true)).toEqual({ymd: '2026-12-11', minutes: 720});
    });
    it('a kept slot from a past day gives the present moment', () => {
        expect(nextSlot({ymd: '2026-12-10', minutes: 720}, now, true)).toEqual(now);
    });
    it('a kept slot for tomorrow stays', () => {
        expect(nextSlot({ymd: '2026-12-12', minutes: 600}, now, true)).toEqual({ymd: '2026-12-12', minutes: 600});
    });
});

describe('failedBlockStatus', () => {
    it('an area listed in the European directory keeps its controls and weather when its block fails', () => {
        expect(failedBlockStatus('eu')).toBe('nosun');
    });
    it('a track resort whose block fails has no data', () => {
        expect(failedBlockStatus('main')).toBe('nodata');
    });
});
