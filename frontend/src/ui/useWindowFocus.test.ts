import {describe, expect, it, vi} from 'vitest'
import {createWindowStack} from './useWindowFocus'

describe('window stack', () => {
    it('Esc closes only the top window', () => {
        const s = createWindowStack();
        const a = vi.fn(), b = vi.fn();
        s.push(a); s.push(b);
        s.escape();
        expect(b).toHaveBeenCalledTimes(1);
        expect(a).not.toHaveBeenCalled();
    });
    it('after the top one is removed the next is on top', () => {
        const s = createWindowStack();
        const a = vi.fn(), b = vi.fn();
        s.push(a);
        const leaveB = s.push(b);
        leaveB();
        s.escape();
        expect(a).toHaveBeenCalledTimes(1);
        expect(b).not.toHaveBeenCalled();
        expect(s.size()).toBe(1);
    });
    it('removing a lower window leaves the top in place, and an empty stack ignores Esc', () => {
        const s = createWindowStack();
        const a = vi.fn(), b = vi.fn();
        const leaveA = s.push(a); s.push(b);
        leaveA();
        s.escape();
        expect(b).toHaveBeenCalledTimes(1);
        const e = createWindowStack();
        expect(() => e.escape()).not.toThrow();
    });
});

describe('escapeCloses', () => {
    it('Esc closes the window unless something inside already handled it', async () => {
        const {escapeCloses} = await import('./useWindowFocus');
        expect(escapeCloses({key: 'Escape', defaultPrevented: false})).toBe(true);
        expect(escapeCloses({key: 'Escape', defaultPrevented: true})).toBe(false);
        expect(escapeCloses({key: 'a', defaultPrevented: false})).toBe(false);
    });
});
