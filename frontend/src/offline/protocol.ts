// A caching layer around the pmtiles protocol: every tile MapLibre loads is kept in the store
// (fire-and-forget, so online reads never wait on IndexedDB), and stored tiles are served when
// the network is down.
import type {AddProtocolAction} from 'maplibre-gl'
import {isMissingTile, missingTile} from '../map/protocol'
import {tileKey, type TileStore} from './store'

type Parsed = { archive: string; z: number; x: number; y: number } | { archive: string; json: true };

export function parsePmtilesUrl(url: string): Parsed {
    const rest = url.replace(/^pmtiles:\/\//, '');
    const m = /^(.+)\/(\d+)\/(\d+)\/(\d+)$/.exec(rest);
    if (!m) return {archive: rest, json: true};
    return {archive: m[1], z: Number(m[2]), x: Number(m[3]), y: Number(m[4])};
}

export interface CachingDeps {
    store: Promise<TileStore | null>;
    online: () => boolean;
    onNetworkFailure: () => void;
    onNetworkSuccess: () => void;
    alternatives: (archiveUrl: string) => string[];
}

type Result = Awaited<ReturnType<AddProtocolAction>>;

function keep(deps: CachingDeps, parsed: Parsed, data: unknown) {
    // Copy now: MapLibre may transfer the returned buffer to a worker, which detaches it.
    let copy: ArrayBuffer | null = null;
    if (!('json' in parsed)) {
        const view = data instanceof ArrayBuffer ? new Uint8Array(data) : data instanceof Uint8Array ? data : null;
        if (!view || view.byteLength === 0) return;
        copy = view.slice().buffer;
    } else if (!data || typeof data !== 'object') return;
    deps.store.then(store => {
        if (!store) return;
        if ('json' in parsed) return store.putMeta(parsed.archive, data);
        return store.keepTile(tileKey(parsed.archive, parsed.z, parsed.x, parsed.y), copy!);
    }).catch(() => { /* a failed keep must never fail the tile */ });
}

async function lookup(deps: CachingDeps, parsed: Parsed): Promise<Result | null> {
    const store = await deps.store;
    if (!store) return null;
    for (const archive of [parsed.archive, ...deps.alternatives(parsed.archive)]) {
        try {
            if ('json' in parsed) {
                const meta = await store.getMeta(archive);
                if (meta) return {data: meta} as Result;
            } else {
                const buf = await store.getTile(tileKey(archive, parsed.z, parsed.x, parsed.y));
                if (buf) return {data: new Uint8Array(buf)} as Result;
            }
        } catch { /* unreadable store: treat as not stored */ }
    }
    return null;
}

export function cachingProtocol(inner: AddProtocolAction, deps: CachingDeps): AddProtocolAction {
    return async (params, abort) => {
        const parsed = parsePmtilesUrl(params.url);
        if (deps.online()) {
            try {
                const res = await inner(params, abort);
                deps.onNetworkSuccess();
                keep(deps, parsed, res.data);
                return res;
            } catch (err) {
                if (isMissingTile(err) || abort.signal.aborted) throw err;
                deps.onNetworkFailure();
            }
        }
        const found = await lookup(deps, parsed);
        if (found) return found;
        throw missingTile(params.url);
    };
}
