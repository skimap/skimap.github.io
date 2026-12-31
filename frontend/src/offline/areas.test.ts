import 'fake-indexeddb/auto'
import {tileIdToZxy} from 'pmtiles'
import {describe, expect, it, vi} from 'vitest'
import {FULL} from '../map/manifest.test'
import {Manifest, TILES_BASE} from '../map/manifest'
import {areaOfRecord, parseOfflineIndex, type OfflineArea, type OfflineIndex} from './extents'
import {
    alternativeUrls, archiveUrls, recordKey, shadeUrls, storeOptional, offlineManifest, assetUrls, jsonUrls, keepList, pruneAssetCache, savedSunUrls, defaultSaveDeps, deleteArea, fetchFile, saveArea, SAVE_PARALLELISM, updateBytes, type SaveDeps,
} from './areas'
import {areaState} from '../components/OfflineSheet'
import {type AreaRecord, type ArchiveKey, openTileStore, tileKey, type TileStore} from './store'

let n = 0;
async function fresh(): Promise<TileStore> {
    const store = await openTileStore(`areas-test-${++n}`);
    if (!store) throw new Error('store unavailable');
    return store;
}

const M1: Manifest = {...FULL, version: 'v1', tracks: 'v/1/tracks.pmtiles', descents: 'v/1/descents.json', segstats: 'v/1/segments.json', routes: 'v/1/routes.json'};
const M2: Manifest = {...M1, version: 'v2', tracks: 'v/2/tracks.pmtiles', descents: 'v/2/descents.json'};
const url = (m: Manifest, k: 'tracks' | 'basemap') => `${TILES_BASE}/${m[k]}`;

// 10 000 bytes with the index's json files. Tiles: tracks ids 1..8, basemap id 0.
const AREA: OfflineArea = {
    id: 'Alpha', name: 'Alpha', was: 'Alpha', point: [47, 19], bbox: [18.9, 46.9, 19.1, 47.1], sun: null, shade: 0,
    bytes: {tracks: 6000, basemap: 3850, heat: 0},
};
const INDEX: OfflineIndex = {json: {descents: 100, segstats: 50}, areas: [AREA]};
const LISTED: Partial<Record<ArchiveKey, number[]>> = {tracks: [1, 2, 3, 4, 5, 6, 7, 8], basemap: [0], europe: [2, 3]};
const listTiles: SaveDeps['areaTiles'] = async (_url, key) =>
    (LISTED[key] ?? []).map(id => { const [z, x, y] = tileIdToZxy(id); return {z, x, y, bytes: 100}; });
const TOTAL = 9;

const sig = () => new AbortController().signal;
const noop = () => {};

function makeDeps(store: TileStore, over: Partial<SaveDeps> = {}) {
    const calls: string[] = [];
    let live = 0;
    let peak = 0;
    const deps: SaveDeps = {
        store,
        areaTiles: listTiles,
        fetchTile: async (archiveUrl, z, x, y) => {
            calls.push(tileKey(archiveUrl, z, x, y));
            live++; peak = Math.max(peak, live);
            await new Promise(r => setTimeout(r, 1));
            live--;
            return new ArrayBuffer(100);
        },
        fetchTileJson: async archiveUrl => ({tiles: [archiveUrl]}),
        cacheAssets: vi.fn(async () => {}),
        cacheOptional: vi.fn(async (urls: string[]) => urls),
        estimate: async () => ({quota: 1e9, usage: 0}),
        persist: async () => true,
        ...over,
    };
    return {deps, calls, peak: () => peak};
}

const SUNNY: OfflineArea = {...AREA, sun: {file: 'sun', name: 'Alpha', bytes: 700}};

describe('saveArea sun data', () => {
    it('calls cacheSun after the assets when the manifest has sun, not otherwise', async () => {
        const order: string[] = [];
        const cacheSun = vi.fn(async (_file: 'sun' | 'suneu', _name: string, _m: Manifest) => { order.push('sun'); });
        const cacheAssets = vi.fn(async () => { order.push('assets'); });
        const withSun: Manifest = {...M1, sun: 'v/1/sun.bin'};
        const a = makeDeps(await fresh(), {cacheSun, cacheAssets});
        expect(await saveArea('Alpha', SUNNY, INDEX, withSun, a.deps, {signal: sig(), onProgress: noop})).toEqual({status: 'done'});
        expect(cacheSun).toHaveBeenCalledWith('sun', 'Alpha', withSun, expect.any(AbortSignal));
        expect(order).toEqual(['assets', 'sun']);
        cacheSun.mockClear();
        const b = makeDeps(await fresh(), {cacheSun});
        await saveArea('Alpha', SUNNY, INDEX, M1, b.deps, {signal: sig(), onProgress: noop});
        expect(cacheSun).not.toHaveBeenCalled();
    });
    it('takes a European area\'s block from sun-eu.bin under its own name, and records it', async () => {
        const store = await fresh();
        const cacheSun = vi.fn(async () => {});
        const m: Manifest = {...M1, sun: 'v/1/sun.bin', suneu: 'v/1/sun-eu.bin'};
        const eu: OfflineArea = {...AREA, sun: {file: 'suneu', name: 'Alpha (AT)', bytes: 700}};
        await saveArea('Alpha', eu, INDEX, m, makeDeps(store, {cacheSun}).deps, {signal: sig(), onProgress: noop});
        expect(cacheSun).toHaveBeenCalledWith('suneu', 'Alpha (AT)', m, expect.any(AbortSignal));
        expect((await store.getArea('Alpha'))!.sun).toBe(true);
    });
});

describe('saveArea sun failure', () => {
    it('still completes the area when cacheSun rejects', async () => {
        const store = await fresh();
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const cacheSun = vi.fn(async () => { throw new Error('no sun data for Alpha'); });
        const {deps, calls} = makeDeps(store, {cacheSun});
        const res = await saveArea('Alpha', SUNNY, INDEX, {...M1, sun: 'v/1/sun.bin'}, deps, {signal: sig(), onProgress: noop});
        warn.mockRestore();
        expect(res).toEqual({status: 'done'});
        expect(cacheSun).toHaveBeenCalled();
        expect(calls).toHaveLength(TOTAL);
        expect((await store.getArea('Alpha'))).toMatchObject({complete: true, sun: false});
    });
});

