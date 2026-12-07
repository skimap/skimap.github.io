import 'fake-indexeddb/auto'
import {describe, expect, it, vi} from 'vitest'
import type {AddProtocolAction} from 'maplibre-gl'
import {isMissingTile, missingTile} from '../map/protocol'
import {openTileStore, tileKey} from './store'
import {cachingProtocol, parsePmtilesUrl, type CachingDeps} from './protocol'
import {isOffline, reportNetworkFailure, reportNetworkSuccess} from './status'

const A = 'https://t/a.pmtiles';
const B = 'https://t/b.pmtiles';
const tileUrl = `pmtiles://${A}/3/4/5`;
const jsonUrl = `pmtiles://${A}`;
const tileParams = {url: tileUrl, type: 'arrayBuffer'} as Parameters<AddProtocolAction>[0];
const jsonParams = {url: jsonUrl, type: 'json'} as Parameters<AddProtocolAction>[0];
const flush = () => new Promise(r => setTimeout(r, 20));

let n = 0;
async function setup(over: Partial<CachingDeps> = {}) {
    const store = await openTileStore(`proto-${++n}`);
    const deps = {
        store: Promise.resolve(store), online: () => true, onNetworkFailure: vi.fn(), onNetworkSuccess: vi.fn(),
        alternatives: () => [] as string[], ...over,
    };
    return {store: store!, deps};
}
const bytes = () => new Uint8Array([1, 2, 3]);
const ok = (data: unknown) => vi.fn(async () => ({data})) as unknown as AddProtocolAction & ReturnType<typeof vi.fn>;
const abort = () => new AbortController();

describe('parsePmtilesUrl', () => {
    it('splits a tile url and a json url', () => {
        expect(parsePmtilesUrl(tileUrl)).toEqual({archive: A, z: 3, x: 4, y: 5});
        expect(parsePmtilesUrl(jsonUrl)).toEqual({archive: A, json: true});
    });
});

