// Loads what the Sun map mode draws: the resort under the map centre, its sun block, the forecast,
// and the light state of every sample at the chosen time.
import {useCallback, useEffect, useRef, useState} from 'react'
import type maplibregl from 'maplibre-gl'
import type {FeatureCollection} from 'geojson'
import type {Manifest} from '../map/manifest'
import {tileUrl} from '../map/manifest'
import {ASSET_CACHE} from '../offline/areas'
import {tileStore} from '../offline/runtime'
import {sunFeatures} from '../map/sunLayer'
import {nowSlot, type Slot} from '../sun/clock'
import {createLoadGuard} from './loadGuard'
import {FORECAST_MAX_AGE_MS, FORECAST_REUSE_MS, loadForecast, type Forecast, type ForecastSource} from '../sun/forecast'
import {blockWanted, pickArea} from '../sun/area'
import {loadSunBlock, loadSunDirectory, type SunBlock, type SunDeps, type SunDirectory, type SunResortInfo} from '../sun/format'
import {sampleStatesAt} from '../sun/strip'
import {keepRecent, recentBlock, recentSuns, RECENT_CACHE, type RecentCache} from '../sun/recent'

export interface SunModel {
    /** The manifest has sun data (track resorts, European areas or both). */
    available: boolean;
    resort: SunResortInfo | null;
    block: SunBlock | null;
    /** nosun: a European area with weather but no sun block yet. */
    status: 'idle' | 'loading' | 'ready' | 'nodata' | 'nosun';
    ymd: string;
    minutes: number;
    setSlot(ymd: string, minutes: number): void;
    /** Back to the present moment at the resort. */
    now(): void;
    forecast: Forecast | null;
    source: ForecastSource;
    ageMs: number;
    /** For MapView. */
    features: FeatureCollection | null;
    edge: number | null;
    selectEdge(e: number | null): void;
}

const MOVE_DEBOUNCE_MS = 400;

/** The forecast on screen is older than loadForecast would reuse (or there is none), and the last try is not recent. */
export function forecastDue(loadedAt: number | null, lastTry: number | null, now: number): boolean {
    if (lastTry !== null && now - lastTry < FORECAST_REUSE_MS) return false; // no retry storm while offline
    return loadedAt === null || now - loadedAt >= FORECAST_REUSE_MS;
}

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
 *  area of an older build, else from the recently seen ones. Null when nothing knows the place. */
export async function findSun(lat: number, lon: number, s: SunSources): Promise<FoundSun | null> {
    const load = (u: string) => memoize(s.dirs, u, () => loadSunDirectory(u, s.deps));
    // Offline, the manifest in use may be a newer build than the one an area was saved with.
    const directory = async (current: string, file: 'sun' | 'suneu') => {
        const tryUrl = async (url: string) => { try { return {url, dir: await load(url)}; } catch { return null; } };
        let found = await tryUrl(current);
        if (!found) for (const url of (await s.saved())[file]) if ((found = await tryUrl(url))) break;
        return found;
    };
    // The track resorts first; the large European directory only where none is near.
    const main = s.url ? await directory(s.url, 'sun') : null;
    const mainMissing = !!s.url && !main;
    let euMissing = false;
    let picked = pickArea(main?.dir ?? null, null, lat, lon);
    let eu: Awaited<ReturnType<typeof directory>> = null;
    if (!picked && s.euUrl) {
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
            const same = s.kept && await recentBlock(info, s.kept);
            if (same) return {...same, stale: true};
            const near = mainMissing ? await keptNear() : null;
            if (near) return near.block!();
            throw err;
        }
    };
    return {dir: which, info, key, block};
}

async function openCache(name: string): Promise<Cache | undefined> {
    try { return typeof caches !== 'undefined' ? await caches.open(name) : undefined; } catch { return undefined; }
}

async function savedSunUrls(): Promise<{sun: string[]; suneu: string[]}> {
    const records = await (await tileStore)?.listAreas().catch(() => []) ?? [];
    const newest = [...records].sort((a, b) => b.savedAt - a.savedAt);
    const of = (file: 'sun' | 'suneu') => [...new Set(newest.flatMap(r => (r.manifest[file] ? [tileUrl(r.manifest, file)] : [])))];
    return {sun: of('sun'), suneu: of('suneu')};
}

