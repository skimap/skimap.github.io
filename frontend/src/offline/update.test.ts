import {afterEach, describe, expect, it, vi} from 'vitest'
import {setSaving} from './saving'
import {setFollowing} from './following'
import {holdPage} from './openWork'
import {applyPendingUpdate, applyUpdatesWhenHidden, checkForUpdates, offerUpdate, setPendingUpdate, shouldApplyUpdate, shouldCheckForUpdate, subscribeOffer, updateNow, updateOffered} from './update'

afterEach(() => { setSaving(false); setFollowing(false); });

const quiet = {waiting: true, hidden: false, saving: false, following: false, typing: false, openWork: false, untouched: false, idleMs: 5000};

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
    it('never throws away what is open: a route, an invitation, days being sent', () => {
        expect(shouldApplyUpdate({...quiet, openWork: true, idleMs: 60_000})).toBe(false);
        expect(shouldApplyUpdate({...quiet, openWork: true, hidden: true})).toBe(false);
    });
    it('waits while a route is followed or a text field has focus', () => {
        expect(shouldApplyUpdate({...quiet, following: true})).toBe(false);
        expect(shouldApplyUpdate({...quiet, typing: true})).toBe(false);
    });
    it('applies at once on a page that was not touched since it opened, unless something is open', () => {
        expect(shouldApplyUpdate({...quiet, untouched: true, idleMs: 0})).toBe(true);
        expect(shouldApplyUpdate({...quiet, untouched: true, idleMs: 0, openWork: true})).toBe(false);
        expect(shouldApplyUpdate({...quiet, untouched: true, idleMs: 0, saving: true})).toBe(false);
        expect(shouldApplyUpdate({...quiet, untouched: true, idleMs: 0, following: true})).toBe(false);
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

describe('open work', () => {
    it('keeps the update back until the last thing is closed', () => {
        const apply = vi.fn();
        setPendingUpdate(apply);
        holdPage('sheet', true);
        holdPage('days', true);
        expect(applyPendingUpdate(true)).toBe(false);
        holdPage('sheet', false);
        expect(applyPendingUpdate(true)).toBe(false);
        holdPage('days', false);
        expect(applyPendingUpdate(true)).toBe(true);
        expect(apply).toHaveBeenCalledTimes(1);
    });
});

describe('checkForUpdates', () => {
    const opened = (active: object | null) => {
        const doc = Object.assign(new EventTarget(), {visibilityState: 'visible'});
        vi.stubGlobal('document', doc);
        vi.stubGlobal('window', {setInterval: vi.fn()});
        const update = vi.fn(async () => {});
        checkForUpdates({active, update} as unknown as ServiceWorkerRegistration);
        return {update, comesBack: () => { doc.dispatchEvent(new Event('visibilitychange')); }};
    };
    afterEach(() => { vi.unstubAllGlobals(); });

    it('looks at the opening, because the browser itself looks many seconds later', () => {
        const o = opened({});
        expect(o.update).toHaveBeenCalledTimes(1);
        o.comesBack();
        expect(o.update).toHaveBeenCalledTimes(1); // that was less than ten minutes ago
    });
    it('does not look on the first visit, which has just loaded the newest', () => {
        expect(opened(null).update).not.toHaveBeenCalled();
    });
});

describe('the first touch', () => {
    const page = () => {
        const doc = Object.assign(new EventTarget(), {visibilityState: 'visible', activeElement: null});
        vi.stubGlobal('document', doc);
        applyUpdatesWhenHidden();
        return {
            does: (event: string) => { doc.dispatchEvent(new Event(event)); },
            shows: (state: string) => { doc.visibilityState = state; doc.dispatchEvent(new Event('visibilitychange')); },
        };
    };
    afterEach(() => { applyPendingUpdate(true); vi.unstubAllGlobals(); });

    it('ends the time in which a new version comes at once; a mouse passing over does not', () => {
        const p = page(), first = vi.fn(), second = vi.fn();
        setPendingUpdate(first);
        p.does('pointermove');
        expect(applyPendingUpdate(false)).toBe(true);
        p.does('pointerdown');
        setPendingUpdate(second);
        expect(applyPendingUpdate(false)).toBe(false);
        expect(second).not.toHaveBeenCalled();
    });
    it('is waited for again when the person comes back to the app', () => {
        const p = page();
        p.does('pointerdown');
        p.shows('hidden');
        p.shows('visible');
        setPendingUpdate(vi.fn());
        expect(applyPendingUpdate(false)).toBe(true);
    });
});

describe('the offer on the map', () => {
    afterEach(() => { applyPendingUpdate(true); offerUpdate(); });

    it('is there while a version waits that cannot come by itself yet, and goes when it is taken', () => {
        const heard = vi.fn(), stop = subscribeOffer(heard);
        offerUpdate();
        expect(updateOffered()).toBe(false);
        setPendingUpdate(vi.fn());
        offerUpdate();
        offerUpdate();
        expect(updateOffered()).toBe(true);
        expect(heard).toHaveBeenCalledTimes(1);
        applyPendingUpdate(true);
        expect(updateOffered()).toBe(false);
        expect(heard).toHaveBeenCalledTimes(2);
        stop();
    });
    it('is not made during a save, on a followed route or over something open', () => {
        setPendingUpdate(vi.fn());
        for (const busy of [setSaving, setFollowing, (on: boolean) => holdPage('days', on)]) {
            busy(true);
            offerUpdate();
            expect(updateOffered()).toBe(false);
            busy(false);
            offerUpdate();
            expect(updateOffered()).toBe(true);
        }
    });
});

describe('updateNow (the button)', () => {
    class Worker extends EventTarget {
        postMessage = vi.fn();
        constructor(public state: string) { super(); }
        to(state: string) { this.state = state; this.dispatchEvent(new Event('statechange')); }
    }
    const registration = (r: {installing?: Worker; waiting?: Worker; update?: () => Promise<unknown>; first?: boolean} = {}) =>
        ({update: vi.fn(r.update ?? (async () => {})), installing: r.installing ?? null, waiting: r.waiting ?? null,
            active: r.first ? null : {}}) as unknown as ServiceWorkerRegistration;
    const settle = () => new Promise(done => setTimeout(done));

    it('changes to a waiting version at once, without looking again, and loads the page when it is on', async () => {
        const apply = vi.fn(), reload = vi.fn(), w = new Worker('installed'), r = registration({waiting: w});
        setPendingUpdate(apply);
        expect(await updateNow(r, 50, reload)).toBe('updating');
        expect(r.update).not.toHaveBeenCalled();
        expect(w.postMessage).toHaveBeenCalledWith({type: 'SKIP_WAITING'});
        expect(reload).not.toHaveBeenCalled();
        w.to('activating');
        w.to('activated');
        expect(reload).toHaveBeenCalledTimes(1);
        expect(applyPendingUpdate(true)).toBe(false); // the silent update does not do it again
        expect(apply).not.toHaveBeenCalled();
    });
    it('never interrupts a save or a followed route', async () => {
        const w = new Worker('installed');
        setSaving(true);
        expect(await updateNow(registration({waiting: w}))).toBe('busy');
        setSaving(false);
        setFollowing(true);
        expect(await updateNow(registration({waiting: w}))).toBe('busy');
        expect(w.postMessage).not.toHaveBeenCalled();
        setFollowing(false);
        expect(applyPendingUpdate(true)).toBe(true); // but the silent update does it afterwards
        expect(w.postMessage).toHaveBeenCalledTimes(1);
    });
    it('gives a second tap the same answer', async () => {
        const w = new Worker('installing'), r = registration({installing: w});
        const both = [updateNow(r, 1000), updateNow(r, 1000)];
        await settle();
        w.to('installed');
        expect(await Promise.all(both)).toEqual(['updating', 'updating']);
        expect(r.update).toHaveBeenCalledTimes(1);
        expect(w.postMessage).toHaveBeenCalledTimes(1);
    });
    it('says so when there is nothing new or no network', async () => {
        expect(await updateNow(registration())).toBe('latest');
        expect(await updateNow(registration({first: true, installing: new Worker('installing')}), 5)).toBe('latest');
        expect(await updateNow(registration({update: async () => { throw new TypeError('offline'); }}))).toBe('offline');
        expect(await updateNow(registration({update: () => new Promise(() => {})}), 5)).toBe('offline');
    });
    it('loads a waiting map build when there is no newer app, but not without a network', async () => {
        const apply = vi.fn();
        setPendingUpdate(apply);
        expect(await updateNow(registration({update: async () => { throw new TypeError('offline'); }}))).toBe('offline');
        expect(apply).not.toHaveBeenCalled();
        expect(await updateNow(registration())).toBe('updating');
        expect(apply).toHaveBeenCalledTimes(1);
        expect(await updateNow(registration())).toBe('latest');
    });
    it('waits for a version that is still being downloaded, also when workbox never announces it', async () => {
        const w = new Worker('installing');
        const answer = updateNow(registration({installing: w}), 1000);
        await settle();
        expect(w.postMessage).not.toHaveBeenCalled();
        w.to('installed');
        expect(await answer).toBe('updating');
        expect(w.postMessage).toHaveBeenCalledTimes(1);
    });
    it('a save begun during the download is not interrupted; the update comes by itself afterwards', async () => {
        const w = new Worker('installing');
        const answer = updateNow(registration({installing: w}), 1000);
        await settle();
        setSaving(true);
        w.to('installed'); // workbox does not announce it
        expect(await answer).toBe('busy');
        expect(w.postMessage).not.toHaveBeenCalled();
        setSaving(false);
        expect(applyPendingUpdate(true)).toBe(true);
        expect(w.postMessage).toHaveBeenCalledWith({type: 'SKIP_WAITING'});
    });
    it('a slow download is taken by the silent update once it is there', async () => {
        const w = new Worker('installing');
        expect(await updateNow(registration({installing: w}), 5)).toBe('offline');
        expect(applyPendingUpdate(true)).toBe(false);
        w.to('installed');
        expect(applyPendingUpdate(true)).toBe(true);
    });
    it('a download that fails or takes too long reads as no connection', async () => {
        const w = new Worker('installing');
        const answer = updateNow(registration({installing: w}), 1000);
        await settle();
        w.to('redundant');
        expect(await answer).toBe('offline');
        expect(await updateNow(registration({installing: new Worker('installing')}), 5)).toBe('offline');
    });
    it('without a service worker it loads the page again', async () => {
        const reload = vi.fn();
        expect(await updateNow(null, 5, reload)).toBe('updating');
        expect(reload).toHaveBeenCalledTimes(1);
    });
});
