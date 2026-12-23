// Loads what the Sun map mode draws: the resort under the map centre, its sun block, the forecast,
// and the light state of every sample at the chosen time.
import {useCallback, useEffect, useRef, useState} from 'react'
import type maplibregl from 'maplibre-gl'
import type {FeatureCollection} from 'geojson'
import type {Manifest} from '../map/manifest'
import {tileUrl} from '../map/manifest'
import {ASSET_CACHE, savedSunUrls} from '../offline/areas'
import {tileStore} from '../offline/runtime'
import {sunFeatures} from '../map/sunLayer'
import {nowSlot, type Slot} from '../sun/clock'
import {createLoadGuard} from './loadGuard'
import {FORECAST_MAX_AGE_MS, FORECAST_REUSE_MS, loadForecast, type Forecast, type ForecastSource} from '../sun/forecast'
import {findSun} from '../sun/findSun'
import type {SunBlock, SunDirectory, SunResortInfo} from '../sun/format'
import {sampleStatesAt} from '../sun/strip'
import {keepRecent, RECENT_CACHE} from '../sun/recent'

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

async function openCache(name: string): Promise<Cache | undefined> {
    try { return typeof caches !== 'undefined' ? await caches.open(name) : undefined; } catch { return undefined; }
}

async function savedSuns() {
    return savedSunUrls(await (await tileStore)?.listAreas().catch(() => []) ?? []);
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
    // The key whose block on screen is stale: asked again, without blanking the map while the key stays the same.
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
                    url, euUrl, kept, saved: savedSuns, dirs: dirs.current, blocks: blocks.current,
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
                    // Another area's block can come under the same key: the one at the centre now.
                    if (again && b.info.name === resortRef.current?.name) return;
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
        return () => { stale = true; staleKey.current = null; g.reset(); clearTimeout(timer); map.off('moveend', later); };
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
