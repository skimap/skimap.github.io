// IndexedDB tile store for offline use. Tiles carry the list of saved areas that own them; tiles
// with no owner are "automatic" and capped at AUTO_CAP_BYTES, oldest lastUsed dropped first.
// The running total of automatic bytes lives in `meta` so it is never computed by scanning tiles.
import type {Manifest} from '../map/manifest'

export const AUTO_CAP_BYTES = 150 * 1024 * 1024;

export type ArchiveKey = 'basemap' | 'hillshade' | 'tracks' | 'heat' | 'surface' | 'segments' | 'europe';

export const tileKey = (archiveUrl: string, z: number, x: number, y: number): string => `${archiveUrl}|${z}/${x}/${y}`;

export interface AreaRecord {
    /** The key: the area's id, or the resort's name for saves made before every area could be saved. */
    name: string;
    /** The shown name, '' for an area without one; absent on earlier saves, whose key is their name. */
    title?: string;
    version: string;
    manifest: Manifest;
    archives: Partial<Record<ArchiveKey, string>>;
    /** Only on an unfinished update: URLs of the earlier version whose tiles the area still owns. */
    previousArchives?: Partial<Record<ArchiveKey, string[]>>;
    total: number;
    stored: number;
    bytes: number;
    /** Only on an unfinished update: the manifest of the last complete save, whose files are still the phone's. */
    previousManifest?: Manifest;
    /** The stored tile bytes per archive, and the shading bytes, that a complete save had in its box. */
    tileSizes?: Partial<Record<ArchiveKey, number>>;
    shadeSize?: number;
    /** URLs of the European area files cached for this area: routes/eu/<hash>.json, and cards/eu/<hash>.json for the pages. */
    routeFiles?: string[];
    /** Whether the sun data was kept; absent on earlier saves. */
    sun?: boolean;
    /** Which sun file that block is from; earlier saves lack it and kept sun.bin only. */
    sunFile?: 'sun' | 'suneu';
    /** URLs of the terrain shading tiles cached for this area. */
    shadeFiles?: string[];
    /** The area's box [west, south, east, north]; earlier saves lack it. */
    bbox?: [number, number, number, number];
    savedAt: number;
    complete: boolean;
}

export interface TileStore {
    getTile(key: string): Promise<ArrayBuffer | null>;
    /** With `area`: stored AND owned by that area. */
    hasTile(key: string, area?: string): Promise<boolean>;
    /** Automatic keeping: insert or refresh data and lastUsed, owners are kept. */
    keepTile(key: string, data: ArrayBuffer): Promise<void>;
    /** Add `area` as owner. `data` null means the tile is already stored; false: it was not (gone), nothing owned. */
    ownTile(key: string, data: ArrayBuffer | null, area: string): Promise<boolean>;
    /** Drop `area` as owner (except for tiles `keep` accepts); returns how many tiles it was dropped from. */
    disown(area: string, keep?: (key: string) => boolean, drop?: boolean): Promise<number>;
    autoBytes(): Promise<number>;
    pruneAuto(capBytes?: number): Promise<void>;
    getMeta(archiveUrl: string): Promise<unknown | null>;
    putMeta(archiveUrl: string, tileJson: unknown): Promise<void>;
    getArea(name: string): Promise<AreaRecord | null>;
    putArea(rec: AreaRecord): Promise<void>;
    deleteArea(name: string): Promise<void>;
    listAreas(): Promise<AreaRecord[]>;
}

interface TileRecord {
    key: string;
    data: ArrayBuffer;
    size: number;
    owners: string[];
    auto: 0 | 1;
    lastUsed: number;
}

const AUTO_BYTES = '#autoBytes';

function req<T>(r: IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
    });
}

/** Runs `fn` in one transaction; resolves with its result once the transaction has committed. */
function run<T>(db: IDBDatabase, stores: string[], mode: IDBTransactionMode, fn: (tx: IDBTransaction) => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const tx = db.transaction(stores, mode);
        let result: T;
        let failure: unknown;
        tx.oncomplete = () => resolve(result);
        tx.onabort = () => reject(failure ?? tx.error ?? new Error('transaction aborted'));
        fn(tx).then(r => { result = r; }, err => {
            failure = err;
            try { tx.abort(); } catch { /* already finished */ }
        });
    });
}

async function addAuto(tx: IDBTransaction, delta: number): Promise<number> {
    if (delta === 0) return 0;
    const meta = tx.objectStore('meta');
    const next = Math.max(0, ((await req(meta.get(AUTO_BYTES))) as number | undefined ?? 0) + delta);
    await req(meta.put(next, AUTO_BYTES));
    return next;
}

