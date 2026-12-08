import {describe, expect, it, vi} from 'vitest'
import {positionFeed} from './position'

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
});
