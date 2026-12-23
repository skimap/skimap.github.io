import {afterEach, describe, expect, it, vi} from 'vitest'
import {setSaving} from './saving'
import {setFollowing} from './following'
import {applyPendingUpdate, setPendingUpdate, shouldApplyUpdate, shouldCheckForUpdate, updateNow} from './update'

afterEach(() => { setSaving(false); setFollowing(false); });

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

describe('updateNow (the button)', () => {
    const drop = () => { applyPendingUpdate(true); };
    type Worker = {state: string; addEventListener: (e: string, f: () => void) => void; fail: () => void};
    const worker = (): Worker => {
        let changed = () => {};
        const w: Worker = {state: 'installing', addEventListener: (_e, f) => { changed = f; }, fail: () => { w.state = 'redundant'; changed(); }};
        return w;
    };
    const registration = (update: () => Promise<unknown>, installing: Worker | null = null) =>
        ({update: vi.fn(update), installing, waiting: null}) as unknown as ServiceWorkerRegistration;

    it('applies a waiting update at once, without looking again', async () => {
        const apply = vi.fn(), r = registration(async () => {});
        setPendingUpdate(apply);
        expect(await updateNow(r)).toBe('updating');
        expect(apply).toHaveBeenCalledTimes(1);
        expect(r.update).not.toHaveBeenCalled();
        expect(applyPendingUpdate(true)).toBe(false);
    });
    it('never interrupts a save or a followed route', async () => {
        const apply = vi.fn();
        setPendingUpdate(apply);
        setSaving(true);
        expect(await updateNow(registration(async () => {}))).toBe('busy');
        setSaving(false);
        setFollowing(true);
        expect(await updateNow(registration(async () => {}))).toBe('busy');
        expect(apply).not.toHaveBeenCalled();
        setFollowing(false);
        drop();
    });
    it('says so when there is nothing new or no network', async () => {
        expect(await updateNow(registration(async () => {}))).toBe('latest');
        expect(await updateNow(registration(async () => { throw new TypeError('offline'); }))).toBe('offline');
    });
    it('waits for a version that is still being downloaded, then applies it', async () => {
        const apply = vi.fn();
        const answer = updateNow(registration(async () => {}, worker()));
        await Promise.resolve();
        await Promise.resolve();
        setPendingUpdate(apply);
        expect(await answer).toBe('updating');
        expect(apply).toHaveBeenCalledTimes(1);
    });
    it('a save begun during the download is not interrupted; the update stays waiting', async () => {
        const apply = vi.fn();
        const answer = updateNow(registration(async () => {}, worker()));
        await Promise.resolve();
        await Promise.resolve();
        setSaving(true);
        setPendingUpdate(apply);
        expect(await answer).toBe('busy');
        expect(apply).not.toHaveBeenCalled();
        setSaving(false);
        expect(applyPendingUpdate(true)).toBe(true);
    });
    it('a download that fails or takes too long reads as no connection', async () => {
        const w = worker();
        const answer = updateNow(registration(async () => {}, w));
        await Promise.resolve();
        await Promise.resolve();
        w.fail();
        expect(await answer).toBe('offline');
        expect(await updateNow(registration(async () => {}, worker()), 5)).toBe('offline');
    });
    it('without a service worker it loads the page again', async () => {
        const reload = vi.fn();
        expect(await updateNow(null, 5, reload)).toBe('updating');
        expect(reload).toHaveBeenCalledTimes(1);
    });
});
