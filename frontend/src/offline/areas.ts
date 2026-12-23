// Saving whole ski areas for offline use: save, resume, update, delete and sizes.
import {PMTiles} from 'pmtiles'

import {Manifest, TILES_BASE, tileUrl} from '../map/manifest'
import {areaBytes, type OfflineArea, type OfflineIndex} from './extents'
import {areaFileUrl, areasMeeting, parseIndex} from '../route/areaRoutes';
import {saveSun} from '../sun/format'
import {fetchTile, fetchTileJson} from './runtime'
import {areaTiles, pmtilesDirectory, type TileRef} from './tiles'
import {type AreaRecord, type ArchiveKey, tileKey, type TileStore} from './store'

export const SAVE_PARALLELISM = 6;

const ARCHIVE_KEYS: ArchiveKey[] = ['basemap', 'hillshade', 'tracks', 'heat', 'surface', 'segments'];
// Font stacks the basemap labels use (tools/build_basemap.py) plus the cluster counts in style.ts.
const FONT_STACKS = ['Noto Sans Regular', 'Noto Sans Medium', 'Noto Sans Italic'];
const GLYPH_RANGES = ['0-255', '256-511', '8192-8447'];
export const ASSET_CACHE = 'skimap-assets';

export interface SaveDeps {
    store: TileStore;
    /** The tiles of the area's box that the archive has. */
    areaTiles: (archiveUrl: string, key: ArchiveKey, area: OfflineArea) => Promise<TileRef[]>;
    fetchTile: (archiveUrl: string, z: number, x: number, y: number, signal: AbortSignal) => Promise<ArrayBuffer | null>;
    fetchTileJson: (archiveUrl: string) => Promise<unknown>;
    cacheAssets: (urls: string[]) => Promise<void>;
    /** Reads a json file; the area route index. */
    fetchJson?: (url: string) => Promise<unknown>;
    /** Keeps the resort's sun data (directory and block) for offline use. */
    cacheSun?: (name: string, m: Manifest) => Promise<void>;
    estimate: () => Promise<{quota?: number; usage?: number}>;
    persist: () => Promise<boolean>;
}

export type SaveResult =
    | {status: 'done'}
    | {status: 'cancelled'}
    | {status: 'full'}
    | {status: 'no-space'; needBytes: number}
    | {status: 'error'; error: unknown};

/** https URLs of the archives in the manifest, without the pmtiles:// prefix. */
export function archiveUrls(m: Manifest): Partial<Record<ArchiveKey, string>> {
    const urls: Partial<Record<ArchiveKey, string>> = {};
    for (const key of ARCHIVE_KEYS) {
        if (m[key]) urls[key] = `${TILES_BASE}/${m[key]}`;
    }
    return urls;
}

/** Sprite files and the glyph ranges the style asks for first, for every font stack. */
export function assetUrls(m: Manifest, fontStacks: string[]): string[] {
    const sprite = tileUrl(m, 'sprite');
    const urls = [`${sprite}.json`, `${sprite}.png`, `${sprite}@2x.json`, `${sprite}@2x.png`];
    const glyphs = tileUrl(m, 'glyphs');
    for (const stack of fontStacks) {
        for (const range of GLYPH_RANGES) {
            urls.push(glyphs.replace('{fontstack}', encodeURI(stack)).replace('{range}', range));
        }
    }
    return urls;
}

/** Bytes an update would download: archives whose URL changed, plus the json files when the version changed. */
export function updateBytes(rec: AreaRecord, area: OfflineArea, m: Manifest, json: OfflineIndex['json'] = {}): number {
    const current = archiveUrls(m);
    let bytes = 0;
    for (const key of ARCHIVE_KEYS) {
        if (current[key] && current[key] !== rec.archives[key]) bytes += area.bytes[key] ?? 0;
    }
    if (m.sun && (!rec.manifest.sun || tileUrl(rec.manifest, 'sun') !== tileUrl(m, 'sun'))) bytes += area.sun?.bytes ?? 0;
    if (rec.version !== m.version) bytes += (json.descents ?? 0) + (json.segstats ?? 0) + (json.routes ?? 0);
    return bytes;
}

/** URLs of older versions an unfinished update must still serve: the old record's, minus the current ones. */
function previousUrls(old: AreaRecord | null, current: Partial<Record<ArchiveKey, string>>): Partial<Record<ArchiveKey, string[]>> {
    const out: Partial<Record<ArchiveKey, string[]>> = {};
    if (!old) return out;
    for (const key of ARCHIVE_KEYS) {
        const urls = [old.archives[key], ...(old.previousArchives?.[key] ?? [])]
            .filter((u): u is string => !!u && u !== current[key]);
        if (urls.length) out[key] = [...new Set(urls)];
    }
    return out;
}

