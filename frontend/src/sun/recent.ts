// The sun blocks of the last resorts looked at, kept on the phone without saving anything: one cached
// response per resort, the gzip block as the body, its directory entry and the time in the headers.
import {decodeBlock, type SunBlock, type SunResortInfo} from './format'

export const RECENT_MAX = 10
export const RECENT_CACHE = 'skimap-sun'
export interface RecentSun { info: SunResortInfo; at: number }

export type RecentCache = Pick<Cache, 'match' | 'put' | 'delete' | 'keys'>

// A host that does not exist: no request is made for it and no service worker route matches it.
const PREFIX = 'https://recent.skimap.invalid/sun/';
const urlOf = (name: string) => PREFIX + encodeURIComponent(name);

function entryOf(res: Response | undefined): RecentSun | null {
    try {
        const info = JSON.parse(decodeURIComponent(res!.headers.get('x-sun-info')!)) as SunResortInfo;
        const at = Number(res!.headers.get('x-sun-at') ?? NaN);
        const ok = typeof info.name === 'string' && typeof info.lat === 'number' && typeof info.lon === 'number'
            && Array.isArray(info.bbox) && Number.isFinite(at);
        return ok ? {info, at} : null;
    } catch {
        return null;
    }
}

/** Keeps the block as the newest; over ten, the oldest (and anything unreadable) goes. */
export async function keepRecent(info: SunResortInfo, block: Uint8Array, cache: RecentCache, now: number): Promise<void> {
    await cache.put(urlOf(info.name), new Response(block as Uint8Array<ArrayBuffer>, {
        headers: {'x-sun-info': encodeURIComponent(JSON.stringify(info)), 'x-sun-at': String(now)},
    }));
    const kept = new Set((await recentSuns(cache)).slice(0, RECENT_MAX).map(r => urlOf(r.info.name)));
    for (const {url} of await cache.keys()) if (!kept.has(url)) await cache.delete(url);
}

/** The kept resorts, newest first. */
export async function recentSuns(cache: RecentCache): Promise<RecentSun[]> {
    const entries = await Promise.all((await cache.keys()).map(async req => entryOf(await cache.match(req.url))));
    return entries.filter((e): e is RecentSun => e !== null).sort((a, b) => b.at - a.at);
}

/** The kept block of the resort of this name, read with the entry it was kept with: the bbox belongs to a build. */
export async function recentBlock(info: SunResortInfo, cache: RecentCache): Promise<SunBlock | null> {
    try {
        const res = await cache.match(urlOf(info.name));
        const entry = entryOf(res);
        return entry && await decodeBlock(new Uint8Array(await res!.arrayBuffer()), entry.info);
    } catch {
        return null;
    }
}
