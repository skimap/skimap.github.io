import {afterEach, describe, expect, it, vi} from 'vitest'
import {setSaving} from './saving'
import {applyPendingUpdate, setPendingUpdate, shouldApplyUpdate, shouldCheckForUpdate} from './update'

afterEach(() => setSaving(false));

const quiet = {waiting: true, hidden: false, saving: false, following: false, typing: false, idleMs: 5000};

describe('shouldApplyUpdate', () => {
    it('applies at once when hidden, waiting and not saving', () => {
        expect(shouldApplyUpdate({...quiet, hidden: true, idleMs: 0, typing: true})).toBe(true);
    });
    it('never applies while a route is followed, not even with the screen locked', () => {
        expect(shouldApplyUpdate({...quiet, hidden: true, following: true})).toBe(false);
        expect(shouldApplyUpdate({...quiet, following: true})).toBe(false);
    });
    it('applies a visible page after 5 s without touch when nothing is busy', () => {
        expect(shouldApplyUpdate(quiet)).toBe(true);
        expect(shouldApplyUpdate({...quiet, idleMs: 4999})).toBe(false);
    });
    it('waits while a route is followed or a text field has focus', () => {
        expect(shouldApplyUpdate({...quiet, following: true})).toBe(false);
        expect(shouldApplyUpdate({...quiet, typing: true})).toBe(false);
    });
    it('never applies during a save or without a waiting update', () => {
        expect(shouldApplyUpdate({...quiet, saving: true})).toBe(false);
        expect(shouldApplyUpdate({...quiet, hidden: true, saving: true})).toBe(false);
        expect(shouldApplyUpdate({...quiet, waiting: false})).toBe(false);
        expect(shouldApplyUpdate({...quiet, waiting: false, hidden: true})).toBe(false);
    });
});

describe('shouldCheckForUpdate', () => {
    it('checks at most once per 10 minutes', () => {
        expect(shouldCheckForUpdate(null, 1000)).toBe(true);
        expect(shouldCheckForUpdate(0, 10 * 60_000 - 1)).toBe(false);
        expect(shouldCheckForUpdate(0, 10 * 60_000)).toBe(true);
    });
});

describe('applyPendingUpdate', () => {
    it('applies the remembered update once, when hidden and not saving', () => {
        const apply = vi.fn();
        setPendingUpdate(apply);
        expect(applyPendingUpdate(false)).toBe(false);
        setSaving(true);
        expect(applyPendingUpdate(true)).toBe(false);
        setSaving(false);
        expect(applyPendingUpdate(true)).toBe(true);
        expect(applyPendingUpdate(true)).toBe(false);
        expect(apply).toHaveBeenCalledTimes(1);
    });
});