/** Other saved URLs of the same archive (found by file name), complete areas first, newest first. */
export function alternativeUrls(records: AreaRecord[], archiveUrl: string): string[] {
    const file = archiveUrl.split('/').pop();
    const key = ARCHIVE_KEYS.find(k => `${k}.pmtiles` === file);
    if (!key) return [];
    const all = (rec: AreaRecord) => [rec.archives[key], ...(rec.previousArchives?.[key] ?? [])];
    const urls: string[] = [];
    const ordered = [...records].sort((a, b) => Number(b.complete) - Number(a.complete) || b.savedAt - a.savedAt);
    for (const rec of ordered) {
        for (const u of all(rec)) if (u && u !== archiveUrl && !urls.includes(u)) urls.push(u);
    }
    return urls;
}

/** The manifest to use when the network failed: the newest complete saved area's, so tiles and the
 *  positional descent/segment ids in the json files come from one build; else the kept one. */
export function offlineManifest(kept: Manifest, records: AreaRecord[]): Manifest {
    const newest = records.filter(r => r.complete).sort((a, b) => b.savedAt - a.savedAt)[0];
    return newest ? newest.manifest : kept;
}

/** The per-build json files (descents, segments, routes) of a manifest. */
export function jsonUrls(m: Manifest): string[] {
    return [tileUrl(m, 'descents'), ...(m.segstats ? [tileUrl(m, 'segstats')] : []), ...(m.routes ? [tileUrl(m, 'routes')] : []), ...(m.routeseu ? [tileUrl(m, 'routeseu')] : [])];
}

/** Deletes cached descents.json, segments.json, routes.json and sun.bin parts (per-build files) not in `keepUrls`; glyphs and sprites stay. */
export async function pruneAssetCache(
    keepUrls: string[], storage: CacheStorage | undefined = typeof caches === 'undefined' ? undefined : caches,
): Promise<void> {
    if (!storage) return;
    try {
        const cache = await storage.open(ASSET_CACHE);
        for (const req of await cache.keys()) {
            const {pathname} = new URL(req.url);
            // sun.bin parts are stored as sun.bin?part=...; they stay with the file's URL.
            const file = pathname.endsWith('/sun.bin') ? req.url.split('?')[0] : req.url;
            if (/\/(descents|segments|routes|routes-eu)\.json$|\/routes\/eu\/[^/]+\.json$|\/sun\.bin$/.test(pathname) && !keepUrls.includes(file)) await cache.delete(req);
        }
    } catch { /* cleaning up is best-effort */ }
}

/** Keeps the json of the manifest in use and of every saved area. */
export function pruneStaleAssets(m: Manifest, records: AreaRecord[]): Promise<void> {
    return pruneAssetCache(keepList(m, records));
}

/** Every URL the prune keeps: the manifests' json and sun data, and the area route files saved areas name. */
export function keepList(m: Manifest, records: AreaRecord[]): string[] {
    return [
        ...[m, ...records.map(r => r.manifest)].flatMap(x => [...jsonUrls(x), ...(x.sun ? [tileUrl(x, 'sun')] : [])]),
        ...records.flatMap(r => r.routeFiles ?? []),
    ];
}

// state: owned by this area already, stored for another area (or automatically), or absent.
interface Job { key: string; url: string; z: number; x: number; y: number; state: 'owned' | 'stored' | 'absent' }

/** Runs `fn` over `items`, `limit` at a time; stops starting new items once `halt()`; settles every worker. */
async function pool<T>(items: T[], limit: number, halt: () => boolean, fn: (item: T) => Promise<void>): Promise<void> {
    let next = 0;
    const worker = async () => {
        while (!halt() && next < items.length) await fn(items[next++]);
    };
    await Promise.all(Array.from({length: Math.min(limit, items.length)}, worker));
}

const isQuota = (err: unknown) => (err as {name?: string} | null)?.name === 'QuotaExceededError';

