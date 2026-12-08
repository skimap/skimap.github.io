import {describe, expect, it} from 'vitest'
import {liftCorners} from './corners'

const corner = () => ({style: {bottom: ''}});
const box = () => {
    const els: Record<string, {style: {bottom: string}}> = {'.maplibregl-ctrl-bottom-right': corner(), '.maplibregl-ctrl-bottom-left': corner()};
    return {els, c: {querySelector: (s: string) => els[s] as unknown as Element ?? null}};
};

describe('liftCorners', () => {
    it('lifts both bottom corners by the bar height and puts them back at 0', () => {
        const {els, c} = box();
        liftCorners(() => c, 120);
        expect(els['.maplibregl-ctrl-bottom-right'].style.bottom).toBe('120px');
        expect(els['.maplibregl-ctrl-bottom-left'].style.bottom).toBe('120px');
        liftCorners(() => c, 0);
        expect(els['.maplibregl-ctrl-bottom-right'].style.bottom).toBe('');
        expect(els['.maplibregl-ctrl-bottom-left'].style.bottom).toBe('');
    });
    it('does nothing, and does not throw, on a removed map or a missing corner', () => {
        expect(() => liftCorners(() => { throw new Error('removed'); }, 50)).not.toThrow();
        expect(() => liftCorners(() => ({querySelector: () => null}), 50)).not.toThrow();
    });
});