describe('saveArea', () => {
    it('writes nothing when the tiles cannot be listed', async () => {
        const store = await fresh();
        const boom = new Error('boom');
        const {deps, calls} = makeDeps(store, {areaTiles: async () => { throw boom; }});
        expect(await saveArea('Alpha', AREA, INDEX, M1, deps, {signal: sig(), onProgress: noop})).toEqual({status: 'error', error: boom});
        expect(await store.getArea('Alpha')).toBeNull();
        expect(calls).toHaveLength(0);
    });

    it('saves every listed tile and records a complete area', async () => {
        const store = await fresh();
        const {deps, calls} = makeDeps(store);
        const progress: Array<[number, number]> = [];
        const res = await saveArea('Alpha', AREA, INDEX, M1, deps, {signal: sig(), onProgress: (s, t) => progress.push([s, t])});
        expect(res).toEqual({status: 'done'});
        expect(calls).toHaveLength(TOTAL);
        expect(progress[progress.length - 1]).toEqual([TOTAL, TOTAL]);
        const rec = (await store.getArea('Alpha'))!;
        expect(rec).toMatchObject({
            complete: true, version: 'v1', manifest: M1, bytes: 10_000, total: TOTAL, stored: TOTAL,
            archives: archiveUrls(M1),
        });
        for (const key of calls) expect(await store.hasTile(key, 'Alpha')).toBe(true);
        expect(await store.getMeta(url(M1, 'tracks'))).toEqual({tiles: [url(M1, 'tracks')]});
        // assets plus the two json files
        const urls = (deps.cacheAssets as ReturnType<typeof vi.fn>).mock.calls[0][0] as string[];
        expect(urls).toContain(`${TILES_BASE}/${M1.descents}`);
        expect(urls).toContain(`${TILES_BASE}/${M1.segstats}`);
        expect(urls).toContain(`${TILES_BASE}/${M1.routes}`);
        expect(urls).toContain(`${TILES_BASE}/${M1.sprite}.json`);
    });

    it('fetches at most 6 tiles at once', async () => {
        const store = await fresh();
        const {deps, peak} = makeDeps(store);
        await saveArea('Alpha', AREA, INDEX, M1, deps, {signal: sig(), onProgress: noop});
        expect(SAVE_PARALLELISM).toBe(6);
        expect(peak()).toBe(6);
    });

    it('cancel keeps a partial area', async () => {
        const store = await fresh();
        const ctl = new AbortController();
        const {deps} = makeDeps(store);
        const inner = deps.fetchTile;
        let count = 0;
        deps.fetchTile = async (...a) => { if (++count === 3) ctl.abort(); return inner(...a); };
        const res = await saveArea('Alpha', AREA, INDEX, M1, deps, {signal: ctl.signal, onProgress: noop});
        expect(res).toEqual({status: 'cancelled'});
        const rec = (await store.getArea('Alpha'))!;
        expect(rec.complete).toBe(false);
        expect(rec.total).toBe(TOTAL);
        expect(rec.stored).toBeGreaterThan(0);
        expect(rec.stored).toBeLessThan(TOTAL);
        expect(deps.cacheAssets).not.toHaveBeenCalled();
    });

    it('resume skips tiles already stored', async () => {
        const store = await fresh();
        const ctl = new AbortController();
        const first = makeDeps(store);
        const inner = first.deps.fetchTile;
        let count = 0;
        first.deps.fetchTile = async (...a) => { if (++count === 3) ctl.abort(); return inner(...a); };
        await saveArea('Alpha', AREA, INDEX, M1, first.deps, {signal: ctl.signal, onProgress: noop});
        const owned: string[] = [];
        for (const key of first.calls) if (await store.hasTile(key, 'Alpha')) owned.push(key);
        expect(owned.length).toBeGreaterThanOrEqual(3);

        const second = makeDeps(store);
        const res = await saveArea('Alpha', AREA, INDEX, M1, second.deps, {signal: sig(), onProgress: noop});
        expect(res).toEqual({status: 'done'});
        expect(second.calls).toHaveLength(TOTAL - owned.length);
        for (const key of owned) expect(second.calls).not.toContain(key);
        expect((await store.getArea('Alpha'))!.complete).toBe(true);
    });

    it('quota error stops with full and keeps a partial area', async () => {
        const store = await fresh();
        const {deps} = makeDeps(store);
        const quota = Object.assign(new Error('full'), {name: 'QuotaExceededError'});
        const real = store.ownTile.bind(store);
        let count = 0;
        store.ownTile = async (key, data, area) => { if (++count === 4) throw quota; return real(key, data, area); };
        const res = await saveArea('Alpha', AREA, INDEX, M1, deps, {signal: sig(), onProgress: noop});
        expect(res).toEqual({status: 'full'});
        const rec = (await store.getArea('Alpha'))!;
        expect(rec.complete).toBe(false);
        expect(deps.cacheAssets).not.toHaveBeenCalled();
    });

    it('another error leaves a partial area and is returned', async () => {
        const store = await fresh();
        const boom = new Error('boom');
        const {deps} = makeDeps(store, {fetchTileJson: async () => { throw boom; }});
        const res = await saveArea('Alpha', AREA, INDEX, M1, deps, {signal: sig(), onProgress: noop});
        expect(res).toEqual({status: 'error', error: boom});
        expect((await store.getArea('Alpha'))!.complete).toBe(false);
    });

    it('no-space when the estimate is short after pruning automatic tiles', async () => {
        const store = await fresh();
        await store.keepTile('auto-1', new ArrayBuffer(1024));
        const {deps, calls} = makeDeps(store, {estimate: async () => ({quota: 1000, usage: 10})});
        const res = await saveArea('Alpha', AREA, INDEX, M1, deps, {signal: sig(), onProgress: noop});
        expect(res).toEqual({status: 'no-space', needBytes: 10_000});
        expect(await store.autoBytes()).toBe(0);
        expect(calls).toHaveLength(0);
        expect(await store.getArea('Alpha')).toBeNull();
    });

    it('prunes automatic tiles only as far as the deficit and then saves', async () => {
        const store = await fresh();
        await store.keepTile('auto-1', new ArrayBuffer(1000));
        await store.keepTile('auto-2', new ArrayBuffer(1000));
        let usage = 995_000;
        const est = vi.fn(async () => ({quota: 1_000_000, usage}));
        const {deps} = makeDeps(store, {estimate: est});
        const realPrune = store.pruneAuto.bind(store);
        store.pruneAuto = async cap => { await realPrune(cap); usage = 990_000; }; // pruning frees space
        const res = await saveArea('Alpha', AREA, INDEX, M1, deps, {signal: sig(), onProgress: noop});
        expect(res).toEqual({status: 'done'});
        // deficit 5000 > 2000 of automatic tiles, so cap 0
        expect(await store.autoBytes()).toBe(0);
    });

    it('fetches a stored tile that was pruned between the scan and the own', async () => {
        const store = await fresh();
        const key = tileKey(url(M1, 'tracks'), 1, 0, 0);
        await store.keepTile(key, new ArrayBuffer(50));
        const {deps, calls} = makeDeps(store);
        const real = store.ownTile.bind(store);
        let pruned = false;
        store.ownTile = async (k, data, area) => {
            if (data === null && !pruned) { pruned = true; await store.pruneAuto(0); }
            return real(k, data, area);
        };
        const res = await saveArea('Alpha', AREA, INDEX, M1, deps, {signal: sig(), onProgress: noop});
        expect(res).toEqual({status: 'done'});
        expect(pruned).toBe(true);
        expect(calls.filter(c => c === key)).toHaveLength(1);
        for (const c of calls) expect(await store.hasTile(c, 'Alpha')).toBe(true);
        expect(await store.hasTile(key, 'Alpha')).toBe(true);
    });

    it('asks for persistent storage once', async () => {
        const store = await fresh();
        const persist = vi.fn(async () => true);
        const {deps} = makeDeps(store, {persist});
        await saveArea('Alpha', AREA, INDEX, M1, deps, {signal: sig(), onProgress: noop});
        expect(persist).toHaveBeenCalledTimes(1);
    });

    it('owns tiles another area already stored without fetching them', async () => {
        const store = await fresh();
        await saveArea('Alpha', AREA, INDEX, M1, makeDeps(store).deps, {signal: sig(), onProgress: noop});
        const second = makeDeps(store);
        await saveArea('Beta', AREA, INDEX, M1, second.deps, {signal: sig(), onProgress: noop});
        expect(second.calls).toHaveLength(0);
        expect(await store.hasTile(tileKey(url(M1, 'tracks'), 1, 0, 0), 'Beta')).toBe(true);
    });

    it('update fetches only changed archives and drops this area\'s old tiles but not another area\'s', async () => {
        const store = await fresh();
        await saveArea('Alpha', AREA, INDEX, M1, makeDeps(store).deps, {signal: sig(), onProgress: noop});
        await saveArea('Beta', AREA, INDEX, M1, makeDeps(store).deps, {signal: sig(), onProgress: noop});
        // Alpha alone holds nothing exclusively, so give it a tile only it owns
        const onlyAlpha = tileKey(url(M1, 'tracks'), 9, 1, 1);
        await store.ownTile(onlyAlpha, new ArrayBuffer(10), 'Alpha');

        const upd = makeDeps(store);
        const res = await saveArea('Alpha', AREA, INDEX, M2, upd.deps, {signal: sig(), onProgress: noop});
        expect(res).toEqual({status: 'done'});
        expect(upd.calls).toHaveLength(8);
        for (const key of upd.calls) expect(key.startsWith(url(M2, 'tracks') + '|')).toBe(true);

        const oldTrack = tileKey(url(M1, 'tracks'), 1, 0, 0);
        expect(await store.hasTile(oldTrack, 'Alpha')).toBe(false);
        expect(await store.hasTile(oldTrack, 'Beta')).toBe(true);
        expect(await store.hasTile(onlyAlpha, 'Alpha')).toBe(false);
        // the unchanged basemap stays owned
        expect(await store.hasTile(tileKey(url(M1, 'basemap'), 0, 0, 0), 'Alpha')).toBe(true);
        expect((await store.getArea('Alpha'))).toMatchObject({version: 'v2', complete: true});
    });
});

