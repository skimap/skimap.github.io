// The single pmtiles Protocol instance and tile store, shared by the map and the downloader.
import {Protocol} from 'pmtiles'

import {openTileStore, type TileStore} from './store'

export const tileProtocol = new Protocol();
export const tileStore: Promise<TileStore | null> = openTileStore();

let alternatives: (archiveUrl: string) => string[] = () => [];

export function setAlternatives(fn: (archiveUrl: string) => string[]): void {
    alternatives = fn;
}

export const currentAlternatives = (archiveUrl: string): string[] => alternatives(archiveUrl);

/** One tile through the protocol; null when the archive has no (or an empty) tile there. */
export async function fetchTile(archiveUrl: string, z: number, x: number, y: number, signal: AbortSignal): Promise<ArrayBuffer | null> {
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    signal.addEventListener('abort', onAbort, {once: true});
    if (signal.aborted) controller.abort();
    let res: Awaited<ReturnType<typeof tileProtocol.tilev4>>;
    try {
        res = await tileProtocol.tilev4({url: `pmtiles://${archiveUrl}/${z}/${x}/${y}`, type: 'arrayBuffer'}, controller);
    } finally {
        signal.removeEventListener('abort', onAbort);
    }
    const data = res.data as ArrayBuffer | Uint8Array | null | undefined;
    if (!data || data.byteLength === 0) return null;
    return data instanceof Uint8Array ? data.slice().buffer : data;
}

export async function fetchTileJson(archiveUrl: string): Promise<unknown> {
    const res = await tileProtocol.tilev4({url: `pmtiles://${archiveUrl}`, type: 'json'}, new AbortController());
    return res.data;
}
