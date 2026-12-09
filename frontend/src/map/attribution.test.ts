import {describe, expect, it} from 'vitest'
import {collapseAttribution} from './attribution'

const box = (...cls: string[]) => {
    const set = new Set(cls);
    return {classList: {contains: (c: string) => set.has(c), remove: (c: string) => { set.delete(c); }}, set};
};

describe('collapseAttribution', () => {
    it('closes an open compact attribution to the info button', () => {
        const b = box('maplibregl-compact', 'maplibregl-compact-show');
        expect(collapseAttribution(b)).toBe(true);
        expect(b.set.has('maplibregl-compact-show')).toBe(false);
        expect(b.set.has('maplibregl-compact')).toBe(true);
    });
    it('does nothing when it is already collapsed', () => {
        const b = box('maplibregl-compact');
        expect(collapseAttribution(b)).toBe(false);
        expect(b.set.has('maplibregl-compact')).toBe(true);
    });
});
