import {afterEach, describe, expect, it, vi} from 'vitest'
import {setSaving} from './saving'
import {applyPendingUpdate, setPendingUpdate, shouldApplyUpdate} from './update'

afterEach(() => setSaving(false));

describe('shouldApplyUpdate', () => {
    it('needs a waiting update, a hidden page and no running save', () => {
        expect(shouldApplyUpdate({waiting: true, hidden: true, saving: false})).toBe(true);
        expect(shouldApplyUpdate({waiting: true, hidden: true, saving: true})).toBe(false);
        expect(shouldApplyUpdate({waiting: true, hidden: false, saving: false})).toBe(false);
        expect(shouldApplyUpdate({waiting: false, hidden: true, saving: false})).toBe(false);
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
