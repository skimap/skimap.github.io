import {describe, expect, it, vi} from 'vitest'
import {failedBlockStatus, findSun, forecastDue, memoize, nextSlot, type SunSources} from './useSun'
import {parseDirectory, sunKey, type SunDirectory} from '../sun/format'
import {keepRecent, type RecentCache} from '../sun/recent'
import {FORECAST_REUSE_MS} from '../sun/forecast'

describe('memoize', () => {
    it('makes one promise per key', async () => {
        const store = new Map<string, Promise<number>>();
        const make = vi.fn(async () => 1);
        await Promise.all([memoize(store, 'a', make), memoize(store, 'a', make)]);
        expect(make).toHaveBeenCalledTimes(1);
        await memoize(store, 'b', make);
        expect(make).toHaveBeenCalledTimes(2);
    });
    it('forgets a failed one, so the next ask tries again', async () => {
        const store = new Map<string, Promise<number>>();
        await expect(memoize(store, 'a', () => Promise.reject(new Error('x')))).rejects.toThrow('x');
        await Promise.resolve();
        expect(store.has('a')).toBe(false);
        await expect(memoize(store, 'a', async () => 2)).resolves.toBe(2);
    });
});

describe('forecastDue', () => {
    it('is due when never loaded or older than the reuse window', () => {
        expect(forecastDue(null, null, 1000)).toBe(true);
        expect(forecastDue(1000, null, 1000 + FORECAST_REUSE_MS - 1)).toBe(false);
        expect(forecastDue(1000, null, 1000 + FORECAST_REUSE_MS)).toBe(true);
    });
    it('does not retry within the window after an attempt, even offline with an old forecast', () => {
        const old = 0, tried = 5 * FORECAST_REUSE_MS;
        expect(forecastDue(old, tried, tried + 1000)).toBe(false);
        expect(forecastDue(null, tried, tried + 1000)).toBe(false);
        expect(forecastDue(old, tried, tried + FORECAST_REUSE_MS)).toBe(true);
    });
});

describe('nextSlot', () => {
    const now = {ymd: '2026-12-11', minutes: 480};
    it('the first entry takes the present moment', () => {
        expect(nextSlot({ymd: '2026-12-11', minutes: 720}, now, false)).toEqual(now);
    });
    it('a later entry on the same day keeps the chosen time', () => {
        expect(nextSlot({ymd: '2026-12-11', minutes: 720}, now, true)).toEqual({ymd: '2026-12-11', minutes: 720});
    });
    it('a kept slot from a past day gives the present moment', () => {
        expect(nextSlot({ymd: '2026-12-10', minutes: 720}, now, true)).toEqual(now);
    });
    it('a kept slot for tomorrow stays', () => {
        expect(nextSlot({ymd: '2026-12-12', minutes: 600}, now, true)).toEqual({ymd: '2026-12-12', minutes: 600});
    });
});

describe('failedBlockStatus', () => {
    it('an area listed in the European directory keeps its controls and weather when its block fails', () => {
        expect(failedBlockStatus('eu')).toBe('nosun');
    });
    it('a track resort whose block fails has no data', () => {
        expect(failedBlockStatus('main')).toBe('nodata');
    });
});

const NODE_FS = 'node:fs';
const fs = await import(/* @vite-ignore */ NODE_FS);
const bytes = new Uint8Array(fs.readFileSync(new URL('../sun/testdata/sun-small.bin', import.meta.url)));
const small = parseDirectory(bytes) as SunDirectory;
const berg = small.resorts[0];
const gz = bytes.slice(small.blocksStart + berg.offset, small.blocksStart + berg.offset + berg.length);