export async function openTileStore(dbName = 'skimap-offline'): Promise<TileStore | null> {
    if (typeof indexedDB === 'undefined' || !indexedDB) return null;
    let db: IDBDatabase;
    try {
        db = await new Promise<IDBDatabase>((resolve, reject) => {
            const open = indexedDB.open(dbName, 1);
            open.onupgradeneeded = () => {
                const d = open.result;
                const tiles = d.createObjectStore('tiles', {keyPath: 'key'});
                tiles.createIndex('owners', 'owners', {multiEntry: true});
                tiles.createIndex('auto', ['auto', 'lastUsed']);
                d.createObjectStore('areas', {keyPath: 'name'});
                d.createObjectStore('meta');
            };
            open.onsuccess = () => resolve(open.result);
            open.onerror = () => reject(open.error);
            open.onblocked = () => reject(new Error('indexedDB open blocked'));
        });
    } catch {
        return null;
    }

    let clock = 0;
    const now = () => (clock = Math.max(Date.now(), clock + 1)); // strictly increasing, so ties never decide pruning order
    const T = ['tiles', 'meta'];

    return {
        async getTile(key) {
            const rec = await run(db, ['tiles'], 'readonly', tx => req<TileRecord | undefined>(tx.objectStore('tiles').get(key)));
            return rec ? rec.data : null;
        },
        async hasTile(key, area) {
            const rec = await run(db, ['tiles'], 'readonly', tx => req<TileRecord | undefined>(tx.objectStore('tiles').get(key)));
            return !!rec && (area === undefined || rec.owners.includes(area));
        },
        keepTile(key, data) {
            return run(db, T, 'readwrite', async tx => {
                const store = tx.objectStore('tiles');
                const old = await req<TileRecord | undefined>(store.get(key));
                const owners = old?.owners ?? [];
                const auto = owners.length === 0 ? 1 : 0;
                await req(store.put({key, data, size: data.byteLength, owners, auto, lastUsed: now()} satisfies TileRecord));
                await addAuto(tx, (auto ? data.byteLength : 0) - (old?.auto ? old.size : 0));
            });
        },
        ownTile(key, data, area) {
            return run(db, T, 'readwrite', async tx => {
                const store = tx.objectStore('tiles');
                const old = await req<TileRecord | undefined>(store.get(key));
                if (!old && data === null) return false;
                const size = data ? data.byteLength : old!.size;
                const owners = old && old.owners.includes(area) ? old.owners : [...(old?.owners ?? []), area];
                await req(store.put({key, data: data ?? old!.data, size, owners, auto: 0, lastUsed: now()} satisfies TileRecord));
                await addAuto(tx, old?.auto ? -old.size : 0);
                return true;
            });
        },
        disown(area, keep, drop = false) {
            return run(db, T, 'readwrite', async tx => {
                const index = tx.objectStore('tiles').index('owners');
                let count = 0;
                let freed = 0;
                await new Promise<void>((resolve, reject) => {
                    const cursor = index.openCursor(IDBKeyRange.only(area));
                    cursor.onerror = () => reject(cursor.error);
                    cursor.onsuccess = () => {
                        const c = cursor.result;
                        if (!c) return resolve();
                        const rec = c.value as TileRecord;
                        if (!keep?.(rec.key)) {
                            rec.owners = rec.owners.filter(o => o !== area);
                            if (rec.owners.length === 0 && drop) c.delete();
                            else {
                                if (rec.owners.length === 0) { rec.auto = 1; freed += rec.size; }
                                c.update(rec);
                            }
                            count++;
                        }
                        c.continue();
                    };
                });
                await addAuto(tx, freed);
                return count;
            });
        },
        async autoBytes() {
            const v = await run(db, ['meta'], 'readonly', tx => req(tx.objectStore('meta').get(AUTO_BYTES)));
            return (v as number | undefined) ?? 0;
        },
        pruneAuto(capBytes = AUTO_CAP_BYTES) {
            return run(db, T, 'readwrite', async tx => {
                let total = ((await req(tx.objectStore('meta').get(AUTO_BYTES))) as number | undefined) ?? 0;
                if (total <= capBytes) return;
                const index = tx.objectStore('tiles').index('auto');
                await new Promise<void>((resolve, reject) => {
                    const cursor = index.openCursor(IDBKeyRange.bound([1, 0], [1, Infinity]));
                    cursor.onerror = () => reject(cursor.error);
                    cursor.onsuccess = () => {
                        const c = cursor.result;
                        if (!c || total <= capBytes) return resolve();
                        total -= (c.value as TileRecord).size;
                        c.delete();
                        c.continue();
                    };
                });
                await req(tx.objectStore('meta').put(Math.max(0, total), AUTO_BYTES));
            });
        },
        async getMeta(archiveUrl) {
            const v = await run(db, ['meta'], 'readonly', tx => req(tx.objectStore('meta').get(archiveUrl)));
            return v ?? null;
        },
        async putMeta(archiveUrl, tileJson) {
            await run(db, ['meta'], 'readwrite', tx => req(tx.objectStore('meta').put(tileJson, archiveUrl)));
        },
        async getArea(name) {
            const v = await run(db, ['areas'], 'readonly', tx => req<AreaRecord | undefined>(tx.objectStore('areas').get(name)));
            return v ?? null;
        },
        async putArea(rec) {
            await run(db, ['areas'], 'readwrite', tx => req(tx.objectStore('areas').put(rec)));
        },
        async deleteArea(name) {
            await run(db, ['areas'], 'readwrite', tx => req(tx.objectStore('areas').delete(name)));
        },
        listAreas() {
            return run(db, ['areas'], 'readonly', tx => req<AreaRecord[]>(tx.objectStore('areas').getAll()));
        },
    };
}
