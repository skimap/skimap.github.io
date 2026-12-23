import {describe, expect, it} from 'vitest'
import {createLoadGuard} from './loadGuard'

describe('createLoadGuard', () => {
    it('does not start a load for the key already current', () => {
        const g = createLoadGuard();
        expect(g.start('a')).not.toBeNull();
        expect(g.start('a')).toBeNull();
    });
    it('deactivate then reactivate on the same resort reloads', () => {
        const g = createLoadGuard();
        const first = g.start('a')!;
        g.reset();
        expect(g.isCurrent(first)).toBe(false);
        const again = g.start('a');
        expect(again).not.toBeNull();
        expect(g.isCurrent(again!)).toBe(true);
    });
    it('ignores a late success for A after B started', () => {
        const g = createLoadGuard();
        const a = g.start('a')!;
        const b = g.start('b')!;
        expect(g.isCurrent(a)).toBe(false);
        expect(g.isCurrent(b)).toBe(true);
    });
    it('a late failure for A leaves B intact', () => {
        const g = createLoadGuard();
        const a = g.start('a')!;
        const b = g.start('b')!;
        expect(g.fail(a)).toBe(false);
        expect(g.isCurrent(b)).toBe(true);
        expect(g.start('b')).toBeNull();
    });
    it('a failure of the current load lets the same key retry', () => {
        const g = createLoadGuard();
        const a = g.start('a')!;
        expect(g.fail(a)).toBe(true);
        expect(g.start('a')).not.toBeNull();
    });
    it('a nodata outcome (clear) invalidates loads in flight', () => {
        const g = createLoadGuard();
        const a = g.start('a')!;
        g.reset();
        expect(g.fail(a)).toBe(false);
    });
    it('a released key loads again, and its load stays current until then', () => {
        const g = createLoadGuard();
        const t = g.start('a')!;
        g.release(t);
        expect(g.isCurrent(t)).toBe(true);
        const next = g.start('a')!;
        expect(next).not.toBeNull();
        g.release(t);
        expect(g.start('a')).toBeNull();
    });
});
