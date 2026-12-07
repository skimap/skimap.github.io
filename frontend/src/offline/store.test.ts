import 'fake-indexeddb/auto'
import {describe, expect, it} from 'vitest'
import type {Manifest} from '../map/manifest'
import {AreaRecord, openTileStore, tileKey} from './store'

let n = 0;
async function fresh() {
    const store = await openTileStore(`test-${++n}`);
    if (!store) throw new Error('store unavailable');
    return store;
}
const kb = (fill = 0) => new Uint8Array(1024).fill(fill).buffer;
const manifest: Manifest = {version: 'v1', tracks: 't', descents: 'd', glyphs: 'g', sprite: 's', built: 'b'};
const area = (name: string): AreaRecord => ({
    name, version: 'v1', manifest, archives: {tracks: 'https://t/tracks.pmtiles'},
    total: 10, stored: 10, bytes: 2048, savedAt: 1, complete: true,
});

describe('tileKey', () => {
    it('joins url and z/x/y', () => {
        expect(tileKey('https://t/a.pmtiles', 3, 4, 5)).toBe('https://t/a.pmtiles|3/4/5');
    });
});

describe('tile store ownTile', () => {
    it('reports false and stores nothing when asked to own an absent tile without data', async () => {
        const s = await fresh();
        expect(await s.ownTile('gone', null, 'A')).toBe(false);
        expect(await s.hasTile('gone')).toBe(false);
    });
});

describe('tile store', () => {
    it('keeps and returns a tile', async () => {
        const s = await fresh();
        await s.keepTile('a', kb(7));
        expect(new Uint8Array((await s.getTile('a'))!)[0]).toBe(7);
        expect(await s.getTile('nope')).toBeNull();
    });
    it('pruneAuto drops the oldest unowned tiles first', async () => {
        const s = await fresh();
        for (const k of ['a', 'b', 'c']) {
            await s.keepTile(k, kb());
            await new Promise(r => setTimeout(r, 2));
        }
        await s.pruneAuto(2048);
        expect(await s.getTile('a')).toBeNull();
        expect(await s.getTile('b')).not.toBeNull();
        expect(await s.getTile('c')).not.toBeNull();
        expect(await s.autoBytes()).toBe(2048);
    });
    it('owned tiles are never pruned', async () => {
        const s = await fresh();
        await s.ownTile('x', kb(), 'Kaprun');
        await s.keepTile('y', kb());
        await s.pruneAuto(0);
        expect(await s.getTile('x')).not.toBeNull();
        expect(await s.getTile('y')).toBeNull();
    });
    it('keepTile on an owned tile keeps its owner', async () => {
        const s = await fresh();
        await s.ownTile('x', kb(1), 'Kaprun');
        await s.keepTile('x', kb(2));
        expect(await s.hasTile('x', 'Kaprun')).toBe(true);
        expect(await s.autoBytes()).toBe(0);
        await s.pruneAuto(0);
        expect(await s.getTile('x')).not.toBeNull();
    });
    it('ownTile with null data adds an owner to a stored tile', async () => {
        const s = await fresh();
        await s.keepTile('x', kb());
        expect(await s.autoBytes()).toBe(1024);
        expect(await s.ownTile('x', null, 'A')).toBe(true);
        expect(await s.hasTile('x', 'A')).toBe(true);
        expect(await s.autoBytes()).toBe(0);
    });
    it('hasTile without area tells only whether stored', async () => {
        const s = await fresh();
        await s.keepTile('x', kb());
        expect(await s.hasTile('x')).toBe(true);
        expect(await s.hasTile('x', 'A')).toBe(false);
        expect(await s.hasTile('y')).toBe(false);
    });
    it('disown keeps tiles another area owns', async () => {
        const s = await fresh();
        await s.ownTile('t', kb(), 'A');
        await s.ownTile('t', null, 'B');
        await s.disown('A');
        expect(await s.getTile('t')).not.toBeNull();
        expect(await s.hasTile('t', 'B')).toBe(true);
        expect(await s.hasTile('t', 'A')).toBe(false);
    });
    it('a tile no area owns becomes automatic', async () => {
        const s = await fresh();
        await s.ownTile('t', kb(), 'A');
        expect(await s.autoBytes()).toBe(0);
        expect(await s.disown('A')).toBe(1);
        expect(await s.autoBytes()).toBe(1024);
        await s.pruneAuto(0);
        expect(await s.getTile('t')).toBeNull();
        expect(await s.autoBytes()).toBe(0);
    });
    it('disown with keep spares the kept keys', async () => {
        const s = await fresh();
        await s.ownTile('k', kb(), 'A');
        await s.ownTile('d', kb(), 'A');
        expect(await s.disown('A', key => key === 'k')).toBe(1);
        expect(await s.hasTile('k', 'A')).toBe(true);
        expect(await s.hasTile('d', 'A')).toBe(false);
    });
    it('areas round-trip and list', async () => {
        const s = await fresh();
        expect(await s.getArea('Kaprun')).toBeNull();
        await s.putArea(area('Kaprun'));
        await s.putArea(area('Zell'));
        expect(await s.getArea('Kaprun')).toEqual(area('Kaprun'));
        expect((await s.listAreas()).map(a => a.name).sort()).toEqual(['Kaprun', 'Zell']);
        await s.deleteArea('Kaprun');
        expect(await s.getArea('Kaprun')).toBeNull();
    });
    it('meta round-trips', async () => {
        const s = await fresh();
        expect(await s.getMeta('u')).toBeNull();
        await s.putMeta('u', {minzoom: 3});
        expect(await s.getMeta('u')).toEqual({minzoom: 3});
    });
    it('openTileStore returns null without indexedDB', async () => {
        const saved = globalThis.indexedDB;
        // @ts-expect-error simulate a browser without IndexedDB
        delete globalThis.indexedDB;
        try {
            expect(await openTileStore('none')).toBeNull();
        } finally {
            globalThis.indexedDB = saved;
        }
    });
});