describe('a cancelled update', () => {
    it('still offers the old URLs as alternatives', async () => {
        const store = await fresh();
        await saveArea('Alpha', AREA, INDEX, M1, makeDeps(store).deps, {signal: sig(), onProgress: noop});
        const ctl = new AbortController();
        const upd = makeDeps(store);
        const inner = upd.deps.fetchTile;
        let count = 0;
        upd.deps.fetchTile = async (...a) => { if (++count === 3) ctl.abort(); return inner(...a); };
        expect(await saveArea('Alpha', AREA, INDEX, M2, upd.deps, {signal: ctl.signal, onProgress: noop}))
            .toEqual({status: 'cancelled'});
        const rec = (await store.getArea('Alpha'))!;
        expect(rec.complete).toBe(false);
        expect(alternativeUrls([rec], url(M2, 'tracks'))).toEqual([url(M1, 'tracks')]);
        expect(alternativeUrls([rec], url(M1, 'tracks'))).toEqual([url(M2, 'tracks')]);
        // finishing the update drops the old URLs
        expect(await saveArea('Alpha', AREA, INDEX, M2, makeDeps(store).deps, {signal: sig(), onProgress: noop}))
            .toEqual({status: 'done'});
        const done = (await store.getArea('Alpha'))!;
        expect(done.previousArchives).toBeUndefined();
        expect(alternativeUrls([done], url(M2, 'tracks'))).toEqual([]);
    });
});

describe('deleteArea', () => {
    it('delete keeps tiles another area owns', async () => {
        const store = await fresh();
        await saveArea('Alpha', AREA, INDEX, M1, makeDeps(store).deps, {signal: sig(), onProgress: noop});
        await saveArea('Beta', AREA, INDEX, M1, makeDeps(store).deps, {signal: sig(), onProgress: noop});
        await deleteArea('Alpha', store);
        const key = tileKey(url(M1, 'tracks'), 1, 0, 0);
        expect(await store.getArea('Alpha')).toBeNull();
        expect(await store.hasTile(key, 'Alpha')).toBe(false);
        expect(await store.hasTile(key, 'Beta')).toBe(true);
        expect(await store.getTile(key)).not.toBeNull();
    });
    it('frees the space of the tiles that nobody else has', async () => {
        const store = await fresh();
        await saveArea('Alpha', AREA, INDEX, M1, makeDeps(store).deps, {signal: sig(), onProgress: noop});
        await deleteArea('Alpha', store);
        expect(await store.getTile(tileKey(url(M1, 'tracks'), 1, 0, 0))).toBeNull();
        expect(await store.autoBytes()).toBe(0);
    });
});

describe('updateBytes', () => {
    const rec = (m: Manifest): AreaRecord => ({
        name: 'Alpha', version: m.version, manifest: m, archives: archiveUrls(m), total: TOTAL, stored: TOTAL,
        bytes: 10_000, savedAt: 1, complete: true,
    });
    it('is 0 when nothing changed', () => {
        expect(updateBytes(rec(M1), AREA, M1)).toBe(0);
    });
    it('counts only archives whose URL changed', () => {
        expect(updateBytes(rec(M1), AREA, M2)).toBe(6000);
    });
    it('adds the size of each json whose address changed', () => {
        // M2 moves descents.json only; segments.json keeps its address
        expect(updateBytes(rec(M1), AREA, M2, INDEX.json)).toBe(6100);
        expect(updateBytes(rec(M1), AREA, M1, INDEX.json)).toBe(0);
        expect(updateBytes(rec(M1), AREA, {...M1, version: 'v2'}, INDEX.json)).toBe(0);
        expect(updateBytes(rec(M1), AREA, {...M1, areas: 'v/2/areas.json'}, {areas: 11})).toBe(11);
    });
    it('counts what a grown box adds to the archives that did not change', () => {
        const saved: AreaRecord = {...rec(M1), tileSizes: AREA.bytes, shadeSize: 40};
        const grown: OfflineArea = {...AREA, shade: 90, bytes: {tracks: 7000, basemap: 3000, europe: 0}};
        expect(updateBytes(saved, grown, M1)).toBe(1000); // a smaller part takes nothing back
        expect(updateBytes(saved, grown, {...M1, euhillshade: 'europe/hillshade/v1/{z}/{x}/{y}.png'})).toBe(1050);
        expect(updateBytes(saved, grown, M2)).toBe(7000); // a changed archive counts once, whole
        expect(updateBytes(rec(M1), grown, M1)).toBe(0); // an earlier record does not say what it had
    });
    it('treats a map that goes back to an earlier version like any other change', () => {
        const older: Manifest = {...M1, version: '20261221-0217-abcd123'};
        const newer: Manifest = {...M2, version: '20261222-0217-beef123'};
        expect(updateBytes(rec(newer), AREA, older, INDEX.json)).toBe(6100);
    });
    it('adds the sun bytes when the sun.bin of the build changed or was not saved', () => {
        const S1: Manifest = {...M1, sun: 'v/1/sun.bin'};
        const S2: Manifest = {...S1, version: 'v2', sun: 'v/2/sun.bin'};
        const withSun: OfflineArea = {...AREA, sun: {file: 'sun', name: 'Alpha', bytes: 700}};
        expect(updateBytes(rec(S1), withSun, S1)).toBe(0);
        expect(updateBytes(rec(S1), withSun, S2)).toBe(700);
        expect(updateBytes(rec(M1), withSun, S1)).toBe(700);
        expect(updateBytes(rec(S1), AREA, S2)).toBe(0);
    });
    it('counts the sun block the record does not have', () => {
        const S1: Manifest = {...M1, sun: 'v/1/sun.bin', suneu: 'v/1/sun-eu.bin'};
        const withSun: OfflineArea = {...AREA, sun: {file: 'sun', name: 'Alpha', bytes: 700}};
        const eu: OfflineArea = {...AREA, sun: {file: 'suneu', name: 'Alpha', bytes: 700}};
        expect(updateBytes({...rec(S1), sun: false}, withSun, S1)).toBe(700);
        expect(updateBytes({...rec(S1), sun: true}, eu, S1)).toBe(0);
        expect(updateBytes(rec(S1), eu, S1)).toBe(700); // an earlier save only ever kept sun.bin
    });
    it('counts the route index and the areas file, and europe tiles an earlier save lacks', () => {
        expect(updateBytes(rec(M1), AREA, {...M2, routeseu: 'v/2/routes-eu.json', areas: 'v/2/areas.json'}, {routeseu: 7, areas: 11})).toBe(6018);
        const m: Manifest = {...M1, europe: 'v/1/europe.pmtiles'};
        expect(updateBytes(rec(M1), {...AREA, bytes: {europe: 500}}, m)).toBe(500);
    });
});