describe('findSun', () => {
    const OLD = 'https://t/v/1/sun.bin', NEW = 'https://t/v/2/sun.bin';
    const OLD_EU = 'https://t/v/1/sun-eu.bin', NEW_EU = 'https://t/v/2/sun-eu.bin';
    const head = bytes.slice(0, small.blocksStart);
    function setup(o: Partial<SunSources> & {stored?: [string, Uint8Array][]; online?: string} = {}) {
        const stored = new Map(o.stored);
        const kept = new Map<string, Response>();
        const cache: RecentCache = {
            match: async req => kept.get(req as string)?.clone(),
            put: async (req, res) => { kept.set(req as string, res); },
            delete: async req => kept.delete(req as string),
            keys: async () => [...kept.keys()].map(url => ({url}) as Request),
        };
        const fetchFn = (async (url: unknown, init?: RequestInit) => {
            if (url !== o.online) throw new TypeError('offline');
            const m = /bytes=(\d+)-(\d+)/.exec(new Headers(init?.headers).get('Range')!)!;
            return new Response(bytes.slice(+m[1], +m[2] + 1), {status: 206});
        }) as typeof fetch;
        const sources: SunSources = {
            url: NEW, euUrl: null, kept: cache, dirs: new Map(), blocks: new Map(),
            saved: async () => ({sun: [], suneu: []}),
            deps: {fetch: fetchFn, cache: {
                match: async req => { const hit = stored.get(req as string); return hit && new Response(hit.slice()); },
                put: async () => {},
            }},
            ...o,
        };
        return {sources, cache};
    }
    const savedPart = (url: string): [string, Uint8Array][] => [[sunKey(url, 'dir'), head], [sunKey(url, berg.name), gz]];
    const find = (s: SunSources) => findSun(berg.lat, berg.lon, s);

    it('shows a kept block offline when the manifest is of another build', async () => {
        const {sources, cache} = setup();
        await keepRecent({...berg, track: true}, gz, cache, 1);
        const found = (await find(sources))!;
        expect(found.dir).toBe('main');
        expect(found.info.name).toBe(berg.name);
        expect((await found.block!()).lon.length).toBeGreaterThan(0);
    });
    it('searches the kept resorts with 40 km for a track resort and 15 km for others', async () => {
        const {sources, cache} = setup();
        const at = (km: number) => findSun(berg.lat + km / 111.2, berg.lon, sources);
        await keepRecent({...berg, track: false}, gz, cache, 1);
        expect((await at(14))?.dir).toBe('eu');
        expect(await at(20)).toBeNull();
        await keepRecent({...berg, track: true}, gz, cache, 2);
        expect((await at(39))?.dir).toBe('main');
        expect(await at(41)).toBeNull();
    });
    it('says nothing is there when nothing loads and nothing is kept', async () => {
        expect(await find(setup().sources)).toBeNull();
    });
    it('uses a saved block of an older sun-eu.bin, before a kept one', async () => {
        const {sources, cache} = setup({url: null, euUrl: NEW_EU, stored: savedPart(OLD_EU),
            saved: async () => ({sun: [], suneu: [OLD_EU]})});
        await keepRecent({...berg, track: false, elev: 1}, gz, cache, 1);
        const block = await (await find(sources))!.block!();
        expect(block.info.elev).toBe(berg.elev);
    });
    it('uses the kept block when the directory loads and the block does not', async () => {
        const {sources, cache} = setup({stored: [[sunKey(NEW, 'dir'), head]]});
        await keepRecent({...berg, track: true, elev: 1}, gz, cache, 1);
        expect((await (await find(sources))!.block!()).info.elev).toBe(1);
    });
    it('takes the newer block over a kept one', async () => {
        const {sources, cache} = setup({online: NEW});
        await keepRecent({...berg, track: true, elev: 1}, gz, cache, 1);
        const block = await (await find(sources))!.block!();
        expect(block.info.elev).toBe(berg.elev);
        expect(block.gz).toEqual(gz);
    });
    it('falls back to the kept track resort when only the European directory loads and its block does not', async () => {
        const {sources, cache} = setup({euUrl: NEW_EU, stored: [[sunKey(NEW_EU, 'dir'), head]]});
        await keepRecent({...berg, name: 'Kept', track: true}, gz, cache, 1);
        expect((await (await find(sources))!.block!()).info.name).toBe('Kept');
    });
    it('fails like before when the block loads nowhere', async () => {
        const {sources} = setup({stored: [[sunKey(NEW, 'dir'), head]]});
        await expect((await find(sources))!.block!()).rejects.toThrow('offline');
    });
    it('uses a saved directory of an older sun.bin', async () => {
        const {sources} = setup({stored: savedPart(OLD), saved: async () => ({sun: [OLD], suneu: []})});
        expect((await (await find(sources))!.block!()).info.name).toBe(berg.name);
    });
    it('says a block from another build is stale, and takes the fresh one once the network is back', async () => {
        let online = '';
        const {sources} = setup({stored: [[sunKey(NEW, 'dir'), head], ...savedPart(OLD)], saved: async () => ({sun: [OLD], suneu: []})});
        const offline = sources.deps.fetch;
        sources.deps.fetch = (url, init) => (url === online ? setup({online}).sources.deps.fetch(url, init) : offline(url, init));
        expect((await (await find(sources))!.block!()).stale).toBe(true);
        online = NEW;
        expect((await (await find(sources))!.block!()).stale).toBeFalsy();
    });
    it('says a block under a saved directory of an older build is stale', async () => {
        const {sources} = setup({stored: savedPart(OLD), saved: async () => ({sun: [OLD], suneu: []})});
        expect((await (await find(sources))!.block!()).stale).toBe(true);
    });
    it('says a kept block is stale', async () => {
        const {sources, cache} = setup({stored: [[sunKey(NEW, 'dir'), head]]});
        await keepRecent({...berg, track: true}, gz, cache, 1);
        expect((await (await find(sources))!.block!()).stale).toBe(true);
    });
    it('does not repeat a failed block fetch when nothing is saved', async () => {
        const {sources} = setup({stored: [[sunKey(NEW, 'dir'), head]]});
        const fetchFn = vi.fn(sources.deps.fetch);
        sources.deps.fetch = fetchFn;
        await expect((await find(sources))!.block!()).rejects.toThrow('offline');
        expect(fetchFn).toHaveBeenCalledTimes(1);
    });
});
