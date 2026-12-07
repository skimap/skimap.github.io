import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {createLongPress} from './longPress'

describe('createLongPress', () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });

    it('fires after 500 ms with the payload', () => {
        const fire = vi.fn();
        const lp = createLongPress<string>(fire);
        lp.start(10, 10, 'here');
        vi.advanceTimersByTime(499);
        expect(fire).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        expect(fire).toHaveBeenCalledWith('here');
    });
    it('survives a wobble of up to 10 px', () => {
        const fire = vi.fn();
        const lp = createLongPress<string>(fire);
        lp.start(10, 10, 'x');
        lp.move(16, 18);
        vi.advanceTimersByTime(500);
        expect(fire).toHaveBeenCalledTimes(1);
    });
    it('is cancelled by moving further than 10 px', () => {
        const fire = vi.fn();
        const lp = createLongPress<string>(fire);
        lp.start(10, 10, 'x');
        lp.move(10, 22);
        vi.advanceTimersByTime(1000);
        expect(fire).not.toHaveBeenCalled();
    });
    it('is cancelled by cancel (touch end, map movement)', () => {
        const fire = vi.fn();
        const lp = createLongPress<string>(fire);
        lp.start(0, 0, 'x');
        lp.cancel();
        vi.advanceTimersByTime(1000);
        expect(fire).not.toHaveBeenCalled();
    });
    it('a new start replaces the pending one', () => {
        const fire = vi.fn();
        const lp = createLongPress<string>(fire);
        lp.start(0, 0, 'a');
        vi.advanceTimersByTime(300);
        lp.start(0, 0, 'b');
        vi.advanceTimersByTime(600);
        expect(fire).toHaveBeenCalledTimes(1);
        expect(fire).toHaveBeenCalledWith('b');
    });
});
