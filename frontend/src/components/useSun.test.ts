import {describe, expect, it, vi} from 'vitest'
import {memoize} from './useSun'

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
