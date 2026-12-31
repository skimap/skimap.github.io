// Saving whole ski areas for offline use: save, resume, update, delete and sizes.
import {PMTiles} from 'pmtiles'

import {Manifest, TILES_BASE, tileUrl} from '../map/manifest'
import {areaBytes, type OfflineArea, type OfflineIndex} from './extents'
import {cardUrl} from '../map/euAreas';
import {areaFileUrl, areasMeeting, parseIndex} from '../route/areaRoutes';
import {saveSun} from '../sun/format'
import {fetchTile, fetchTileJson} from './runtime'
import {areaTiles, boxTiles, pmtilesDirectory, type TileRef} from './tiles'
import {WholeSource} from './source'
import {type AreaRecord, type ArchiveKey, tileKey, type TileStore} from './store'

export const SAVE_PARALLELISM = 6;

const ARCHIVE_KEYS: ArchiveKey[] = ['basemap', 'hillshade', 'tracks', 'heat', 'surface', 'segments', 'europe'];
// Font stacks the basemap labels use (tools/build_basemap.py) plus the cluster counts in style.ts.
const FONT_STACKS = ['Noto Sans Regular', 'Noto Sans Medium', 'Noto Sans Italic'];
const GLYPH_RANGES = ['0-255', '256-511', '8192-8447'];
// Slope and lift names (map/names.ts) also use Romanian ș and ț, Greek, Cyrillic and №.
const NAME_FONT = 'Noto Sans Medium';
const NAME_GLYPH_RANGES = ['512-767', '768-1023', '1024-1279', '8448-8703'];
// The zooms of the European terrain shading tiles (tools/europe_hillshade.py).
const SHADE_ZOOMS = [8, 9, 10];
export const ASSET_CACHE = 'skimap-assets';

