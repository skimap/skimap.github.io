import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {buildGone, isNewBuild, updateAppAndMap, watchBuild} from './newBuild'
import {FULL} from './manifest.test'

const NEXT = {...FULL, version: '20261207-1200-def5678'};

describe('isNewBuild', () => {
    it('is true only for another version that came over the network', () => {
        expect(isNewBuild(FULL, {manifest: NEXT, fromKept: false})).toBe(true);
        expect(isNewBuild(FULL, {manifest: FULL, fromKept: false})).toBe(false);
        expect(isNewBuild(FULL, {manifest: NEXT, fromKept: true})).toBe(false);
    });
});

describe('watchBuild', () => {
    let doc: EventTarget & {visibilityState?: string};
    beforeEach(() => {
        vi.useFakeTimers();
        doc = Object.assign(new EventTarget(), {visibilityState: 'visible'});
        vi.stubGlobal('document', doc);
        vi.stubGlobal('window', globalThis);
    });
    afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

    it('tells once, when the page comes back after ten minutes and a newer map is live', async () => {
        const onNew = vi.fn(), load = vi.fn(async () => ({manifest: NEXT, fromKept: false}));
        watchBuild(FULL, onNew, load);
        doc.dispatchEvent(new Event('visibilitychange'));
        expect(load).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(11 * 60_000);
        doc.dispatchEvent(new Event('visibilitychange'));
        await vi.advanceTimersByTimeAsync(0);
        expect(onNew).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(60 * 60_000);
        expect(load).toHaveBeenCalledTimes(1);
    });
    it('looks at once when a file of the build is gone, but not for every file', async () => {
        const onNew = vi.fn(), load = vi.fn(async () => ({manifest: FULL, fromKept: false}));
        const stop = watchBuild(FULL, onNew, load);
        buildGone(); buildGone(); buildGone();
        expect(load).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(61_000);
        load.mockResolvedValue({manifest: NEXT, fromKept: false});
        buildGone();
        await vi.advanceTimersByTimeAsync(0);
        expect(onNew).toHaveBeenCalledTimes(1);
        stop();
        await vi.advanceTimersByTimeAsync(61_000);
        buildGone();
        expect(load).toHaveBeenCalledTimes(2);
    });
    it('stays quiet without a network and after it was stopped', async () => {
        const onNew = vi.fn(), load = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
        const stop = watchBuild(FULL, onNew, load);
        await vi.advanceTimersByTimeAsync(31 * 60_000);
        expect(load).toHaveBeenCalledTimes(1);
        stop();
        await vi.advanceTimersByTimeAsync(60 * 60_000);
        expect(load).toHaveBeenCalledTimes(1);
        expect(onNew).not.toHaveBeenCalled();
    });
});

describe('updateAppAndMap (the button)', () => {
    const watched = (shown: typeof FULL, live: typeof FULL) => {
        vi.stubGlobal('document', Object.assign(new EventTarget(), {visibilityState: 'visible'}));
        vi.stubGlobal('window', globalThis);
        const onNew = vi.fn(), load = vi.fn(async () => ({manifest: live, fromKept: false}));
        return {onNew, load, stop: watchBuild(shown, onNew, load)};
    };
    afterEach(() => { vi.unstubAllGlobals(); });

    it('looks for a newer map when the app is the latest, and then takes it', async () => {
        const w = watched(FULL, NEXT);
        const update = vi.fn(async () => w.onNew.mock.calls.length ? 'updating' as const : 'latest' as const);
        expect(await updateAppAndMap(update)).toBe('updating');
        w.stop();
    });
    it('says the latest only when the map is the latest too', async () => {
        const w = watched(FULL, FULL);
        expect(await updateAppAndMap(async () => 'latest')).toBe('latest');
        expect(w.load).toHaveBeenCalledTimes(1);
        w.stop();
    });
    it('does not look for a map when the app is updating, busy or offline', async () => {
        const w = watched(FULL, NEXT);
        for (const r of ['updating', 'busy', 'offline'] as const) expect(await updateAppAndMap(async () => r)).toBe(r);
        expect(w.load).not.toHaveBeenCalled();
        w.stop();
    });
});