describe('alternativeUrls', () => {
    const mk = (name: string, m: Manifest, savedAt: number): AreaRecord => ({
        name, version: m.version, manifest: m, archives: archiveUrls(m), total: 1, stored: 1, bytes: 1, savedAt, complete: true,
    });
    const M0: Manifest = {...M1, version: 'v0', tracks: 'v/0/tracks.pmtiles'};
    it('finds the saved URL for the same archive', () => {
        const records = [mk('A', M1, 1), mk('B', M2, 3), mk('C', M0, 2), mk('D', M2, 4)];
        expect(alternativeUrls(records, url(M1, 'tracks'))).toEqual([url(M2, 'tracks'), url(M0, 'tracks')]);
        expect(alternativeUrls(records, url(M2, 'tracks'))).toEqual([url(M0, 'tracks'), url(M1, 'tracks')]);
    });
    it('finds the saved build for a URL no record contains (a newer build was seen)', () => {
        const M3: Manifest = {...M1, version: 'v3', tracks: 'v/3/tracks.pmtiles'};
        expect(alternativeUrls([mk('A', M1, 1)], url(M3, 'tracks'))).toEqual([url(M1, 'tracks')]);
        expect(alternativeUrls([mk('A', M1, 1)], 'https://x/other/basemap.pmtiles')).toEqual([url(M1, 'basemap')]);
    });
    it('finds the zoomed-out background map in the whole one that an area is saved with', () => {
        const live = `${TILES_BASE}/base/k/basemaplow.pmtiles`;
        expect(alternativeUrls([mk('A', M1, 1)], live)).toEqual([url(M1, 'basemap')]);
    });
    it('has none for an unknown file name or when only that URL is saved', () => {
        expect(alternativeUrls([mk('A', M1, 1)], 'https://x/unknown.pmtiles')).toEqual([]);
        expect(alternativeUrls([mk('A', M1, 1)], url(M1, 'tracks'))).toEqual([]);
        expect(alternativeUrls([], url(M1, 'tracks'))).toEqual([]);
    });
});

describe('assetUrls', () => {
    it('lists sprite and glyph ranges per font stack, with the extra letters of the slope and lift names', () => {
        const urls = assetUrls(M1, ['Noto Sans Regular', 'Noto Sans Medium']);
        const sprite = `${TILES_BASE}/${M1.sprite}`;
        expect(urls.filter(u => u.startsWith(sprite))).toEqual([`${sprite}.json`, `${sprite}.png`, `${sprite}@2x.json`, `${sprite}@2x.png`]);
        const glyphs = urls.filter(u => u.includes('/fonts/'));
        expect(glyphs).toHaveLength(10);
        for (const stack of ['Noto%20Sans%20Regular', 'Noto%20Sans%20Medium']) {
            for (const range of ['0-255', '256-511', '8192-8447']) {
                expect(glyphs).toContain(`${TILES_BASE}/assets/fonts/${stack}/${range}.pbf`);
            }
        }
        for (const range of ['512-767', '768-1023', '1024-1279', '8448-8703']) {
            expect(glyphs).toContain(`${TILES_BASE}/assets/fonts/Noto%20Sans%20Medium/${range}.pbf`);
        }
        expect(urls).toHaveLength(14);
    });
});

describe('offlineManifest', () => {
    const mk = (name: string, m: Manifest, savedAt: number, complete = true): AreaRecord => ({
        name, version: m.version, manifest: m, archives: archiveUrls(m), total: 1, stored: 1, bytes: 1, savedAt, complete,
    });
    it('picks the manifest of the newest complete saved area', () => {
        const records = [mk('A', M1, 1), mk('B', M2, 5, false), mk('C', M1, 3)];
        expect(offlineManifest(M2, records)).toBe(records[2].manifest);
    });
    it('keeps the kept manifest when no area is complete', () => {
        expect(offlineManifest(M2, [])).toBe(M2);
        expect(offlineManifest(M2, [mk('A', M1, 1, false)])).toBe(M2);
    });
});

describe('pruneAssetCache', () => {
    function fakeCaches(urls: string[]) {
        const entries = new Set(urls);
        const cache = {
            keys: async () => [...entries].map(u => ({url: u})),
            delete: async (req: {url: string}) => entries.delete(req.url),
        };
        const storage = {open: vi.fn(async (_name: string) => cache)};
        return {entries, storage: storage as unknown as CacheStorage, open: storage.open};
    }
    const J = (v: string, f: string) => `${TILES_BASE}/v/${v}/${f}`;
    it('deletes per-build json that no manifest or saved area uses, and nothing else', async () => {
        const glyph = `${TILES_BASE}/assets/fonts/Noto/0-255.pbf`;
        const sprite = `${TILES_BASE}/assets/sprites/v4/light.json`;
        const {entries, storage, open} = fakeCaches([
            J('1', 'descents.json'), J('1', 'segments.json'), J('1', 'routes.json'), J('2', 'descents.json'), J('2', 'segments.json'), J('2', 'routes.json'), J('0', 'descents.json'), glyph, sprite,
        ]);
        await pruneAssetCache([J('1', 'descents.json'), J('1', 'segments.json'), J('1', 'routes.json'), J('2', 'descents.json')], storage);
        expect(open).toHaveBeenCalledWith('skimap-assets');
        expect([...entries].sort()).toEqual([glyph, sprite, J('1', 'descents.json'), J('1', 'segments.json'), J('1', 'routes.json'), J('2', 'descents.json')].sort());
    });
    it('drops sun.bin parts of an old version and keeps the current ones', async () => {
        const S = (v: string, part: string) => `${TILES_BASE}/v/${v}/sun.bin?part=${part}`;
        const {entries, storage} = fakeCaches([S('1', 'dir'), S('1', 'Alpha'), S('2', 'dir'), S('2', 'Alpha')]);
        await pruneAssetCache([`${TILES_BASE}/v/2/sun.bin`], storage);
        expect([...entries].sort()).toEqual([S('2', 'Alpha'), S('2', 'dir')].sort());
    });
    it('does nothing without CacheStorage', async () => {
        await expect(pruneAssetCache([], undefined)).resolves.toBeUndefined();
    });
});

describe('jsonUrls', () => {
    it('lists the descents and segments json of a manifest', () => {
        expect(jsonUrls(M1)).toEqual([`${TILES_BASE}/${M1.descents}`, `${TILES_BASE}/${M1.segstats}`, `${TILES_BASE}/${M1.routes}`]);
        expect(jsonUrls({...M1, segstats: undefined, routes: undefined})).toEqual([`${TILES_BASE}/${M1.descents}`]);
    });
});

