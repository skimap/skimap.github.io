import {afterEach, describe, expect, it, vi} from 'vitest'
import {locate, noteFix, positionFeed} from './position'

const fix = {at: [47.1, 11.2] as [number, number], accuracy: 8, t: 1000};

describe('positionFeed', () => {
    it('gives pushed fixes to subscribers', () => {
        const fn = vi.fn();
        const off = positionFeed.subscribe(fn);
        positionFeed.push(fix);
        expect(fn).toHaveBeenCalledWith(fix);
        off();
    });

    it('stops after unsubscribe', () => {
        const fn = vi.fn();
        positionFeed.subscribe(fn)();
        positionFeed.push(fix);
        expect(fn).not.toHaveBeenCalled();
    });

    it('delivers errors to onError and not to fix subscribers', () => {
        const err = vi.fn();
        const fn = vi.fn();
        const offE = positionFeed.onError(err);
        const offF = positionFeed.subscribe(fn);
        positionFeed.fail('locate.unavailable');
        expect(err).toHaveBeenCalledWith('locate.unavailable');
        expect(fn).not.toHaveBeenCalled();
        offE();
        offF();
        positionFeed.fail('locate.unavailable');
        expect(err).toHaveBeenCalledTimes(1);
    });

    it('keeps delivering when one subscriber throws', () => {
        const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
        const bad = vi.fn(() => { throw new Error('boom'); });
        const good = vi.fn();
        const off1 = positionFeed.subscribe(bad);
        const off2 = positionFeed.subscribe(good);
        expect(() => positionFeed.push(fix)).not.toThrow();
        expect(good).toHaveBeenCalledWith(fix);
        const badErr = vi.fn(() => { throw new Error('boom'); });
        const goodErr = vi.fn();
        const off3 = positionFeed.onError(badErr);
        const off4 = positionFeed.onError(goodErr);
        expect(() => positionFeed.fail('locate.timeout')).not.toThrow();
        expect(goodErr).toHaveBeenCalledWith('locate.timeout');
        [off1, off2, off3, off4].forEach(o => o());
        spy.mockRestore();
    });
});

describe('locate', () => {
    const answer = (code: number) => vi.stubGlobal('navigator', {geolocation: {getCurrentPosition: (_: unknown, fail: (e: object) => void) => fail({code, PERMISSION_DENIED: 1})}});
    afterEach(() => vi.unstubAllGlobals());
    it('falls back to the place known a moment ago when the phone sends nothing new', async () => {
        answer(3);
        noteFix(47.2, 12.7, Date.now() - 60_000);
        await expect(locate()).resolves.toEqual([47.2, 12.7]);
    });
    it('does not use an old place, nor any after a refusal', async () => {
        answer(3);
        noteFix(47.2, 12.7, Date.now() - 10 * 60_000);
        await expect(locate()).rejects.toMatchObject({code: 3});
        noteFix(47.2, 12.7);
        answer(1);
        await expect(locate()).rejects.toMatchObject({code: 1});
    });
});
