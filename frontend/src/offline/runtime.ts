// The single pmtiles Protocol instance and tile store, shared by the map and the downloader.
import {Protocol} from 'pmtiles'

import {isMissingTile} from '../map/protocol'
import {alternativeUrls} from './areas'
import {readers} from './source'
import {type AreaRecord, openTileStore, type TileStore} from './store'

export const tileProtocol = new Protocol();
tileProtocol.tiles = readers();

// In-memory copy of the saved areas, so alternatives can be looked up synchronously. It is
// refreshed after every write of an area record (save, resume, update) and every delete.
let areaRecords: AreaRecord[] = [];

/** The saved areas as of the last write; fine for display and lookups, never for deciding a save. */
export const savedAreas = (): AreaRecord[] => areaRecords;

async function watchAreas(store: TileStore): Promise<TileStore> {
    const refresh = async () => { areaRecords = await store.listAreas().catch(() => areaRecords); };
    const putArea = store.putArea.bind(store);
    const deleteArea = store.deleteArea.bind(store);
    store.putArea = async rec => { await putArea(rec); await refresh(); };
    store.deleteArea = async name => { await deleteArea(name); await refresh(); };
    await refresh();
    return store;
}

export const tileStore: Promise<TileStore | null> = openTileStore().then(s => (s ? watchAreas(s) : null));

let alternatives: (archiveUrl: string) => string[] = () => [];

export function setAlternatives(fn: (archiveUrl: string) => string[]): void {
    alternatives = fn;
}

export const currentAlternatives = (archiveUrl: string): string[] => alternatives(archiveUrl);

setAlternatives(url => alternativeUrls(areaRecords, url));

/** pmtiles caches a rejected header or directory read for good; drop the reader after a network failure. */
export function forgetArchive(archiveUrl: string): void {
    tileProtocol.tiles.delete(archiveUrl);
}

function forgetOnFailure(archiveUrl: string, err: unknown, signal: AbortSignal) {
    if (!isMissingTile(err) && !signal.aborted) forgetArchive(archiveUrl);
}

/** One tile through the protocol; null when the archive has no (or an empty) tile there. */
export async function fetchTile(archiveUrl: string, z: number, x: number, y: number, signal: AbortSignal): Promise<ArrayBuffer | null> {
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    signal.addEventListener('abort', onAbort, {once: true});
    if (signal.aborted) controller.abort();
    let res: Awaited<ReturnType<typeof tileProtocol.tilev4>>;
    try {
        res = await tileProtocol.tilev4({url: `pmtiles://${archiveUrl}/${z}/${x}/${y}`, type: 'arrayBuffer'}, controller);
    } catch (err) {
        forgetOnFailure(archiveUrl, err, controller.signal);
        throw err;
    } finally {
        signal.removeEventListener('abort', onAbort);
    }
    const data = res.data as ArrayBuffer | Uint8Array | null | undefined;
    if (!data || data.byteLength === 0) return null;
    return data instanceof Uint8Array ? data.slice().buffer : data;
}

export async function fetchTileJson(archiveUrl: string): Promise<unknown> {
    const controller = new AbortController();
    try {
        const res = await tileProtocol.tilev4({url: `pmtiles://${archiveUrl}`, type: 'json'}, controller);
        return res.data;
    } catch (err) {
        forgetOnFailure(archiveUrl, err, controller.signal);
        throw err;
    }
}