describe('area routes offline', () => {
    const IDX = `${TILES_BASE}/v-eu/routes-eu.json`;
    const F = (h: string) => `${TILES_BASE}/routes/eu/${h}.json`;
    const ME: Manifest = {...M1, routeseu: 'v-eu/routes-eu.json'};
    const mk = (name: string, m: Manifest): AreaRecord => ({name, version: m.version, manifest: m, archives: {}, total: 0, stored: 0, bytes: 0, savedAt: 1, complete: true});
    // Alpha's extent is [18.9, 46.9, 19.1, 47.1]: 'in' and 'edge' meet it, 'out' does not
    const index = {format: 1, areas: [['in', 18.95, 46.95, 19.0, 47.0, 'aa11'], ['edge', 19.1, 47.0, 19.3, 47.3, 'bb22'], ['out', 5, 44, 5.1, 44.1, 'cc33']]};
    const fetchJson = async (u: string) => { if (u !== IDX) throw new Error('unexpected ' + u); return index; };

    it('jsonUrls lists the index so the prune keeps it', () => {
        expect(jsonUrls(ME)).toContain(IDX);
        expect(jsonUrls(M1)).not.toContain(IDX);
    });
    it('saving caches the index and the area files that meet the extent, and records them', async () => {
        const store = await fresh();
        const {deps} = makeDeps(store, {fetchJson});
        await saveArea('Alpha', AREA, INDEX, ME, deps, {signal: sig(), onProgress: noop});
        const urls = (deps.cacheAssets as ReturnType<typeof vi.fn>).mock.calls.flatMap(c => c[0] as string[]);
        expect(urls).toContain(IDX);
        expect(urls).toContain(F('aa11'));
        expect(urls).toContain(F('bb22'));
        expect(urls).not.toContain(F('cc33'));
        expect((await store.getArea('Alpha'))?.routeFiles?.sort()).toEqual([F('aa11'), F('bb22')]);
    });
    it('saves what the pages of those areas show, and does without where it cannot', async () => {
        const MP: Manifest = {...ME, areas: 'v-eu/areas.json'};
        const card = (h: string) => `${TILES_BASE}/cards/eu/${h}.json`;
        const areas = {areas: [{id: 'in', card: 'c1'}, {id: 'edge'}, {id: 'out', card: 'c3'}]};
        const both = async (u: string) => u.endsWith('/areas.json') ? areas : fetchJson(u);
        const store = await fresh();
        await saveArea('Alpha', AREA, INDEX, MP, makeDeps(store, {fetchJson: both, cacheOptional: async u => u}).deps, {signal: sig(), onProgress: noop});
        expect((await store.getArea('Alpha'))?.routeFiles).toEqual([F('aa11'), F('bb22'), card('c1')]);
        expect(keepList(MP, await store.listAreas())).toContain(card('c1'));
        const other = await fresh();
        const r = await saveArea('Alpha', AREA, INDEX, MP, makeDeps(other, {fetchJson}).deps, {signal: sig(), onProgress: noop});
        expect(r.status).toBe('done');
        expect((await other.getArea('Alpha'))?.routeFiles).toEqual([F('aa11'), F('bb22')]);
    });
    it('an area file that fails to load does not fail the save', async () => {
        const store = await fresh();
        const cacheAssets = vi.fn(async (urls: string[]) => { if (urls.some(u => u.includes('/routes/eu/'))) throw new Error('boom'); });
        const {deps} = makeDeps(store, {fetchJson, cacheAssets});
        const r = await saveArea('Alpha', AREA, INDEX, ME, deps, {signal: sig(), onProgress: noop});
        expect(r.status).toBe('done');
        expect((await store.getArea('Alpha'))?.routeFiles ?? []).toEqual([]);
    });
    it('does nothing about areas when the manifest has no index', async () => {
        const store = await fresh();
        const {deps} = makeDeps(store, {fetchJson});
        await saveArea('Alpha', AREA, INDEX, M1, deps, {signal: sig(), onProgress: noop});
        expect((await store.getArea('Alpha'))?.routeFiles).toBeUndefined();
    });
    it('the prune keeps area files a saved area names and drops the rest', async () => {
        const entries = new Set([F('aa11'), F('dd44'), IDX, `${TILES_BASE}/v-eu/old/routes-eu.json`]);
        const cache = {keys: async () => [...entries].map(u => ({url: u})), delete: async (r: {url: string}) => entries.delete(r.url)};
        const storage = {open: async () => cache} as unknown as CacheStorage;
        const rec: AreaRecord = {...mk('Alpha', ME), routeFiles: [F('aa11')]};
        await pruneAssetCache(keepList(ME, [rec]), storage);
        expect([...entries].sort()).toEqual([F('aa11'), IDX].sort());
    });
    it('keepList names the json of every manifest and the area files of every record', () => {
        const rec: AreaRecord = {...mk('Alpha', M1), routeFiles: [F('aa11')]};
        const list = keepList(ME, [rec]);
        expect(list).toContain(F('aa11'));
        expect(list).toContain(IDX);
        expect(list).toContain(`${TILES_BASE}/${M1.routes}`);
    });
});

const M_ALL: Manifest = {...M1, europe: 'v/1/europe.pmtiles', areas: 'v/1/areas.json', euhillshade: 'europe/hillshade/v1/{z}/{x}/{y}.png'};
const save = (store: TileStore, area: OfflineArea, m: Manifest, key = area.id, over: Partial<SaveDeps> = {}, index = INDEX) => {
    const made = makeDeps(store, over);
    return {...made, done: saveArea(key, area, index, m, made.deps, {signal: sig(), onProgress: noop})};
};

/** A CacheStorage holding these URLs, for the prune. */
function assetCache(urls: string[]) {
    const entries = new Set(urls);
    const cache = {keys: async () => [...entries].map(u => ({url: u})), delete: async (r: {url: string}) => entries.delete(r.url)};
    return {entries, storage: {open: async () => cache} as unknown as CacheStorage};
}

describe('recordKey', () => {
    const named = (name: string) => ({name}) as AreaRecord;
    const area: OfflineArea = {...AREA, id: 'abc', name: 'Kaprun', was: 'Kaprun - Kitzsteinhorn/Maiskogel'};
    it('is the id for a new area', () => expect(recordKey(area, [named('other')])).toBe('abc'));
    it('is the name of an earlier save, by id or by the resort name', () => {
        expect(recordKey(area, [named(area.was!)])).toBe(area.was);
        expect(recordKey(area, [named('abc')])).toBe('abc');
    });
    it('gives two areas of one name two records', async () => {
        const store = await fresh();
        const one: OfflineArea = {...AREA, id: 'id-1', name: 'Twin', was: null};
        const two: OfflineArea = {...one, id: 'id-2'};
        await save(store, one, M1).done;
        await save(store, two, M1, recordKey(two, await store.listAreas())).done;
        expect((await store.listAreas()).map(r => [r.name, r.title]).sort()).toEqual([['id-1', 'Twin'], ['id-2', 'Twin']]);
    });
    it('titles a resort by its earlier name and leaves an unnamed area\'s title empty', async () => {
        const store = await fresh();
        await save(store, area, M1).done;
        await save(store, {...AREA, id: 'u', name: null, was: null}, M1).done;
        expect((await store.getArea('abc'))!.title).toBe(area.was);
        expect((await store.getArea('u'))!.title).toBe('');
    });
});

describe('the live index is still format 1', () => {
    it('saves a resort with its sun data', async () => {
        const index = parseOfflineIndex({format: 1, json: {}, areas: {
            Alpha: {point: [47, 19], bbox: [18.9, 46.9, 19.1, 47.1], sun: 700, archives: {tracks: {bytes: 6000}, basemap: {bytes: 3850}}},
        }})!;
        const store = await fresh();
        const cacheSun = vi.fn(async () => {});
        const m: Manifest = {...M1, sun: 'v/1/sun.bin'};
        const area = index.areas[0];
        const got = save(store, area, m, recordKey(area, []), {cacheSun}, index);
        expect(await got.done).toEqual({status: 'done'});
        expect(got.calls).toHaveLength(9);
        expect(cacheSun).toHaveBeenCalledWith('sun', 'Alpha', m, expect.any(AbortSignal));
        expect((await store.getArea('Alpha'))!.complete).toBe(true);
    });
});

