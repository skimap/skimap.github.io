// A caching layer around the pmtiles protocol: every tile MapLibre loads is kept in the store
// (fire-and-forget, so online reads never wait on IndexedDB), and stored tiles are served when
// the network is down.
import type {AddProtocolAction} from 'maplibre-gl'
import {isMissingTile, missingTile} from '../map/protocol'
import {noteTileFrom} from './foreign'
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
    /** A network read of this archive failed: drop its reader so the next request builds a fresh one. */
    onArchiveFailure: (archiveUrl: string) => void;
    /** Cap for the automatic keeping; the store's default when absent. */
    autoCapBytes?: number;
}

/** A request the network has not answered after this long is served from the store, if it holds the tile. */
export const STALL_MS = 6000;
/** Automatic keeps are pruned to the cap at most this often. */
export const PRUNE_EVERY_MS = 10_000;

type Result = Awaited<ReturnType<AddProtocolAction>>;

const pruneTimers = new WeakMap<CachingDeps, ReturnType<typeof setTimeout>>();

/** Trailing, at most one prune per PRUNE_EVERY_MS after a keep; never on the request's path. */
function schedulePrune(deps: CachingDeps) {
    if (pruneTimers.has(deps)) return;
    pruneTimers.set(deps, setTimeout(() => {
        pruneTimers.delete(deps);
        deps.store.then(store => store?.pruneAuto(deps.autoCapBytes)).catch(() => { /* pruning is best-effort */ });
    }, PRUNE_EVERY_MS));
}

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
    }).then(() => schedulePrune(deps)).catch(() => { /* a failed keep must never fail the tile */ });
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
                if (buf) {
                    noteTileFrom(parsed.archive, archive);
                    return {data: new Uint8Array(buf)} as Result;
                }
            }
        } catch { /* unreadable store: treat as not stored */ }
    }
    return null;
}

const STALLED = Symbol('stalled');

export function cachingProtocol(inner: AddProtocolAction, deps: CachingDeps): AddProtocolAction {
    return async (params, abort) => {
        const parsed = parsePmtilesUrl(params.url);
        if (deps.online()) {
            let timer: ReturnType<typeof setTimeout> | undefined;
            try {
                const pending = inner(params, abort);
                const stall = new Promise<typeof STALLED>(resolve => { timer = setTimeout(() => resolve(STALLED), STALL_MS); });
                const first = await Promise.race([pending, stall]);
                if (first === STALLED) {
                    // Slow, not failed (weak signal): answer from the store when it has the tile, and
                    // keep whatever the network still delivers.
                    const found = abort.signal.aborted ? null : await lookup(deps, parsed);
                    if (found) {
                        deps.onNetworkFailure();
                        pending.then(res => { deps.onNetworkSuccess(); keep(deps, parsed, res.data); }, err => {
                            if (!isMissingTile(err) && !abort.signal.aborted) deps.onArchiveFailure(parsed.archive);
                        });
                        return found;
                    }
                }
                const res = first === STALLED ? await pending : first;
                deps.onNetworkSuccess();
                keep(deps, parsed, res.data);
                return res;
            } catch (err) {
                if (isMissingTile(err) || abort.signal.aborted) throw err;
                deps.onArchiveFailure(parsed.archive);
                deps.onNetworkFailure();
            } finally {
                clearTimeout(timer);
            }
        }
        const found = await lookup(deps, parsed);
        if (found) return found;
        throw missingTile(params.url);
    };
}