export async function saveArea(
    name: string, area: OfflineArea, index: OfflineIndex, m: Manifest, deps: SaveDeps,
    opts: {signal: AbortSignal; onProgress: (stored: number, total: number) => void},
): Promise<SaveResult> {
    const {store} = deps;
    const {signal} = opts;
    const urls = archiveUrls(m);
    const size = areaBytes(area, index.json);
    const jobs: Job[] = [];
    // Listing only reads directories: when it fails nothing has changed, so no record is written.
    try {
        for (const key of ARCHIVE_KEYS) {
            const url = urls[key];
            if (!url || area.bytes[key] === undefined) continue;
            for (const {z, x, y} of await deps.areaTiles(url, key, area)) {
                jobs.push({key: tileKey(url, z, x, y), url, z, x, y, state: 'absent'});
            }
        }
    } catch (error) {
        return signal.aborted ? {status: 'cancelled'} : {status: 'error', error};
    }
    const total = jobs.length;
    let stored = 0;
    let old: AreaRecord | null = null;
    let routeFiles: string[] | undefined;
    const record = (complete: boolean): AreaRecord => {
        const files = complete ? routeFiles : routeFiles ?? old?.routeFiles;
        return {
            name, version: m.version, manifest: m, archives: urls, total, stored,
            ...(complete ? {} : {previousArchives: previousUrls(old, urls)}),
            bytes: complete ? size : Math.round(size * (total ? stored / total : 0)),
            // An unfinished update keeps naming the earlier area files, so the prune does not drop them.
            ...(files ? {routeFiles: files} : {}),
            savedAt: Date.now(), complete,
        };
    };
    const savePartial = async () => { try { await store.putArea(record(false)); } catch { /* nothing more to do */ } };

    try {
        await deps.persist();
        old = await store.getArea(name);

        await pool(jobs, SAVE_PARALLELISM, () => signal.aborted, async job => {
            job.state = (await store.hasTile(job.key, name)) ? 'owned' : (await store.hasTile(job.key)) ? 'stored' : 'absent';
        });
        if (signal.aborted) return {status: 'cancelled'};

        // Space: the area's size minus the share already stored, per archive.
        let need = size;
        for (const key of ARCHIVE_KEYS) {
            const url = urls[key];
            const listed = area.bytes[key];
            if (!url || !listed) continue;
            const mine = jobs.filter(j => j.url === url);
            if (mine.length) need -= listed * mine.filter(j => j.state !== 'absent').length / mine.length;
        }
        need = Math.round(need);
        const {quota, usage} = await deps.estimate();
        if (quota !== undefined && quota - (usage ?? 0) < need) {
            const deficit = need - (quota - (usage ?? 0));
            await store.pruneAuto(Math.max(0, (await store.autoBytes()) - deficit));
            const again = await deps.estimate();
            if (again.quota !== undefined && again.quota - (again.usage ?? 0) < need) return {status: 'no-space', needBytes: need};
        }

        stored = jobs.filter(j => j.state === 'owned').length;
        await store.putArea(record(false));
        for (const url of Object.values(urls)) await store.putMeta(url, await deps.fetchTileJson(url));
        opts.onProgress(stored, total);

        const todo = jobs.filter(j => j.state !== 'owned');
        let failure: {error: unknown} | null = null;
        await pool(todo, SAVE_PARALLELISM, () => signal.aborted || failure !== null, async job => {
            try {
                // A stored tile may have been pruned since the scan; then it is fetched like an absent one.
                if (job.state !== 'stored' || !(await store.ownTile(job.key, null, name))) {
                    const data = await deps.fetchTile(job.url, job.z, job.x, job.y, signal);
                    // An empty tile has nothing to keep; a tile that arrived just as the save was cancelled is still kept.
                    if (data) await store.ownTile(job.key, data, name);
                }
                opts.onProgress(++stored, total);
            } catch (error) {
                failure ??= {error};
            }
        });
        if (failure) throw (failure as {error: unknown}).error;
        if (signal.aborted) {
            await savePartial();
            return {status: 'cancelled'};
        }

        await deps.cacheAssets([
            ...assetUrls(m, FONT_STACKS),
            ...jsonUrls(m),
        ]);
        // The European area route files that meet the extent are optional too: a failure leaves the area without them.
        if (m.routeseu) {
            try {
                const index = parseIndex(await (deps.fetchJson ?? fetchJsonDefault)(tileUrl(m, 'routeseu')));
                const files = areasMeeting(index, area.bbox).map(a => areaFileUrl(m, a.hash));
                await deps.cacheAssets(files);
                routeFiles = files;
            } catch (err) { console.warn(`area routes for ${name} not saved`, err); }
        }
        // Sun data is optional: a resort missing from sun.bin or a failed Range must not fail the save.
        if (m.sun) {
            try { await deps.cacheSun?.(name, m); } catch (err) { console.warn(`sun data for ${name} not saved`, err); }
        }
        if (old) {
            const current = Object.values(urls).map(u => `${u}|`);
            await store.disown(name, key => current.some(prefix => key.startsWith(prefix)));
        }
        await store.putArea(record(true));
        return {status: 'done'};
    } catch (error) {
        await savePartial();
        if (signal.aborted) return {status: 'cancelled'};
        return isQuota(error) ? {status: 'full'} : {status: 'error', error};
    }
}

/** Drops the area's record and its ownership; tiles another area owns stay, the rest become automatic. */
export async function deleteArea(name: string, store: TileStore): Promise<void> {
    await store.disown(name);
    await store.deleteArea(name);
}

async function fetchJsonDefault(url: string): Promise<unknown> {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    return res.json();
}

export function defaultSaveDeps(store: TileStore): SaveDeps {
    return {
        store,
        fetchTile,
        fetchTileJson,
        async areaTiles(url, key, area) {
            return areaTiles(await pmtilesDirectory(new PMTiles(url)), key, area);
        },
        async cacheAssets(urls) {
            const cache = await caches.open(ASSET_CACHE);
            for (const url of urls) {
                const res = await fetch(url);
                if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
                await cache.put(url, res);
            }
        },
        async cacheSun(name, m) {
            await saveSun(tileUrl(m, 'sun'), name, {fetch: (...args) => fetch(...args), cache: await caches.open(ASSET_CACHE)});
        },
        async estimate() {
            try { return (await navigator.storage?.estimate?.()) ?? {}; } catch { return {}; }
        },
        async persist() {
            try { return (await navigator.storage?.persist?.()) ?? false; } catch { return false; }
        },
    };
}
