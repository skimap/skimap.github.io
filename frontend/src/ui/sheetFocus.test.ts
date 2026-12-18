import {describe, expect, it} from 'vitest'
import {restoreTarget} from './sheetFocus'

const opener = (isConnected = true) => ({isConnected, focus() {}});
const body = {};
const inside = {};
const sheet = {contains: (n: unknown) => n === inside};

describe('restoreTarget', () => {
    it('returns a connected opener when focus is on body', () => {
        const o = opener();
        expect(restoreTarget(o, {}, body, sheet)).toBe(null); // some other element
        expect(restoreTarget(o, body as never, body, sheet)).toBe(o);
        expect(restoreTarget(o, null, body, sheet)).toBe(o);
    });
    it('gives null for a disconnected opener', () => {
        expect(restoreTarget(opener(false), body as never, body, sheet)).toBe(null);
    });
    it('gives the opener when focus is inside the sheet', () => {
        const o = opener();
        expect(restoreTarget(o, inside as never, body, sheet)).toBe(o);
    });
    it('leaves focus the person moved elsewhere alone', () => {
        expect(restoreTarget(opener(), {} as never, body, sheet)).toBe(null);
    });
    it('gives null without an opener', () => {
        expect(restoreTarget(null, body as never, body, sheet)).toBe(null);
    });
});
