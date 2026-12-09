import {describe, expect, it} from 'vitest'
import {padTop, safeAreaTop} from './safeArea'

describe('padTop', () => {
    it('adds the safe-area inset to the base padding', () => {
        expect(padTop(160, 59)).toBe(219);
        expect(padTop(90, 0)).toBe(90);
    });
    it('ignores a missing or invalid inset', () => {
        expect(padTop(90, NaN)).toBe(90);
        expect(padTop(90, -4)).toBe(90);
    });
});

describe('safeAreaTop', () => {
    const doc = (top: number) => {
        const probe = {style: {cssText: ''}, getBoundingClientRect: () => ({top}), remove() { removed = true; }};
        let removed = false;
        return {d: {createElement: () => probe, body: {append: () => {}}} as unknown as Document, probe, removed: () => removed};
    };
    it('measures env(safe-area-inset-top) through a probe and removes it', () => {
        const x = doc(47);
        expect(safeAreaTop(x.d)).toBe(47);
        expect(x.probe.style.cssText).toContain('env(safe-area-inset-top)');
        expect(x.removed()).toBe(true);
    });
});
