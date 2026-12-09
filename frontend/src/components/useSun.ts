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
import {nowSlot} from '../sun/clock'
import {createLoadGuard} from './loadGuard'
import {FORECAST_REUSE_MS, loadForecast, type Forecast, type ForecastSource} from '../sun/forecast'
import {loadSunBlock, loadSunDirectory, pickResort, type SunBlock, type SunDeps, type SunDirectory, type SunResortInfo} from '../sun/format'
import {sampleStatesAt} from '../sun/strip'

export interface SunModel {
    /** The manifest has sun data. */
    available: boolean;
    resort: SunResortInfo | null;
    block: SunBlock | null;
    status: 'idle' | 'loading' | 'ready' | 'nodata';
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

async function defaultDeps(): Promise<SunDeps> {
    let cache: SunDeps['cache'];
    try { cache = typeof caches !== 'undefined' ? await caches.open(ASSET_CACHE) : undefined; } catch { cache = undefined; }
    return {fetch: (...args) => fetch(...args), cache};
}

function storage() {
    try { return window.localStorage; } catch { return undefined; }
}

const todayAt = (tz: string) => nowSlot(new Date(), tz);

export function useSun(p: {manifest: Manifest; map: maplibregl.Map | null; active: boolean}): SunModel {
    const {manifest, map, active} = p;
    const url = manifest.sun ? tileUrl(manifest, 'sun') : null;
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
    // When the forecast on screen was fetched (ms), and whether a refresh is under way.
    const fcAt = useRef<number | null>(null);
    const fcBusy = useRef(false);
    const fcTried = useRef<number | null>(null);

    // loadForecast keeps its own copy in storage; asking again only goes to the network once that is old.
    const fetchForecast = useCallback((info: SunResortInfo, token: number | null) => {
        fcBusy.current = true;
        fcTried.current = Date.now();
        loadForecast(info, {fetch: (...a) => fetch(...a), storage: storage(), now: Date.now})
            .then(f => {
                if (token !== null && !guard.current.isCurrent(token)) return;
                if (token === null && resortRef.current?.name !== info.name) return;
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
        if (!active || !map || !url) return;
        const g = guard.current;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let stale = false;
        const locate = async () => {
            let token: number | null = null;
            try {
                const deps = await defaultDeps();
                const c = map.getCenter();
                const dir = await memoize(dirs.current, url, () => loadSunDirectory(url, deps));
                const info = pickResort(dir, c.lat, c.lng);
                if (!info) {
                    g.reset();
                    resortRef.current = null; setResort(null); setBlock(null); setStatus('nodata');
                    return;
                }
                const key = `${url}#${info.name}`;
                token = g.start(key);
                if (token === null) return;
                resortRef.current = info;
                fcAt.current = null;
                fcTried.current = null;
                setResort(info);
                setBlock(null);
                setEdge(null);
                setStatus('loading');
                setSlotState(todayAt(info.tz));
                setFc({forecast: null, source: 'none', ageMs: 0});
                // The forecast is not waited for: the map shows terrain light until it arrives.
                fetchForecast(info, token);
                const b = await memoize(blocks.current, key, async () => {
                    try { return await loadSunBlock(url, dir, info.name, deps); } catch (err) {
                        // Offline, the manifest in use may be a newer build than the one this area was saved with.
                        const saved = await (await tileStore)?.listAreas().catch(() => []) ?? [];
                        const others = saved.flatMap(r => (r.manifest.sun ? [tileUrl(r.manifest, 'sun')] : []));
                        if (!others.length) throw err;
                        return loadSunBlock(url, dir, info.name, deps, others);
                    }
                });
                if (!g.isCurrent(token)) return;
                setBlock(b);
                setStatus('ready');
            } catch {
                // A failure that is not the current load's concerns nobody. Without a token the directory
                // itself failed to load: nothing is current, so there is no data for this area.
                if (token !== null && !g.fail(token)) return;
                if (token === null) { if (stale) return; g.reset(); resortRef.current = null; setResort(null); }
                setBlock(null);
                setStatus('nodata');
            }
        };
        const later = () => { clearTimeout(timer); timer = setTimeout(locate, MOVE_DEBOUNCE_MS); };
        locate();
        map.on('moveend', later);
        return () => { stale = true; g.reset(); clearTimeout(timer); map.off('moveend', later); };
    }, [active, map, url, fetchForecast]);

    useEffect(() => { if (!active) setEdge(null); }, [active]);

    // At most one recompute per animation frame while the slider is dragged.
    const out = useRef<Uint8Array>();
    useEffect(() => {
        if (!active || !block) { setFeatures(null); return; }
        const id = requestAnimationFrame(() => {
            out.current = sampleStatesAt(block, slot.ymd, slot.minutes, fc.forecast, out.current);
            setFeatures(sunFeatures(block, out.current));
        });
        return () => cancelAnimationFrame(id);
    }, [active, block, slot, fc.forecast]);

    const setSlot = useCallback((ymd: string, minutes: number) => { setSlotState({ymd, minutes}); refreshForecast(); }, [refreshForecast]);
    const now = useCallback(() => { setSlotState(todayAt(resort?.tz ?? 'Europe/Budapest')); refreshForecast(); }, [resort, refreshForecast]);

    return {
        available: !!manifest.sun, resort, block, status: active && url ? status : 'idle',
        ymd: slot.ymd, minutes: slot.minutes, setSlot, now,
        forecast: fc.forecast, source: fc.source, ageMs: fc.ageMs,
        features, edge, selectEdge: setEdge,
    };
}
