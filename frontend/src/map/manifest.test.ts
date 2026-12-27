import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {fetchManifest, loadManifest, loadManifestInfo, Manifest, MANIFEST_FORMAT, MapTooNew, TILES_BASE, tileUrl} from './manifest'

export const FULL: Manifest = {
    version: '20261206-1200-abc1234',
    tracks: 'v/20261206-1200-abc1234/tracks.pmtiles',
    descents: 'v/20261206-1200-abc1234/descents.json',
    heat: 'v/20261206-1200-abc1234/heat.pmtiles',
    basemap: 'base/0123456789ab/basemap.pmtiles',
    hillshade: 'base/0123456789ab/hillshade.pmtiles',
    glyphs: 'assets/fonts/{fontstack}/{range}.pbf',
    sprite: 'assets/sprites/v4/light',
    built: '2026-12-06T12:00:00Z',
};

const fakeFetch = (status: number, body: unknown) =>
    (async () => new Response(JSON.stringify(body), {status})) as unknown as typeof fetch;

describe('loadManifest', () => {
    it('rejects a server error', async () => {
        await expect(loadManifest(fakeFetch(500, FULL))).rejects.toThrow();
    });
    it('rejects a manifest without tracks', async () => {
        const {tracks: _, ...partial} = FULL;
        await expect(loadManifest(fakeFetch(200, partial))).rejects.toThrow(/tracks/);
    });
    it('tells a map that this app is too old for from a broken one', async () => {
        await expect(loadManifest(fakeFetch(200, {...FULL, format: MANIFEST_FORMAT + 1}))).rejects.toBeInstanceOf(MapTooNew);
        expect((await loadManifest(fakeFetch(200, {...FULL, format: MANIFEST_FORMAT}))).version).toBe(FULL.version);
    });
    it('rejects a network failure', async () => {
        const failing = (async () => { throw new TypeError('Failed to fetch'); }) as unknown as typeof fetch;
        await expect(loadManifest(failing)).rejects.toThrow();
    });
    it('resolves a full manifest from latest.json, bypassing the cache', async () => {
        let asked = '';
        let init: RequestInit | undefined;
        const f = (async (url: string, i?: RequestInit) => {
            asked = url;
            init = i;
            return new Response(JSON.stringify(FULL));
        }) as unknown as typeof fetch;
        expect(await loadManifest(f)).toEqual(FULL);
        expect(asked).toBe(`${TILES_BASE}/latest.json`);
        expect(init?.cache).toBe('no-cache');
    });
    it('resolves without the optional basemap, hillshade and heat', async () => {
        const {basemap: _b, hillshade: _h, heat: _x, ...minimal} = FULL;
        expect(await loadManifest(fakeFetch(200, minimal))).toEqual(minimal);
    });
});

describe('tileUrl', () => {
    it('gives the plain https URL of sun.bin and throws when it is absent', () => {
        const m: Manifest = {...FULL, sun: 'v/1/sun.bin'};
        expect(tileUrl(m, 'sun')).toBe(`${TILES_BASE}/v/1/sun.bin`);
        expect(() => tileUrl(FULL, 'sun')).toThrow(/sun/);
    });
    it('uses the pmtiles protocol for archives', () => {
        expect(tileUrl(FULL, 'tracks')).toBe(`pmtiles://${TILES_BASE}/${FULL.tracks}`);
    });
    it('uses a plain URL otherwise', () => {
        expect(tileUrl(FULL, 'descents')).toBe(`${TILES_BASE}/${FULL.descents}`);
    });
});

describe('optional surface keys', () => {
    const WITH = {...FULL, surface: 'v/x/surface.pmtiles', segments: 'v/x/segments.pmtiles', segstats: 'v/x/segments.json'};
    it('keeps working without them', async () => {
        const m = await loadManifest(fakeFetch(200, FULL));
        expect(m.surface).toBeUndefined();
        expect(() => tileUrl(m, 'segments')).toThrow(/segments/);
    });
    it('resolves them when present', async () => {
        const m = await loadManifest(fakeFetch(200, WITH));
        expect(tileUrl(m, 'surface')).toBe(`pmtiles://${TILES_BASE}/v/x/surface.pmtiles`);
        expect(tileUrl(m, 'segments')).toBe(`pmtiles://${TILES_BASE}/v/x/segments.pmtiles`);
        expect(tileUrl(m, 'segstats')).toBe(`${TILES_BASE}/v/x/segments.json`);
    });
});

describe('the studio key', () => {
    it('resolves the studio file when present', async () => {
        const m = await loadManifest(fakeFetch(200, {...FULL, studio: 'v/x/studio.json'}));
        expect(tileUrl(m, 'studio')).toBe(`${TILES_BASE}/v/x/studio.json`);
    });
});

describe('the kept manifest', () => {
    const store = new Map<string, string>();
    beforeEach(() => {
        store.clear();
        vi.stubGlobal('localStorage', {
            getItem: (k: string) => store.get(k) ?? null,
            setItem: (k: string, v: string) => { store.set(k, v); },
        });
    });
    afterEach(() => { vi.unstubAllGlobals(); });

    const failing = (async () => { throw new TypeError('Failed to fetch'); }) as unknown as typeof fetch;

    it('keeps the last manifest and returns it when offline', async () => {
        await loadManifest(fakeFetch(200, FULL));
        expect(JSON.parse(store.get('skimap-manifest')!)).toEqual(FULL);
        expect(await loadManifest(failing)).toEqual(FULL);
        expect(await loadManifest(fakeFetch(503, {}))).toEqual(FULL);
    });
    it('says that the kept one is used, so a saved area opens with the build it has', async () => {
        await loadManifestInfo(fakeFetch(200, FULL));
        await expect(fetchManifest(failing)).rejects.toThrow(); // the page inside another site has no kept one
        expect(await loadManifestInfo(failing)).toEqual({manifest: FULL, fromKept: true});
    });
    it('does not wait for ever for an answer', async () => {
        await loadManifest(fakeFetch(200, FULL));
        vi.useFakeTimers();
        const silent = ((_: string, i: RequestInit) => new Promise((_ok, no) => i.signal!.addEventListener('abort', () => no(i.signal!.reason)))) as unknown as typeof fetch;
        const answer = loadManifestInfo(silent);
        await vi.advanceTimersByTimeAsync(5000);
        expect(await answer).toEqual({manifest: FULL, fromKept: true});
        vi.useRealTimers();
    });
    it('with nothing kept a failure still throws', async () => {
        await expect(loadManifest(failing)).rejects.toThrow();
        await expect(loadManifest(fakeFetch(500, FULL))).rejects.toThrow();
    });
    it('does not keep a manifest that is missing required keys', async () => {
        const {tracks: _, ...partial} = FULL;
        await expect(loadManifest(fakeFetch(200, partial))).rejects.toThrow(/tracks/);
        expect(store.has('skimap-manifest')).toBe(false);
    });
    it('still loads when localStorage is missing', async () => {
        vi.unstubAllGlobals();
        expect(await loadManifest(fakeFetch(200, FULL))).toEqual(FULL);
    });
    it('resolves the offline index path', () => {
        expect(tileUrl({...FULL, offline: 'v/x/offline.json'}, 'offline')).toBe(`${TILES_BASE}/v/x/offline.json`);
    });
});