describe('a save made under the resort\'s name', () => {
    const NAME = 'Kaprun - Kitzsteinhorn/Maiskogel';
    const kaprun: OfflineArea = {...AREA, id: 'abc123', name: 'Kaprun', was: NAME, bytes: {...AREA.bytes, europe: 200}};
    const index: OfflineIndex = {json: {}, areas: [kaprun]};
    it('is listed, updates in place and deletes completely', async () => {
        const store = await fresh();
        // the earlier app: no europe tiles, no title
        await save(store, {...kaprun, bytes: AREA.bytes}, M1, NAME).done;
        const {title: _title, sun: _sun, ...legacy} = (await store.getArea(NAME))!;
        await store.putArea(legacy);

        expect(areaOfRecord(index, NAME)).toBe(kaprun);
        const key = recordKey(kaprun, await store.listAreas());
        expect(key).toBe(NAME);
        const m2: Manifest = {...M2, europe: 'v/2/europe.pmtiles'};
        const upd = save(store, kaprun, m2, key);
        expect(await upd.done).toEqual({status: 'done'});
        expect((await store.listAreas()).map(r => r.name)).toEqual([NAME]);

        await deleteArea(key, store);
        expect(await store.listAreas()).toEqual([]);
        for (const tile of upd.calls) expect(await store.hasTile(tile, NAME)).toBe(false);
    });
});

describe('an area with nothing but its box', () => {
    it('finishes without an error and records what it lacks', async () => {
        const store = await fresh();
        const empty: OfflineArea = {...AREA, id: 'north', was: null, sun: null, bytes: {basemap: 0, tracks: 0, europe: 0}};
        const areaTilesSpy = vi.fn(listTiles);
        const progress: Array<[number, number]> = [];
        const {deps, calls} = makeDeps(store, {areaTiles: areaTilesSpy, cacheOptional: vi.fn(async () => [])});
        const res = await saveArea('north', empty, INDEX, M_ALL, deps, {signal: sig(), onProgress: (s, t) => progress.push([s, t])});
        expect(res).toEqual({status: 'done'});
        expect(areaTilesSpy).not.toHaveBeenCalled(); // 0 in the index: nothing there
        expect(calls).toHaveLength(0);
        expect(progress[progress.length - 1]).toEqual([0, 0]);
        expect(await store.getArea('north')).toMatchObject({complete: true, total: 0, sun: false, shadeFiles: []});
    });
});

describe('a new build between a save and its resume', () => {
    it('leaves no tile of the old build owned', async () => {
        const store = await fresh();
        const area: OfflineArea = {...AREA, bytes: {...AREA.bytes, europe: 200}};
        const old: Manifest = {...M1, europe: 'v/1/europe.pmtiles'};
        const ctl = new AbortController();
        const first = makeDeps(store);
        const inner = first.deps.fetchTile;
        let count = 0;
        first.deps.fetchTile = async (...a) => { if (++count === 7) ctl.abort(); return inner(...a); };
        await saveArea('Alpha', area, INDEX, old, first.deps, {signal: ctl.signal, onProgress: noop});
        const newer: Manifest = {...M2, europe: 'v/2/europe.pmtiles'};
        expect(await save(store, area, newer).done).toEqual({status: 'done'});
        const stale = first.calls.filter(k => !k.startsWith(url(newer, 'basemap') + '|'));
        expect(stale.length).toBeGreaterThan(0);
        for (const key of stale) expect(await store.hasTile(key, 'Alpha')).toBe(false);
    });
});

describe('cancel while the tiles are listed', () => {
    it('stops before the next archive', async () => {
        const store = await fresh();
        const ctl = new AbortController();
        const spy = vi.fn(async (...a: Parameters<SaveDeps['areaTiles']>) => { ctl.abort(); return listTiles(...a); });
        const {deps} = makeDeps(store, {areaTiles: spy});
        expect(await saveArea('Alpha', AREA, INDEX, M1, deps, {signal: ctl.signal, onProgress: noop})).toEqual({status: 'cancelled'});
        expect(spy).toHaveBeenCalledTimes(1);
        expect(await store.getArea('Alpha')).toBeNull();
    });
});

describe('europe tiles', () => {
    it('are saved', async () => {
        const store = await fresh();
        const area: OfflineArea = {...AREA, bytes: {europe: 200}};
        const got = save(store, area, M_ALL);
        await got.done;
        expect(got.calls).toHaveLength(2);
        for (const key of got.calls) {
            expect(key.startsWith(`${TILES_BASE}/${M_ALL.europe}|`)).toBe(true);
            expect(await store.hasTile(key, 'Alpha')).toBe(true);
        }
    });
    it('are found among the saved builds', () => {
        const rec = {name: 'A', version: 'v1', manifest: M_ALL, archives: archiveUrls(M_ALL), total: 1, stored: 1, bytes: 1, savedAt: 1, complete: true};
        expect(alternativeUrls([rec], `${TILES_BASE}/v/9/europe.pmtiles`)).toEqual([`${TILES_BASE}/${M_ALL.europe}`]);
    });
});

describe('the areas file and the terrain shading', () => {
    const AREAS = `${TILES_BASE}/${M_ALL.areas}`;
    const area: OfflineArea = {...AREA, shade: 40};
    const shade = shadeUrls(M_ALL, area.bbox);
    it('lists the shading tiles of the box at zooms 8 to 10', () => {
        expect(shade.every(u => u.startsWith(`${TILES_BASE}/europe/hillshade/v1/`))).toBe(true);
        expect([...new Set(shade.map(u => u.split('/').slice(-3)[0]))]).toEqual(['8', '9', '10']);
        expect(shadeUrls(M1, area.bbox)).toEqual([]);
    });
    it('are kept while an area needs them and dropped after its delete', async () => {
        const store = await fresh();
        const there = shade.slice(1); // one tile is not built: left out, no error
        const cacheOptional = vi.fn(async (urls: string[]) => urls.filter(u => u !== shade[0]));
        expect(await save(store, area, M_ALL, 'Alpha', {cacheOptional}).done).toEqual({status: 'done'});
        expect((await store.getArea('Alpha'))!.shadeFiles).toEqual(there);
        const {entries, storage} = assetCache([...there, AREAS]);
        const newer: Manifest = {...M_ALL, areas: 'v/2/areas.json'};
        await pruneAssetCache(keepList(newer, await store.listAreas()), storage);
        expect([...entries].sort()).toEqual([...there, AREAS].sort());
        await deleteArea('Alpha', store);
        await pruneAssetCache(keepList(newer, await store.listAreas()), storage);
        expect([...entries]).toEqual([]);
    });
    it('keeps the areas file and sun-eu.bin parts of the manifest in use', async () => {
        const m: Manifest = {...M_ALL, suneu: 'v/1/sun-eu.bin'};
        const part = (v: string) => `${TILES_BASE}/v/${v}/sun-eu.bin?part=dir`;
        const {entries, storage} = assetCache([AREAS, `${TILES_BASE}/v/0/areas.json`, part('1'), part('0')]);
        await pruneAssetCache(keepList(m, []), storage);
        expect([...entries].sort()).toEqual([AREAS, part('1')].sort());
    });
    it('an unfinished update still names its earlier files', async () => {
        const store = await fresh();
        await save(store, area, M_ALL).done;
        const ctl = new AbortController();
        const upd = makeDeps(store);
        upd.deps.fetchTile = async () => { ctl.abort(); return new ArrayBuffer(1); };
        const moved: OfflineArea = {...area, bbox: [10.9, 45.9, 11.1, 46.1]};
        await saveArea('Alpha', moved, INDEX, {...M_ALL, version: 'v2', tracks: 'v/2/tracks.pmtiles'}, upd.deps, {signal: ctl.signal, onProgress: noop});
        const rec = (await store.getArea('Alpha'))!;
        expect(rec.complete).toBe(false);
        for (const u of shade) expect(rec.shadeFiles).toContain(u);
    });
    it('an update from a build without shading keeps the files', async () => {
        const store = await fresh();
        await save(store, area, M_ALL).done;
        await save(store, area, {...M_ALL, euhillshade: undefined}).done;
        expect((await store.getArea('Alpha'))!.shadeFiles).toEqual(shade);
    });
});