describe('cachingProtocol', () => {
    it('online: returns the inner result and keeps the tile', async () => {
        const {store, deps} = await setup();
        const res = await cachingProtocol(ok(bytes()), deps)(tileParams, abort());
        expect(res.data).toEqual(bytes());
        await flush();
        expect(new Uint8Array((await store.getTile(tileKey(A, 3, 4, 5)))!)).toEqual(bytes());
        expect(deps.onNetworkSuccess).toHaveBeenCalled();
    });
    it('online: keeps a copy, not the whole backing buffer, and skips empty tiles', async () => {
        const {store, deps} = await setup();
        const big = new Uint8Array([9, 1, 2, 3, 9]).subarray(1, 4);
        await cachingProtocol(ok(big), deps)(tileParams, abort());
        await cachingProtocol(ok(new Uint8Array()), deps)({...tileParams, url: `pmtiles://${A}/3/4/6`}, abort());
        await flush();
        expect((await store.getTile(tileKey(A, 3, 4, 5)))!.byteLength).toBe(3);
        expect(await store.getTile(tileKey(A, 3, 4, 6))).toBeNull();
    });
    it('online: keeps the bytes even when the returned buffer is detached right after the call', async () => {
        const base = await setup();
        const {store} = base;
        const deps = {...base.deps, store: new Promise<typeof store>(r => setTimeout(() => r(store), 10))};
        const buf = new Uint8Array([1, 2, 3]).buffer;
        const res = await cachingProtocol(ok(new Uint8Array(buf)), deps)(tileParams, abort());
        structuredClone(buf, {transfer: [buf]});
        expect((res.data as Uint8Array).byteLength).toBe(0);
        await flush();
        expect(new Uint8Array((await store.getTile(tileKey(A, 3, 4, 5)))!)).toEqual(bytes());
    });
    it('online: a TileJSON answer is kept as meta', async () => {
        const {store, deps} = await setup();
        await cachingProtocol(ok({minzoom: 0}), deps)(jsonParams, abort());
        await flush();
        expect(await store.getMeta(A)).toEqual({minzoom: 0});
    });
    it('offline: serves the stored tile without calling inner', async () => {
        const {store, deps} = await setup({online: () => false});
        await store.keepTile(tileKey(A, 3, 4, 5), bytes().buffer);
        const inner = ok(bytes());
        const res = await cachingProtocol(inner, deps)(tileParams, abort());
        expect(res.data).toEqual(bytes());
        expect(inner).not.toHaveBeenCalled();
    });
    it('offline: serves stored TileJSON', async () => {
        const {store, deps} = await setup({online: () => false});
        await store.putMeta(A, {minzoom: 2});
        const res = await cachingProtocol(ok(null), deps)(jsonParams, abort());
        expect(res.data).toEqual({minzoom: 2});
    });
    it('network failure: serves the stored tile and reports the failure', async () => {
        const {store, deps} = await setup();
        await store.keepTile(tileKey(A, 3, 4, 5), bytes().buffer);
        const inner = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
        const res = await cachingProtocol(inner, deps)(tileParams, abort());
        expect(res.data).toEqual(bytes());
        expect(deps.onNetworkFailure).toHaveBeenCalledTimes(1);
    });
    it('nothing stored: throws the missing-tile error', async () => {
        const {deps} = await setup({online: () => false});
        const err = await cachingProtocol(ok(bytes()), deps)(tileParams, abort()).catch(e => e);
        expect(isMissingTile(err)).toBe(true);
        expect(err.message).toContain(tileUrl);
    });
    it('abort is rethrown without a store read or a failure report', async () => {
        const {store, deps} = await setup();
        const get = vi.spyOn(store, 'getTile');
        const c = abort();
        const inner = vi.fn(async () => { c.abort(); throw new DOMException('aborted', 'AbortError'); });
        const err = await cachingProtocol(inner as unknown as AddProtocolAction, deps)(tileParams, c).catch(e => e);
        expect(err.name).toBe('AbortError');
        expect(get).not.toHaveBeenCalled();
        expect(deps.onNetworkFailure).not.toHaveBeenCalled();
    });
    it('a missing tile online is rethrown and is not a network failure', async () => {
        const {store, deps} = await setup();
        const get = vi.spyOn(store, 'getTile');
        const missing = missingTile(tileUrl);
        const err = await cachingProtocol(vi.fn().mockRejectedValue(missing), deps)(tileParams, abort()).catch(e => e);
        expect(err).toBe(missing);
        expect(get).not.toHaveBeenCalled();
        expect(deps.onNetworkFailure).not.toHaveBeenCalled();
    });
    it('falls back to an alternative archive URL', async () => {
        const {store, deps} = await setup({online: () => false, alternatives: a => (a === A ? [B] : [])});
        await store.keepTile(tileKey(B, 3, 4, 5), bytes().buffer);
        await store.putMeta(B, {minzoom: 7});
        const p = cachingProtocol(ok(null), deps);
        expect((await p(tileParams, abort())).data).toEqual(bytes());
        expect((await p(jsonParams, abort())).data).toEqual({minzoom: 7});
    });
    it('a store keep that fails with QuotaExceededError does not reject the tile', async () => {
        const {store, deps} = await setup();
        vi.spyOn(store, 'keepTile').mockRejectedValue(new DOMException('full', 'QuotaExceededError'));
        const res = await cachingProtocol(ok(bytes()), deps)(tileParams, abort());
        expect(res.data).toEqual(bytes());
        await flush();
    });
    it('store unavailable: online passes through, offline throws missing-tile', async () => {
        const online = cachingProtocol(ok(bytes()), {...(await setup()).deps, store: Promise.resolve(null)});
        expect((await online(tileParams, abort())).data).toEqual(bytes());
        const off = cachingProtocol(ok(bytes()), {...(await setup()).deps, store: Promise.resolve(null), online: () => false});
        expect(isMissingTile(await off(tileParams, abort()).catch(e => e))).toBe(true);
    });
});

describe('status', () => {
    it('isOffline after a failure, cleared by a success', () => {
        expect(isOffline()).toBe(false);
        reportNetworkFailure();
        expect(isOffline()).toBe(true);
        reportNetworkSuccess();
        expect(isOffline()).toBe(false);
    });
});