export interface SaveDeps {
    store: TileStore;
    /** The tiles of the area's box that the archive has. */
    areaTiles: (archiveUrl: string, key: ArchiveKey, area: OfflineArea) => Promise<TileRef[]>;
    fetchTile: (archiveUrl: string, z: number, x: number, y: number, signal: AbortSignal) => Promise<ArrayBuffer | null>;
    fetchTileJson: (archiveUrl: string) => Promise<unknown>;
    cacheAssets: (urls: string[], signal: AbortSignal) => Promise<void>;
    /** Stores those that answer 200 and returns them; the others are left out. */
    cacheOptional: (urls: string[], signal: AbortSignal) => Promise<string[]>;
    /** Reads a json file; the area route index. */
    fetchJson?: (url: string, signal: AbortSignal) => Promise<unknown>;
    /** Keeps the area's sun data (directory and block of sun.bin or sun-eu.bin) for offline use. */
    cacheSun?: (file: 'sun' | 'suneu', name: string, m: Manifest, signal: AbortSignal) => Promise<void>;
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

/** The record key of an area: the name of an earlier save of it (by id or resort name), else its id.
 *  A save by id is found by its title where the index lists the resort by name only. */
export function recordKey(area: OfflineArea, records: AreaRecord[]): string {
    const earlier = records.find(r => r.name === area.id || r.name === area.was)
        ?? records.find(r => area.was !== null && r.title === area.was);
    return earlier?.name ?? area.id;
}

/** The terrain shading tiles of a box; their URLs do not change with a build. */
export function shadeUrls(m: Manifest, bbox: OfflineArea['bbox']): string[] {
    const template = m.euhillshade;
    if (!template) return [];
    return SHADE_ZOOMS.flatMap(z => boxTiles(bbox, z).map(([x, y]) =>
        `${TILES_BASE}/${template.replace('{z}', `${z}`).replace('{x}', `${x}`).replace('{y}', `${y}`)}`));
}

/** Sprite files and the glyph ranges the style asks for first, for every font stack. */
export function assetUrls(m: Manifest, fontStacks: string[]): string[] {
    const sprite = tileUrl(m, 'sprite');
    const urls = [`${sprite}.json`, `${sprite}.png`, `${sprite}@2x.json`, `${sprite}@2x.png`];
    const glyphs = tileUrl(m, 'glyphs');
    for (const stack of fontStacks) {
        for (const range of stack === NAME_FONT ? [...GLYPH_RANGES, ...NAME_GLYPH_RANGES] : GLYPH_RANGES) {
            urls.push(glyphs.replace('{fontstack}', encodeURI(stack)).replace('{range}', range));
        }
    }
    return urls;
}

/** Bytes an update would download: archives whose URL changed, what the box grew by in the others, the sun
 *  block when its file changed or the area has none yet, and the json files whose address changed. */
export function updateBytes(rec: AreaRecord, area: OfflineArea, m: Manifest, json: OfflineIndex['json'] = {}): number {
    const current = archiveUrls(m);
    let bytes = 0;
    for (const key of ARCHIVE_KEYS) {
        if (!current[key]) continue;
        const listed = area.bytes[key] ?? 0;
        if (current[key] !== rec.archives[key]) bytes += listed;
        else if (rec.tileSizes) bytes += Math.max(0, listed - (rec.tileSizes[key] ?? 0));
    }
    if (rec.tileSizes && m.euhillshade) bytes += Math.max(0, area.shade - (rec.shadeSize ?? 0));
    const sun = area.sun;
    if (sun && m[sun.file]) {
        // Saves from before `sun` was recorded only ever kept sun.bin.
        const kept = (rec.sun ?? sun.file === 'sun') && (rec.sunFile ?? sun.file) === sun.file && rec.manifest[sun.file];
        if (!kept || tileUrl(rec.manifest, sun.file) !== tileUrl(m, sun.file)) bytes += sun.bytes;
    }
    // A build keeps the address of a file that did not change, and a stored address is not fetched again.
    for (const [key, size] of Object.entries(json) as [keyof typeof json & string, number][]) {
        if (m[key] && m[key] !== rec.manifest[key]) bytes += size;
    }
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

/** Other saved URLs of the same archive (found by file name), complete areas first, newest first. An area is saved
 *  with the whole basemap, which also holds the tiles of basemaplow. */
export function alternativeUrls(records: AreaRecord[], archiveUrl: string): string[] {
    const file = archiveUrl.split('/').pop()?.replace('basemaplow', 'basemap');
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
 *  positional descent/segment ids in the json files come from one build; else the build an unfinished
 *  update still has whole; else the kept one. */
export function offlineManifest(kept: Manifest, records: AreaRecord[]): Manifest {
    const newest = [...records].sort((a, b) => b.savedAt - a.savedAt);
    return newest.find(r => r.complete)?.manifest ?? newest.find(r => r.previousManifest)?.previousManifest ?? kept;
}

/** The per-build json files (descents, segments, routes) of a manifest. */
export function jsonUrls(m: Manifest): string[] {
    return [tileUrl(m, 'descents'), ...(m.segstats ? [tileUrl(m, 'segstats')] : []), ...(m.routes ? [tileUrl(m, 'routes')] : []), ...(m.routeseu ? [tileUrl(m, 'routeseu')] : [])];
}

/** areas.json for the search, resorts.json for the pages of the ski areas and huts.json; optional, unlike jsonUrls. */
const areasUrls = (m: Manifest): string[] => (['areas', 'resorts', 'huts'] as const).flatMap(k => (m[k] ? [tileUrl(m, k)] : []));

const PRUNABLE = /\/(descents|segments|routes|routes-eu|areas|resorts|huts)\.json$|\/(routes|cards)\/eu\/[^/]+\.json$|\/sun(-eu)?\.bin$|\/europe\/hillshade\/v1\/\d+\/\d+\/\d+\.png$/;

/** Deletes cached json, sun.bin parts (per-build files) and terrain shading tiles not in `keepUrls`;
 *  glyphs and sprites stay. */
export async function pruneAssetCache(
    keepUrls: string[], storage: CacheStorage | undefined = typeof caches === 'undefined' ? undefined : caches,
): Promise<void> {
    if (!storage) return;
    try {
        const cache = await storage.open(ASSET_CACHE);
        for (const req of await cache.keys()) {
            const {pathname} = new URL(req.url);
            // sun.bin parts are stored as sun.bin?part=...; they stay with the file's URL.
            const file = /\/sun(-eu)?\.bin$/.test(pathname) ? req.url.split('?')[0] : req.url;
            if (PRUNABLE.test(pathname) && !keepUrls.includes(file)) await cache.delete(req);
        }
    } catch { /* cleaning up is best-effort */ }
}

/** The builds a record's cached files come from: an unfinished update still has the earlier one's. */
const manifestsOf = (r: AreaRecord): Manifest[] => (r.previousManifest ? [r.manifest, r.previousManifest] : [r.manifest]);

/** The sun.bin and sun-eu.bin URLs of the saved areas' builds, newest first. */
export function savedSunUrls(records: AreaRecord[]): {sun: string[]; suneu: string[]} {
    const manifests = [...records].sort((a, b) => b.savedAt - a.savedAt).flatMap(manifestsOf);
    const of = (file: 'sun' | 'suneu') => [...new Set(manifests.flatMap(m => (m[file] ? [tileUrl(m, file)] : [])))];
    return {sun: of('sun'), suneu: of('suneu')};
}

/** Keeps the json of the manifest in use and of every saved area. */
export function pruneStaleAssets(m: Manifest, records: AreaRecord[]): Promise<void> {
    return pruneAssetCache(keepList(m, records));
}

/** Every URL the prune keeps: the manifests' json and sun data, and the files saved areas name. */
export function keepList(m: Manifest, records: AreaRecord[]): string[] {
    return [
        ...[m, ...records.flatMap(manifestsOf)].flatMap(x => [
            ...jsonUrls(x), ...areasUrls(x),
            ...(x.sun ? [tileUrl(x, 'sun')] : []), ...(x.suneu ? [tileUrl(x, 'suneu')] : []),
        ]),
        ...records.flatMap(r => [...(r.routeFiles ?? []), ...(r.shadeFiles ?? [])]),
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
    key: string, area: OfflineArea, index: OfflineIndex, m: Manifest, deps: SaveDeps,
    opts: {signal: AbortSignal; onProgress: (stored: number, total: number) => void},
): Promise<SaveResult> {
    const {store} = deps;
    const {signal} = opts;
    const urls = archiveUrls(m);
    const size = areaBytes(area, index.json);
    const jobs: Job[] = [];
    // Listing only reads directories: when it fails nothing has changed, so no record is written.
    try {
        for (const archive of ARCHIVE_KEYS) {
            const url = urls[archive];
            // Size 0 in the index: the archive has nothing in the box.
            if (!url || !area.bytes[archive]) continue;
            if (signal.aborted) return {status: 'cancelled'};
            for (const {z, x, y} of await deps.areaTiles(url, archive, area)) {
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
    let sun = false;
    let shadeFiles: string[] = [];
    const shade = shadeUrls(m, area.bbox);
    const record = (complete: boolean): AreaRecord => {
        const before = old?.complete ? old.manifest : old?.previousManifest;
        const noBlock = old?.sun === false;
        // The file the earlier block came from.
        const oldSun = old?.sunFile ?? (old?.sun ? area.sun?.file : undefined) ?? 'sun';
        // As with the shading: a build that brought no sun block leaves the earlier one as it is.
        const sunKept = complete && !sun && !noBlock && !!before?.[oldSun];
        const sunFile = sun ? area.sun!.file : sunKept ? oldSun : complete ? undefined : old?.sunFile;
        // Area routes that could not be fetched: the earlier files stay, with the index that lists them.
        const routesKept = complete && !routeFiles && !!old?.routeFiles?.length;
        const manifest = {
            ...m,
            ...(sunKept ? {[oldSun]: before![oldSun]} : {}),
            ...(routesKept && before?.routeseu ? {routeseu: before.routeseu} : {}),
        };
        // Until the save is complete both the earlier files and the new ones are named.
        const files = routesKept ? old!.routeFiles : complete || !(routeFiles || old?.routeFiles) ? routeFiles
            : [...new Set([...(old?.routeFiles ?? []), ...(routeFiles ?? [])])];
        // Until the save is complete, the record names both the earlier shading tiles and those on their way,
        // so a prune in between keeps them. A build without shading leaves the earlier ones as they are.
        const shaded = !m.euhillshade ? old?.shadeFiles ?? []
            : complete ? shadeFiles : [...new Set([...(old?.shadeFiles ?? []), ...shade])];
        return {
            name: key, title: area.was ?? area.name ?? '', bbox: area.bbox, version: m.version, archives: urls, total, stored,
            manifest,
            ...(complete ? {} : {previousArchives: previousUrls(old, urls), ...(before ? {previousManifest: before} : {})}),
            bytes: complete ? size : Math.round(size * (total ? stored / total : 0)),
            ...(files ? {routeFiles: files} : {}),
            shadeFiles: shaded,
            ...(sunFile ? {sunFile} : {}),
            ...(complete ? {tileSizes: area.bytes, shadeSize: m.euhillshade ? area.shade : old?.shadeSize} : {}),
            // An unfinished update of a save without a sun block still has none.
            ...(complete ? {sun: sun || sunKept} : noBlock ? {sun: false} : {}),
            savedAt: Date.now(), complete,
        };
    };
    const savePartial = async () => { try { await store.putArea(record(false)); } catch { /* nothing more to do */ } };

    try {
        await deps.persist();
        old = await store.getArea(key);

        await pool(jobs, SAVE_PARALLELISM, () => signal.aborted, async job => {
            job.state = (await store.hasTile(job.key, key)) ? 'owned' : (await store.hasTile(job.key)) ? 'stored' : 'absent';
        });
        if (signal.aborted) return {status: 'cancelled'};

        // Space: the area's size minus the share already stored, per archive.
        let need = size;
        for (const archive of ARCHIVE_KEYS) {
            const url = urls[archive];
            const listed = area.bytes[archive];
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
                if (job.state !== 'stored' || !(await store.ownTile(job.key, null, key))) {
                    const data = await deps.fetchTile(job.url, job.z, job.x, job.y, signal);
                    // An empty tile has nothing to keep; a tile that arrived just as the save was cancelled is still kept.
                    if (data) await store.ownTile(job.key, data, key);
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
        ], signal);
        // The European area route files that meet the extent are optional too: a failure leaves the area without them.
        if (m.routeseu) {
            try {
                const index = parseIndex(await (deps.fetchJson ?? fetchJsonDefault)(tileUrl(m, 'routeseu'), signal));
                const inside = areasMeeting(index, area.bbox);
                const files = inside.map(a => areaFileUrl(m, a.hash));
                await deps.cacheAssets(files, signal);
                routeFiles = files;
                // What the pages of those areas show; a page that is not saved is only not offered without a connection.
                if (m.areas) {
                    const ids = new Set(inside.map(a => a.id));
                    const {areas} = await (deps.fetchJson ?? fetchJsonDefault)(tileUrl(m, 'areas'), signal) as {areas: {id: string; card?: string}[]};
                    const cards = areas.flatMap(a => a.card && ids.has(a.id) ? [cardUrl(a.card)] : []);
                    routeFiles = [...files, ...await deps.cacheOptional(cards, signal)];
                }
            } catch (err) { console.warn(`area routes for ${key} not saved`, err); }
        }
        await deps.cacheOptional(areasUrls(m), signal);
        shadeFiles = await deps.cacheOptional(shade, signal);
        // Sun data is optional: an area missing from its file or a failed Range must not fail the save.
        if (area.sun && m[area.sun.file] && deps.cacheSun) {
            try {
                await deps.cacheSun(area.sun.file, area.sun.name, m, signal);
                sun = true;
            } catch (err) { console.warn(`sun data for ${key} not saved`, err); }
        }
        // The optional files swallow their errors, a cancel included.
        signal.throwIfAborted();
        if (old) {
            const current = Object.values(urls).map(u => `${u}|`);
            await store.disown(key, tile => current.some(prefix => tile.startsWith(prefix)));
        }
        await store.putArea(record(true));
        return {status: 'done'};
    } catch (error) {
        await savePartial();
        if (signal.aborted) return {status: 'cancelled'};
        return isQuota(error) ? {status: 'full'} : {status: 'error', error};
    }
}

/** Drops the area's record and its tiles; those another area owns stay. */
export async function deleteArea(name: string, store: TileStore): Promise<void> {
    await store.disown(name, undefined, true);
    await store.deleteArea(name);
}

/** How long one of the shared files may take before the save counts as failed. */
const FILE_WAIT_MS = 60_000;

/** Fetches a whole file; ends at once when the save is cancelled, and gives up when nothing answers. */
export async function fetchFile(url: string, signal: AbortSignal, fetchFn: typeof fetch = (...args) => fetch(...args), init: RequestInit = {}, waitMs = FILE_WAIT_MS): Promise<Response> {
    signal.throwIfAborted();
    const own = new AbortController();
    const cancel = () => own.abort(signal.reason);
    signal.addEventListener('abort', cancel, {once: true});
    const timer = setTimeout(() => own.abort(new Error(`${url}: no answer`)), waitMs);
    try {
        const res = await fetchFn(url, {...init, signal: own.signal});
        // read here, so that a body that stops half-way ends too
        const body = await res.arrayBuffer();
        return new Response(body, {status: res.status, statusText: res.statusText, headers: res.headers});
    } finally {
        clearTimeout(timer);
        signal.removeEventListener('abort', cancel);
    }
}

async function fetchJsonDefault(url: string, signal: AbortSignal): Promise<unknown> {
    // Asking the network again would download a stored file behind the service worker's back.
    const held = typeof caches === 'undefined' ? undefined : await (await caches.open(ASSET_CACHE)).match(url);
    const res = held ?? await fetchFile(url, signal);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    return res.json();
}

/** Stores those of the files that answer 200 and returns them; stored ones are not fetched again. Only a
 *  full phone is an error. */
export async function storeOptional(
    urls: string[], cache: Pick<Cache, 'match' | 'put'>, fetchFn: typeof fetch = (...args) => fetch(...args), signal: AbortSignal = new AbortController().signal,
): Promise<string[]> {
    const stored: string[] = [];
    for (const url of urls) {
        signal.throwIfAborted();
        try {
            if (!await cache.match(url)) {
                const res = await fetchFile(url, signal, fetchFn);
                if (res.status !== 200) continue;
                await cache.put(url, res);
            }
            stored.push(url);
        } catch (err) {
            if (isQuota(err) || signal.aborted) throw err;
        }
    }
    return stored;
}

export function defaultSaveDeps(store: TileStore): SaveDeps {
    return {
        store,
        fetchTile,
        fetchTileJson,
        fetchJson: fetchJsonDefault,
        async areaTiles(url, key, area) {
            return areaTiles(await pmtilesDirectory(new PMTiles(new WholeSource(url))), key, area);
        },
        async cacheAssets(urls, signal) {
            const cache = await caches.open(ASSET_CACHE);
            for (const url of urls) {
                // Every URL names one build's content, so a stored copy is the same file.
                if (await cache.match(url)) continue;
                const res = await fetchFile(url, signal);
                if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
                await cache.put(url, res);
            }
        },
        async cacheOptional(urls, signal) {
            return storeOptional(urls, await caches.open(ASSET_CACHE), undefined, signal);
        },
        async cacheSun(file, name, m, signal) {
            await saveSun(tileUrl(m, file), name, {fetch: (url, init) => fetchFile(String(url), signal, undefined, init), cache: await caches.open(ASSET_CACHE)});
        },
        async estimate() {
            try { return (await navigator.storage?.estimate?.()) ?? {}; } catch { return {}; }
        },
        async persist() {
            try { return (await navigator.storage?.persist?.()) ?? false; } catch { return false; }
        },
    };
}
