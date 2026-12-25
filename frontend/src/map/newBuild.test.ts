import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {buildGone, isNewBuild, watchBuild} from './newBuild'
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