describe('storeOptional', () => {
    const run = async (answers: Record<string, () => Promise<Response>>, have: string[] = []) => {
        const held = new Set(have);
        const cache = {
            match: async (u: RequestInfo | URL) => (held.has(String(u)) ? new Response() : undefined),
            put: async (u: RequestInfo | URL) => { held.add(String(u)); },
        };
        const fetchFn = vi.fn(async (u: RequestInfo | URL) => answers[String(u)]());
        return {stored: await storeOptional(Object.keys(answers), cache, fetchFn as typeof fetch), fetchFn, held};
    };
    it('stores what answers 200 and leaves out the rest', async () => {
        const got = await run({
            a: async () => new Response('a'),
            b: async () => new Response('', {status: 404}),
            c: async () => { throw new TypeError('offline'); },
        });
        expect(got.stored).toEqual(['a']);
        expect([...got.held]).toEqual(['a']);
    });
    it('does not fetch what is stored already', async () => {
        const got = await run({a: async () => new Response('a')}, ['a']);
        expect(got.stored).toEqual(['a']);
        expect(got.fetchFn).not.toHaveBeenCalled();
    });
    it('passes a full phone on', async () => {
        const full = Object.assign(new Error('full'), {name: 'QuotaExceededError'});
        const cache = {match: async () => undefined, put: async () => { throw full; }};
        await expect(storeOptional(['a'], cache, (async () => new Response('a')) as typeof fetch)).rejects.toBe(full);
    });
});

describe('an update that is interrupted', () => {
    const build = (n: number): Manifest => ({
        ...M1, version: `v${n}`, tracks: `v/${n}/tracks.pmtiles`, descents: `v/${n}/descents.json`, areas: `v/${n}/areas.json`,
        sun: `v/${n}/sun.bin`, suneu: `v/${n}/sun-eu.bin`,
    });
    const [B1, B2, B3] = [build(1), build(2), build(3)];
    const cacheSun = async () => {};
    const lost = {cacheSun, fetchTile: async () => { throw new TypeError('offline'); }};
    const files = (m: Manifest) => [m.descents, m.areas, m.sun, m.suneu].map(f => `${TILES_BASE}/${f}`);
    const list = async (store: TileStore) => keepList(B3, await store.listAreas());

    it('keeps the files of the last complete build until one finishes', async () => {
        const store = await fresh();
        await save(store, SUNNY, B1, 'Alpha', {cacheSun}).done;
        expect((await save(store, SUNNY, B2, 'Alpha', lost).done).status).toBe('error');
        const kept = keepList(B2, await store.listAreas());
        for (const u of [...files(B1), ...files(B2)]) expect(kept).toContain(u);
        expect(savedSunUrls(await store.listAreas()).sun).toContain(`${TILES_BASE}/${B1.sun}`);

        await save(store, SUNNY, B3, 'Alpha', lost).done;
        expect((await store.getArea('Alpha'))!.previousManifest).toEqual(B1);
        for (const u of files(B1)) expect(await list(store)).toContain(u);

        await save(store, SUNNY, B2, 'Alpha', {cacheSun}).done;
        expect((await store.getArea('Alpha'))!.previousManifest).toBeUndefined();
        const after = keepList(B2, await store.listAreas());
        for (const u of files(B1)) expect(after).not.toContain(u);
        expect(savedSunUrls(await store.listAreas()).sun).toEqual([`${TILES_BASE}/${B2.sun}`]);
    });
    it('starts offline from the old build until the update finishes', async () => {
        const store = await fresh();
        await save(store, SUNNY, B1, 'Alpha', {cacheSun}).done;
        await save(store, SUNNY, B2, 'Alpha', lost).done;
        const [rec] = await store.listAreas();
        const start = offlineManifest(B2, [rec]);
        expect(start).toEqual(B1);
        // and the sheet still says it is unfinished, on the area and on its row
        expect(areaState(rec, updateBytes(rec, SUNNY, start))).toBe('partial');
        expect(updateBytes(rec, SUNNY, start)).toBeGreaterThan(0);

        await save(store, SUNNY, B2, 'Alpha', {cacheSun}).done;
        expect(offlineManifest(B3, await store.listAreas())).toEqual(B2);
    });
    it('keeps the old build\'s manifest whole when its save had no sun block', async () => {
        const store = await fresh();
        const failed = async () => { throw new Error('boom'); };
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        await save(store, SUNNY, B1, 'Alpha', {cacheSun: failed}).done;
        await save(store, SUNNY, B2, 'Alpha', lost).done;
        const rec = (await store.getArea('Alpha'))!;
        expect(rec.sun).toBe(false);
        expect(offlineManifest(B2, [rec])).toEqual(B1); // the sun view stays: recently seen blocks
        await save(store, SUNNY, B3, 'Alpha', {cacheSun: failed}).done;
        warn.mockRestore();
        expect((await store.getArea('Alpha'))!).toMatchObject({complete: true, sun: false, manifest: B3});
    });
    it('reads a partial record stored without the earlier manifest', async () => {
        const store = await fresh();
        await save(store, SUNNY, B1, 'Alpha', lost).done;
        const rec = (await store.getArea('Alpha'))!;
        expect(rec.previousManifest).toBeUndefined(); // never complete: nothing earlier to keep
        expect(savedSunUrls([rec]).sun).toEqual([`${TILES_BASE}/${B1.sun}`]);
        expect(offlineManifest(B2, [rec])).toBe(B2);
        for (const u of files(B1)) expect(keepList(B2, [rec])).toContain(u);
        await save(store, SUNNY, B2, 'Alpha', {cacheSun}).done;
        expect((await store.getArea('Alpha'))!.complete).toBe(true);
    });
});

describe('an update from a build without the area\'s sun', () => {
    const WITH: Manifest = {...M1, sun: 'v/1/sun.bin', suneu: 'v/1/sun-eu.bin'};
    const EU_AREA: OfflineArea = {...AREA, sun: {file: 'suneu', name: 'Alpha', bytes: 700}};
    const OLD_EU = `${TILES_BASE}/${WITH.suneu}`;
    const cacheSun = async () => {};
    const after = async (area: OfflineArea, m: Manifest) => {
        const store = await fresh();
        await save(store, EU_AREA, WITH, 'Alpha', {cacheSun}).done;
        await save(store, area, m, 'Alpha', {cacheSun}).done;
        const rec = (await store.getArea('Alpha'))!;
        expect(rec.complete).toBe(true);
        expect(rec.sun).toBe(true);
        expect(keepList(m, [rec])).toContain(OLD_EU);
        expect(savedSunUrls([rec]).suneu).toEqual([OLD_EU]);
    };
    it('keeps the block without sun-eu.bin', () => after(EU_AREA, {...M2, sun: 'v/2/sun.bin'}));
    it('keeps the block without any sun', () => after({...AREA, sun: null}, M2));
});

