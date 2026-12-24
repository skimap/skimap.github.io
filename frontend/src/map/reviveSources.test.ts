import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {REVIVE_MS, reviveSources} from './reviveSources'

type Handler = (e: unknown) => void;

/** The two things the watcher listens to, and one source whose description can fail. */
function setup(source: object = {url: 'pmtiles://x', setUrl: vi.fn()}) {
    const handlers = new Map<string, Set<Handler>>();
    const on = (type: string, fn: Handler) => { handlers.set(type, (handlers.get(type) ?? new Set()).add(fn)); };
    const off = (type: string, fn: Handler) => { handlers.get(type)?.delete(fn); };
    const fire = (type: string, e: unknown = {}) => [...handlers.get(type) ?? []].forEach(fn => fn(e));
    const map = {on, off, getSource: (id: string) => (id === 'basemap' ? source : undefined)};
    const target = {addEventListener: on, removeEventListener: off};
    const stop = reviveSources(map as unknown as Parameters<typeof reviveSources>[0],
        target as unknown as Parameters<typeof reviveSources>[1]);
    return {
        stop, handlers, setUrl: (source as {setUrl?: ReturnType<typeof vi.fn>}).setUrl!,
        dead: () => fire('error', {sourceId: 'basemap', error: new Error('x')}),
        tileFailed: () => fire('error', {sourceId: 'basemap', tile: {}, error: new Error('x')}),
        loaded: () => fire('sourcedata', {sourceId: 'basemap', sourceDataType: 'metadata'}),
        online: () => fire('online'),
    };
}

describe('reviveSources', () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });

    it('asks for a dead source again after 10, 30, 60 and 60 seconds', () => {
        expect(REVIVE_MS).toEqual([10_000, 30_000, 60_000]);
        const {setUrl, dead} = setup();
        dead();
        [10_000, 30_000, 60_000, 60_000].forEach((ms, i) => {
            vi.advanceTimersByTime(ms - 1);
            expect(setUrl).toHaveBeenCalledTimes(i);
            vi.advanceTimersByTime(1);
            expect(setUrl).toHaveBeenCalledTimes(i + 1);
            dead();
        });
        expect(setUrl).toHaveBeenLastCalledWith('pmtiles://x');
    });
    it('does nothing for one failed tile', () => {
        const {setUrl, tileFailed} = setup();
        tileFailed();
        vi.advanceTimersByTime(200_000);
        expect(setUrl).not.toHaveBeenCalled();
    });
    it('asks at once when the connection returns, and only once', () => {
        const {setUrl, dead, online} = setup();
        dead();
        online();
        expect(setUrl).toHaveBeenCalledTimes(1);
        vi.advanceTimersByTime(200_000);
        expect(setUrl).toHaveBeenCalledTimes(1);
    });
    it('starts over at 10 seconds after the source loaded', () => {
        const {setUrl, dead, loaded} = setup();
        dead();
        vi.advanceTimersByTime(10_000);
        dead();
        loaded();
        vi.advanceTimersByTime(200_000);
        expect(setUrl).toHaveBeenCalledTimes(1);
        dead();
        vi.advanceTimersByTime(10_000);
        expect(setUrl).toHaveBeenCalledTimes(2);
    });
    it('two errors for one source make one timer', () => {
        const {setUrl, dead} = setup();
        dead();
        dead();
        vi.advanceTimersByTime(39_000);
        expect(setUrl).toHaveBeenCalledTimes(1);
    });
    it('asks nothing after it was stopped', () => {
        const {setUrl, dead, online, stop, handlers} = setup();
        dead();
        stop();
        online();
        vi.advanceTimersByTime(200_000);
        expect(setUrl).not.toHaveBeenCalled();
        expect([...handlers.values()].every(fns => fns.size === 0)).toBe(true);
    });
    it('leaves a source without setUrl alone', () => {
        const {dead, online} = setup({type: 'geojson'});
        dead();
        expect(vi.getTimerCount()).toBe(0);
        expect(online).not.toThrow();
    });
});