function storage() {
    try { return window.localStorage; } catch { return undefined; }
}

const todayAt = (tz: string) => nowSlot(new Date(), tz);

/** The slot after (re)locating: a time chosen earlier survives, unless its day has passed. */
export function nextSlot(prev: Slot, now: Slot, entered: boolean): Slot {
    return entered && prev.ymd >= now.ymd ? prev : now;
}

/** An area listed in the European directory still has its weather when its block fails; a track resort has nothing. */
export function failedBlockStatus(dir: 'main' | 'eu'): 'nodata' | 'nosun' {
    return dir === 'eu' ? 'nosun' : 'nodata';
}

export function useSun(p: {manifest: Manifest; map: maplibregl.Map | null; active: boolean}): SunModel {
    const {manifest, map, active} = p;
    const url = manifest.sun ? tileUrl(manifest, 'sun') : null;
    const euUrl = manifest.suneu ? tileUrl(manifest, 'suneu') : null;
    const [resort, setResort] = useState<SunResortInfo | null>(null);
    const [block, setBlock] = useState<SunBlock | null>(null);
    const [status, setStatus] = useState<SunModel['status']>('idle');
    const [slot, setSlotState] = useState(() => todayAt('Europe/Budapest'));
    const [fc, setFc] = useState<{forecast: Forecast | null; source: ForecastSource; ageMs: number}>({forecast: null, source: 'none', ageMs: 0});
    const [features, setFeatures] = useState<FeatureCollection | null>(null);
    const [edge, setEdge] = useState<number | null>(null);

    const dirs = useRef(new Map<string, Promise<SunDirectory>>());
    const blocks = useRef(new Map<string, Promise<SunBlock>>());
    const guard = useRef(createLoadGuard());
    const resortRef = useRef<SunResortInfo | null>(null);
    // The key whose block on screen is stale: asked again without blanking the map.
    const staleKey = useRef<string | null>(null);
    // When the forecast on screen was fetched (ms), and whether a refresh is under way.
    const fcAt = useRef<number | null>(null);
    const fcBusy = useRef(false);
    const fcTried = useRef<number | null>(null);
    // Set once the first area is located: from then on a chosen time is kept.
    const entered = useRef(false);

    // loadForecast keeps its own copy in storage; asking again only goes to the network once that is old.
    const fetchForecast = useCallback((info: SunResortInfo, token: number | null) => {
        fcBusy.current = true;
        fcTried.current = Date.now();
        loadForecast(info, {fetch: (...a) => fetch(...a), storage: storage(), now: Date.now})
            .then(f => {
                if (token !== null && !guard.current.isCurrent(token)) return;
                if (resortRef.current?.name !== info.name) return;
                // A refresh that found nothing newer changes nothing (no recompute of the map).
                if (token === null && (!f.forecast || f.forecast.fetchedAt === fcAt.current)) return;
                fcAt.current = f.forecast?.fetchedAt ?? null;
                setFc(f);
            }, () => {})
            .finally(() => { fcBusy.current = false; });
    }, []);
    const refreshForecast = useCallback(() => {
        const info = resortRef.current;
        if (info && !fcBusy.current && forecastDue(fcAt.current, fcTried.current, Date.now())) fetchForecast(info, null);
    }, [fetchForecast]);

    useEffect(() => {
        if (!active || !map || (!url && !euUrl)) return;
        const g = guard.current;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let stale = false;
        const locate = async () => {
            let token: number | null = null;
            let pickedDir: 'main' | 'eu' | null = null;
            // The forecast is not waited for: the map shows terrain light until it arrives.
            const show = (info: SunResortInfo, t: number) => {
                resortRef.current = info;
                fcAt.current = null;
                fcTried.current = null;
                setResort(info);
                setSlotState(prev => nextSlot(prev, todayAt(info.tz), entered.current));
                entered.current = true;
                setFc({forecast: null, source: 'none', ageMs: 0});
                fetchForecast(info, t);
            };
            try {
                const kept = await openCache(RECENT_CACHE);
                const c = map.getCenter();
                const found = await findSun(c.lat, c.lng, {
                    url, euUrl, kept, saved: savedSunUrls, dirs: dirs.current, blocks: blocks.current,
                    deps: {fetch: (...a) => fetch(...a), cache: await openCache(ASSET_CACHE)},
                });
                if (stale) return;
                if (!found) {
                    g.reset();
                    staleKey.current = null;
                    resortRef.current = null; setResort(null); setBlock(null); setStatus('nodata');
                    return;
                }
                pickedDir = found.dir;
                token = g.start(found.key);
                if (token === null) return;
                const again = staleKey.current === found.key;
                staleKey.current = null;
                if (!again) {
                    setBlock(null);
                    setEdge(null);
                    setStatus(found.block ? 'loading' : 'nosun');
                    show(found.info, token);
                } else if (fcAt.current === null) {
                    // The new token dropped a forecast still on its way.
                    fetchForecast(resortRef.current!, token);
                }
                if (!found.block) return;
                const b = await found.block();
                if (!g.isCurrent(token)) return;
                if (b.stale) {
                    g.release(token);
                    staleKey.current = found.key;
                    if (again) return;
                }
                // A recently seen block may stand in for a resort of another name.
                if (b.info.name !== resortRef.current?.name) show(b.info, token);
                setEdge(null);
                setBlock(b);
                setStatus('ready');
                if (kept && b.gz) {
                    void keepRecent({...b.info, track: b.info.track ?? found.dir === 'main'}, b.gz, kept, Date.now()).catch(() => {});
                }
            } catch {
                // A failure that is not the current load's concerns nobody. Without a token the directory
                // itself failed to load: nothing is current, so there is no data for this area.
                if (token !== null && !g.fail(token)) return;
                if (token === null) { if (stale) return; g.reset(); resortRef.current = null; setResort(null); }
                staleKey.current = null;
                setBlock(null);
                setStatus(token !== null && pickedDir ? failedBlockStatus(pickedDir) : 'nodata');
            }
        };
        const later = () => { clearTimeout(timer); timer = setTimeout(locate, MOVE_DEBOUNCE_MS); };
        locate();
        map.on('moveend', later);
        return () => { stale = true; g.reset(); clearTimeout(timer); map.off('moveend', later); };
    }, [active, map, url, euUrl, fetchForecast]);

    useEffect(() => { if (!active) setEdge(null); }, [active]);

    // Counted now, not when it was loaded: a screen left open, or offline, shows an ageing forecast.
    const ageMs = fc.forecast ? Date.now() - fc.forecast.fetchedAt : 0;
    const expired = ageMs > FORECAST_MAX_AGE_MS;
    const forecast = expired ? null : fc.forecast;

    // At most one recompute per animation frame while the slider is dragged.
    const out = useRef<Uint8Array>();
    useEffect(() => {
        if (!active || !block) { setFeatures(null); return; }
        const id = requestAnimationFrame(() => {
            out.current = sampleStatesAt(block, slot.ymd, slot.minutes, forecast, out.current);
            setFeatures(sunFeatures(block, out.current));
        });
        return () => cancelAnimationFrame(id);
    }, [active, block, slot, forecast]);

    const setSlot = useCallback((ymd: string, minutes: number) => { setSlotState({ymd, minutes}); refreshForecast(); }, [refreshForecast]);
    const now = useCallback(() => { setSlotState(todayAt(resort?.tz ?? 'Europe/Budapest')); refreshForecast(); }, [resort, refreshForecast]);

    return {
        available: !!(manifest.sun || manifest.suneu), resort, block, status: active && (url || euUrl) ? status : 'idle',
        ymd: slot.ymd, minutes: slot.minutes, setSlot, now,
        forecast, source: expired ? 'none' : fc.source, ageMs,
        features, edge, selectEdge: setEdge,
    };
}
