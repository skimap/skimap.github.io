import {describe, expect, it} from 'vitest'
import {fallbackAnchor, resolveAnchor} from './useAnchorRect'
import {popoverPosition} from './Popover'

describe('fallbackAnchor', () => {
    it('sits top right under the top bar, right-aligned at the viewport edge', () => {
        const r = fallbackAnchor(1440, 0);
        expect(r.right).toBe(1432);
        expect(r.top).toBe(8);
        expect(r.bottom).toBeGreaterThan(r.top);
    });
    it('leaves room for the right panel', () => {
        expect(fallbackAnchor(1440, 436).right).toBe(1440 - 436);
    });
    it('is used when there is no button, and the button wins when there is', () => {
        expect(resolveAnchor(null, 1440)).toEqual(fallbackAnchor(1440));
        const own = {left: 1, top: 2, right: 3, bottom: 4, width: 2, height: 2};
        expect(resolveAnchor({getBoundingClientRect: () => own}, 1440)).toBe(own);
    });
    it('hangs under the bar that holds the button, not under the button, so the card clears the bar', () => {
        const button = {left: 500, top: 12, right: 536, bottom: 48, width: 36, height: 36};
        const bar = {left: 480, top: 8, right: 632, bottom: 60, width: 152, height: 52};
        const el = {getBoundingClientRect: () => button, closest: (sel: string) => sel === '[data-popover-bar]' ? {getBoundingClientRect: () => bar} : null};
        expect(resolveAnchor(el, 640)).toMatchObject({left: 500, right: 536, bottom: 60});
        expect(popoverPosition(resolveAnchor(el, 640), {width: 640, height: 800}, 420).top).toBe(68);
    });
    it('gives an on-screen popover at 640 and 1440 px', () => {
        for (const w of [640, 1440]) {
            const pos = popoverPosition(fallbackAnchor(w), {width: w, height: 800}, 420);
            expect(pos.left).toBeGreaterThanOrEqual(8);
            expect(pos.left + 420).toBeLessThanOrEqual(w - 8 + 0.5);
            expect(pos.top).toBe(60);
        }
    });
});
