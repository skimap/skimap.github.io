// Which sun block belongs to the map centre and where it can still be had: network, cache, saved areas,
// recently seen resorts.
import {blockWanted, holds, pickArea} from './area'
import {loadSunBlock, loadSunDirectory, type SunBlock, type SunDeps, type SunDirectory, type SunResortInfo} from './format'
import {recentBlock, recentSuns, type RecentCache} from './recent'

/** One promise per key; a failed one is forgotten, so the next ask tries again. */
export function memoize<T>(store: Map<string, Promise<T>>, key: string, make: () => Promise<T>): Promise<T> {
    let p = store.get(key);
    if (!p) {
        p = make();
        store.set(key, p);
        p.catch(() => { if (store.get(key) === p) store.delete(key); });
    }
    return p;
}

export interface SunSources {
    url: string | null;
    euUrl: string | null;
    deps: SunDeps;
    /** The blocks of the last resorts looked at. */
    kept: RecentCache | undefined;
    /** The sun.bin and sun-eu.bin URLs of the saved areas' builds, newest first. */
    saved: () => Promise<{sun: string[]; suneu: string[]}>;
    dirs: Map<string, Promise<SunDirectory>>;
    blocks: Map<string, Promise<SunBlock>>;
}

/** stale: it comes from an older build's save or the kept ones, so it is worth asking again. */
export type FoundBlock = SunBlock & {stale?: boolean};

export interface FoundSun {
    dir: 'main' | 'eu';
    info: SunResortInfo;
    /** Names the block wanted: the same key is not loaded again. */
    key: string;
    /** Null when the area has no sun block yet. */
    block: (() => Promise<FoundBlock>) | null;
}

/** The resort at a point and how to get its block: from the network or this build's cache, else from a saved
 *  area of an older build, else from the European area at the point or the recently seen ones. Null when nothing knows the place. */
export async function findSun(lat: number, lon: number, s: SunSources): Promise<FoundSun | null> {
    const load = (u: string) => memoize(s.dirs, u, () => loadSunDirectory(u, s.deps));
    // Offline, the manifest in use may be a newer build than the one an area was saved with.
    const directory = async (current: string, file: 'sun' | 'suneu') => {
        const tryUrl = async (url: string) => { try { return {url, dir: await load(url)}; } catch { return null; } };
        let found = await tryUrl(current);
        if (!found) for (const url of (await s.saved())[file]) if ((found = await tryUrl(url))) break;
        return found;
    };
    // The recorded resorts first; the large European directory only where none of them has slopes.
    const main = s.url ? await directory(s.url, 'sun') : null;
    const mainMissing = !!s.url && !main;
    let euMissing = false;
    let picked = pickArea(main?.dir ?? null, null, lat, lon);
    let eu: Awaited<ReturnType<typeof directory>> = null;
    if (!(picked && holds(picked.info, [lat, lon])) && s.euUrl) {
        eu = await directory(s.euUrl, 'suneu');
        euMissing = !eu;
        picked = pickArea(main?.dir ?? null, eu?.dir ?? null, lat, lon);
    }

    const keptNear = async (): Promise<FoundSun | null> => {
        const kept = s.kept ? await recentSuns(s.kept).catch(() => []) : [];
        const list = (track: boolean) => ({resorts: kept.filter(k => !!k.info.track === track).map(k => k.info), blocksStart: 0});
        const near = pickArea(list(true), list(false), lat, lon);
        const b = near && await recentBlock(near.info, s.kept!);
        return b ? {dir: near.dir, info: b.info, key: `kept#${b.info.name}`, block: async () => ({...b, stale: true})} : null;
    };
    // The European area at the centre, from a save or the cache: offline it beats what was never saved.
    const europeHere = async (): Promise<FoundBlock | null> => {
        const here = s.euUrl ? await directory(s.euUrl, 'suneu') : null;
        const near = here && pickArea(null, here.dir, lat, lon);
        if (!near || !blockWanted(near.info)) return null;
        let b: SunBlock | null = null;
        try { b = await loadSunBlock(here.url, here.dir, near.info.name, s.deps, (await s.saved()).suneu); } catch {
            if (s.kept) b = await recentBlock(near.info, s.kept);
        }
        return b && {...b, info: {...b.info, track: false}, stale: true};
    };
    if (!picked) return mainMissing || euMissing ? keptNear() : null;

    const {info, dir: which} = picked;
    const from = which === 'main' ? main! : eu!;
    const key = `${from.url}#${info.name}`;
    if (!blockWanted(info)) return (mainMissing && await keptNear()) || {dir: which, info, key, block: null};
    const current = which === 'main' ? s.url : s.euUrl;
    const block = async (): Promise<FoundBlock> => {
        try {
            const b = await memoize(s.blocks, key, () => loadSunBlock(from.url, from.dir, info.name, s.deps));
            return from.url === current ? b : {...b, stale: true};
        } catch (err) {
            // Outside the memo: the network is asked again next time.
            const others = (await s.saved())[which === 'main' ? 'sun' : 'suneu'].filter(u => u !== from.url);
            if (others.length) {
                try { return {...await loadSunBlock(from.url, from.dir, info.name, s.deps, others), stale: true}; } catch { /* kept ones */ }
            }
            const european = which === 'main' ? await europeHere() : null;
            if (european) return european;
            const same = s.kept && await recentBlock(info, s.kept);
            if (same) return {...same, stale: true};
            const near = mainMissing ? await keptNear() : null;
            if (near) return near.block!();
            throw err;
        }
    };
    return {dir: which, info, key, block};
}
