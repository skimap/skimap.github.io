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
    /** The server says the archive is not there: the map build it belongs to was deleted. */
    onGone?: () => void;
    /** Cap for the automatic keeping; the store's default when absent. */
    autoCapBytes?: number;
    /** The pause before a failed request is asked again; setTimeout when absent. */
    wait?: (ms: number) => Promise<void>;
}

/** A request the network has not answered after this long is served from the store, if it holds the tile. */
export const STALL_MS = 6000;
/** Automatic keeps are pruned to the cap at most this often. */
export const PRUNE_EVERY_MS = 10_000;

/** The pauses before a failed request is asked again: without its description an archive draws nothing at all,
 *  one tile is only a gap. */
export const RETRY_JSON_MS = [400, 1500, 4000];
export const RETRY_TILE_MS = [400];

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

const sleep = (ms: number) => new Promise<void>(resolve => { setTimeout(resolve, ms); });

/** Waits, but no longer than the request is wanted: rejects as soon as it is aborted. */
async function pause(deps: CachingDeps, ms: number, signal: AbortSignal): Promise<void> {
    let onAbort = () => { /* set below */ };
    const aborted = new Promise<never>((_, reject) => {
        onAbort = () => reject(signal.reason);
        signal.addEventListener('abort', onAbort, {once: true});
    });
    try {
        await Promise.race([(deps.wait ?? sleep)(ms), aborted]);
        signal.throwIfAborted();
    } finally {
        signal.removeEventListener('abort', onAbort);
    }
}

/** pmtiles says "Bad response code: 404". */
export const isGone = (err: unknown): boolean => err instanceof Error && /\b(404|410)$/.test(err.message.trim());

/** One try over the network. Null when it failed (reported to deps); a missing tile and an abort are thrown. */
async function ask(inner: AddProtocolAction, deps: CachingDeps, parsed: Parsed,
                   params: Parameters<AddProtocolAction>[0], abort: AbortController): Promise<Result | null> {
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
        // An answer, even "not there", means that there is a network.
        if (isGone(err)) { deps.onNetworkSuccess(); deps.onGone?.(); } else deps.onNetworkFailure();
        return null;
    } finally {
        clearTimeout(timer);
    }
}

export function cachingProtocol(inner: AddProtocolAction, deps: CachingDeps): AddProtocolAction {
    return async (params, abort) => {
        const parsed = parsePmtilesUrl(params.url);
        const delays = 'json' in parsed ? RETRY_JSON_MS : RETRY_TILE_MS;
        for (let tries = 0; ; tries++) {
            const res = deps.online() ? await ask(inner, deps, parsed, params, abort) : null;
            if (res) return res;
            // The phone first: a stored answer never waits for another try.
            const found = await lookup(deps, parsed);
            if (found) return found;
            if (tries >= delays.length || !deps.online()) throw missingTile(params.url);
            abort.signal.throwIfAborted();
            await pause(deps, delays[tries], abort.signal);
        }
    };
}
