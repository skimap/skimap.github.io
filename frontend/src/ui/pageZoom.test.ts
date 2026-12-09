import {describe, expect, it} from 'vitest'
import {blocksPageZoom, MAP_SELECTOR} from './pageZoom'

const el = (insideMap: boolean) => ({closest: (s: string) => (s === MAP_SELECTOR && insideMap ? {} : null)}) as unknown as EventTarget;

describe('blocksPageZoom', () => {
    it('blocks a gesture that starts on the interface', () => {
        expect(blocksPageZoom(el(false))).toBe(true);
    });
    it('leaves a gesture on the map alone', () => {
        expect(blocksPageZoom(el(true))).toBe(false);
    });
    it('blocks when there is no element target (document, window, null)', () => {
        expect(blocksPageZoom(null)).toBe(true);
        expect(blocksPageZoom({} as EventTarget)).toBe(true);
    });
});
