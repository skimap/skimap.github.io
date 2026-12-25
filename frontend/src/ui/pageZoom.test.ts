import {describe, expect, it} from 'vitest'
import {blocksPageZoom, MAP_SELECTOR} from './pageZoom'

const el = (inside: string | null) => ({closest: (s: string) => (inside && s.includes(inside) ? {} : null)}) as unknown as EventTarget;

describe('blocksPageZoom', () => {
    it('blocks a gesture that starts on the interface', () => {
        expect(blocksPageZoom(el(null))).toBe(true);
    });
    it('leaves a gesture on the map alone', () => {
        expect(blocksPageZoom(el(MAP_SELECTOR))).toBe(false);
    });
    it('lets an open sheet be enlarged, and a zoomed page be put back from anywhere', () => {
        expect(blocksPageZoom(el('[role="dialog"]'))).toBe(false);
        expect(blocksPageZoom(el(null), true)).toBe(false);
    });
    it('blocks when there is no element target (document, window, null)', () => {
        expect(blocksPageZoom(null)).toBe(true);
        expect(blocksPageZoom({} as EventTarget)).toBe(true);
    });
});