describe('a record saved by id, in an index that lists the resort by name only', () => {
    const NAME = 'Kaprun - Kitzsteinhorn/Maiskogel';
    const byId: OfflineArea = {...AREA, id: 'abc123', name: 'Kaprun', was: NAME};
    const byName: OfflineArea = {...AREA, id: NAME, name: NAME, was: NAME};
    const index: OfflineIndex = {json: {}, areas: [byName]};
    it('is not saved twice and can be updated', async () => {
        const store = await fresh();
        await save(store, byId, M1).done;
        const key = recordKey(byName, await store.listAreas());
        expect(key).toBe('abc123');
        const rec = (await store.getArea(key))!;
        expect(areaOfRecord(index, rec.name, rec.title)).toBe(byName);
        await save(store, byName, M2, key).done;
        expect((await store.listAreas()).map(r => [r.name, r.version])).toEqual([['abc123', 'v2']]);
    });
});

describe('the route files of the last save', () => {
    const F = (h: string) => `${TILES_BASE}/routes/eu/${h}.json`;
    const R1: Manifest = {...M1, routeseu: 'v/1/routes-eu.json', areas: 'v/1/areas.json'};
    const R2: Manifest = {...M2, routeseu: 'v/2/routes-eu.json', areas: 'v/2/areas.json'};
    const IDX1 = `${TILES_BASE}/${R1.routeseu}`;
    const fetchJson = async (u: string) => ({format: 1, areas: [['in', 18.95, 46.95, 19.0, 47.0, u === IDX1 ? 'old1' : 'new2']]});
    const saved = async () => {
        const store = await fresh();
        await save(store, AREA, R1, 'Alpha', {fetchJson}).done;
        return store;
    };

    it('stay through an update that fills the phone after fetching the new ones', async () => {
        const store = await saved();
        const full = async () => { throw new DOMException('full', 'QuotaExceededError'); };
        expect((await save(store, AREA, R2, 'Alpha', {fetchJson, cacheOptional: full}).done).status).toBe('full');
        const {entries, storage} = assetCache([F('old1'), F('new2')]);
        await pruneAssetCache(keepList(R2, await store.listAreas()), storage);
        expect([...entries].sort()).toEqual([F('new2'), F('old1')]);
    });
    it('stay, with their index, when an update cannot fetch the new ones', async () => {
        const store = await saved();
        const cacheAssets = async (urls: string[]) => { if (urls.includes(F('new2'))) throw new Error('boom'); };
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        expect((await save(store, AREA, R2, 'Alpha', {fetchJson, cacheAssets}).done).status).toBe('done');
        warn.mockRestore();
        const rec = (await store.getArea('Alpha'))!;
        expect(rec.routeFiles).toEqual([F('old1')]);
        expect(rec.manifest).toEqual({...R2, routeseu: R1.routeseu}); // the index that lists them
        expect(keepList(R2, [rec])).toContain(IDX1);
    });
    it('give way to the new ones once those are stored', async () => {
        const store = await saved();
        await save(store, AREA, R2, 'Alpha', {fetchJson}).done;
        expect(await store.getArea('Alpha')).toMatchObject({routeFiles: [F('new2')], manifest: R2});
    });
});

describe('the sun path kept from the earlier build', () => {
    const S1: Manifest = {...M1, sun: 'v/1/sun.bin', suneu: 'v/1/sun-eu.bin'};
    const S2: Manifest = {...M2, sun: 'v/2/sun.bin', suneu: 'v/2/sun-eu.bin'};
    const SUNEU: OfflineArea = {...AREA, sun: {file: 'suneu', name: 'Alpha', bytes: 700}};
    const failed = async () => { throw new Error('boom'); };
    it('is only the file the area really saved', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        for (const [area, kept, other] of [[SUNEU, 'suneu', 'sun'], [SUNNY, 'sun', 'suneu']] as const) {
            const store = await fresh();
            await save(store, area, S1, 'Alpha', {cacheSun: async () => {}}).done;
            await save(store, area, S2, 'Alpha', {cacheSun: failed}).done;
            await save(store, {...AREA, sun: null}, S2, 'Alpha').done; // and through a second update
            const {manifest} = (await store.getArea('Alpha'))!;
            expect([manifest[kept], manifest[other]]).toEqual([S1[kept], S2[other]]);
        }
        warn.mockRestore();
    });
    it('does not count as the other file of an area that moved', async () => {
        const store = await fresh();
        await save(store, SUNEU, S1, 'Alpha', {cacheSun: async () => {}}).done;
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        await save(store, SUNNY, S1, 'Alpha', {cacheSun: failed}).done;
        warn.mockRestore();
        expect(updateBytes((await store.getArea('Alpha'))!, SUNNY, S1)).toBe(700);
    });
});

describe('what a save had of each part', () => {
    it('is recorded, so a grown box offers an update that fetches it', async () => {
        const store = await fresh();
        const area: OfflineArea = {...AREA, shade: 40};
        await save(store, area, M_ALL).done;
        const rec = (await store.getArea('Alpha'))!;
        expect([rec.tileSizes, rec.shadeSize]).toEqual([area.bytes, 40]);
        expect(updateBytes(rec, area, M_ALL)).toBe(0);
        expect(updateBytes(rec, {...area, bytes: {...area.bytes, tracks: 7000}}, M_ALL)).toBe(1000);
        await save(store, {...area, shade: 60}, {...M_ALL, euhillshade: undefined}).done;
        expect((await store.getArea('Alpha'))!.shadeSize).toBe(40); // that build brought no shading
    });
});

describe('the json files an update downloads', () => {
    it('are only those not stored under their address', async () => {
        const have = `${TILES_BASE}/${M1.segstats}`;
        const idx = `${TILES_BASE}/v/1/routes-eu.json`;
        const cache = {
            match: async (u: string) => (u === have ? new Response() : u === idx ? new Response('{"held": true}') : undefined),
            put: async () => {},
        };
        const fetchFn = vi.fn(async (_u: string) => new Response('{}'));
        vi.stubGlobal('caches', {open: async () => cache});
        vi.stubGlobal('fetch', fetchFn);
        try {
            const deps = defaultSaveDeps(await fresh());
            await deps.cacheAssets([have, `${TILES_BASE}/${M2.descents}`], sig());
            expect(await deps.fetchJson!(idx, sig())).toEqual({held: true});
            expect(fetchFn.mock.calls.map(c => c[0])).toEqual([`${TILES_BASE}/${M2.descents}`]);
        } finally {
            vi.unstubAllGlobals();
        }
    });
});

describe('fetchFile', () => {
    const hangs = ((_u: string, init?: RequestInit) => new Promise((_, no) => init!.signal!.addEventListener('abort', () => no(init!.signal!.reason)))) as typeof fetch;
    it('ends at once when the save is cancelled', async () => {
        const c = new AbortController();
        const p = fetchFile('https://x/a.json', c.signal, hangs);
        c.abort(new Error('cancelled'));
        await expect(p).rejects.toThrow('cancelled');
        await expect(fetchFile('https://x/a.json', c.signal, hangs)).rejects.toThrow('cancelled');
    });
    it('gives up when nobody answers', async () => {
        await expect(fetchFile('https://x/a.json', sig(), hangs, {}, 5)).rejects.toThrow('no answer');
    });
    it('hands the whole answer on', async () => {
        const res = await fetchFile('https://x/a.json', sig(), async () => new Response('{"a":1}', {status: 200, headers: {'Content-Type': 'application/json'}}));
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({a: 1});
    });
});
