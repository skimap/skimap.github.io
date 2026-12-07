import {useCallback, useEffect, useMemo, useState} from 'react'
import type maplibregl from 'maplibre-gl'
import SkiAreaSelector from './SkiAreaSelector'
import InfoModal from './InfoModal'
import Legend from './Legend'
import MapView, {AREA_ZOOM, HASH_ZOOM_OFFSET, writeHash} from './MapView'
import DescentSheet from './DescentSheet'
import SegmentSheet from './SegmentSheet'
import LocateControl from './LocateControl'
import OfflineControl from './OfflineControl'
import OfflineChip from './OfflineChip'
import OfflineSheet from './OfflineSheet'
import RouteControl from './RouteControl'
import RouteSheet, {type Which} from './RouteSheet'
import {controlBox, controlButton} from './controls'
import {LayerId} from '../legend'
import {useLang} from '../i18n'
import {hashFor, parseHash} from '../map/hash'
import {Manifest, tileUrl} from '../map/manifest'
import {loadSegmentStats, tiltArrow} from '../map/segments'
import type {LatLon} from '../route/graph'

interface SkiMapProps {
    skiAreas: Record<string, [number, number]>;
    manifest: Manifest;
}


function ShareControl({map, layer}: { map: maplibregl.Map | null; layer: LayerId }) {
    const {t} = useLang();
    const [done, setDone] = useState(false);
    const share = async () => {
        if (!map) return;
        writeHash(map, layer);
        const c = map.getCenter();
        const url = window.location.href.split('#')[0] + hashFor(map.getZoom() + HASH_ZOOM_OFFSET, c.lat, c.lng, layer);
        try {
            if (navigator.share && window.matchMedia('(pointer: coarse)').matches) await navigator.share({url});
            else { await navigator.clipboard.writeText(url); setDone(true); setTimeout(() => setDone(false), 1800); }
        } catch { /* cancelled or not allowed: the address bar already shows the link */ }
    };
    return (
        <div className={controlBox}>
            <button onClick={share} className={controlButton} title={t('share')} aria-label={t('share')}>
                <svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" strokeWidth="2" fill="none"
                     strokeLinecap="round" strokeLinejoin="round" className="text-gray-700">
                    <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path>
                    <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path>
                </svg>
            </button>
            {done && <span role="status" className="absolute right-0 top-[50px] whitespace-nowrap rounded bg-gray-800 text-white text-[13px] px-2 py-1">{t('share.done')}</span>}
        </div>
    );
}

function LangControl() {
    const {lang, setLang, t} = useLang();
    return (
        <div className={controlBox}>
            <button onClick={() => setLang(lang === 'hu' ? 'en' : 'hu')} className={controlButton + ' text-[13px] font-bold text-gray-700'}
                    title={t('lang.switch')} aria-label={t('lang.switch')} lang={lang === 'hu' ? 'en' : 'hu'}>
                {lang === 'hu' ? 'EN' : 'HU'}
            </button>
        </div>
    );
}

function InfoControl({onClick}: { onClick: () => void }) {
    const {t} = useLang();
    return (
        <div className={controlBox}>
            <button onClick={onClick} className={controlButton} title={t('about')} aria-label={t('about')}>
                <svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" strokeWidth="2" fill="none"
                     strokeLinecap="round" strokeLinejoin="round" className="text-blue-600">
                    <circle cx="12" cy="12" r="10"></circle>
                    <line x1="12" y1="16" x2="12" y2="12"></line>
                    <line x1="12" y1="8" x2="12.01" y2="8"></line>
                </svg>
            </button>
        </div>
    );
}

const LAYER_STORAGE_KEY = 'skimap.layer';

function loadLayer(): LayerId {
    try {
        return localStorage.getItem(LAYER_STORAGE_KEY) === 'heat' ? 'heat' : 'piste';
    } catch {
        return 'piste';
    }
}

export default function SkiMap({skiAreas, manifest}: SkiMapProps) {
    const {lang} = useLang();
    const [layer, setLayerState] = useState<LayerId>(() => parseHash(window.location.hash)?.layer ?? loadLayer());
    const setLayer = useCallback((l: LayerId) => {
        setLayerState(l);
        if (l !== 'piste') { setSelected(null); setSegment(null); }
        try { localStorage.setItem(LAYER_STORAGE_KEY, l); } catch { /* private mode */ }
    }, []);
    const activeLayer: LayerId = layer === 'heat' && manifest.heat ? 'heat' : 'piste';
    const [map, setMap] = useState<maplibregl.Map | null>(null);
    const [selected, setSelected] = useState<number | null>(null);
    const [isInfoOpen, setIsInfoOpen] = useState(false);
    const [offlineOpen, setOfflineOpen] = useState(false);
    const openOffline = useCallback(() => setOfflineOpen(true), []);
    const closeOffline = useCallback(() => setOfflineOpen(false), []);
    const [routeOpen, setRouteOpen] = useState(false);
    const [picking, setPicking] = useState<Which | null>(null);
    const [picked, setPicked] = useState<{ which: Which; at: LatLon } | null>(null);
    const openRoute = useCallback(() => { setRouteOpen(true); setSelected(null); setSegment(null); }, []);
    const closeRoute = useCallback(() => setRouteOpen(false), []);
    const onPick = useCallback((at: LatLon) => {
        if (picking) setPicked({which: picking, at});
        setPicking(null);
    }, [picking]);
    const [segment, setSegment] = useState<string | null>(null);
    const [fall, setFall] = useState<{ c: [number, number]; fall: number } | null>(null);
    const closeSheet = useCallback(() => setSelected(null), []);
    const closeSegment = useCallback(() => setSegment(null), []);
    // A descent and a segment are never selected together.
    const selectDescent = useCallback((id: number | null) => { setSelected(id); if (id !== null) setSegment(null); }, []);
    const selectSegment = useCallback((id: string | null) => { setSegment(id); if (id !== null) setSelected(null); }, []);
    const arrow = useMemo(() => fall ? tiltArrow(fall.c, fall.fall) : null, [fall]);

    useEffect(() => {
        setFall(null);
        if (segment === null || !manifest.segstats) return;
        let stale = false;
        loadSegmentStats(tileUrl(manifest, 'segstats')).then(all => {
            const s = all[segment];
            if (!stale && s && s.fall !== null) setFall({c: s.c, fall: s.fall});
        }).catch(() => { /* no arrow without stats */ });
        return () => { stale = true; };
    }, [segment, manifest]);

    return (
        <div className="relative w-full h-full overflow-hidden">
            <InfoModal isOpen={isInfoOpen} onClose={() => setIsInfoOpen(false)}/>

            <MapView manifest={manifest} skiAreas={skiAreas} layer={activeLayer} lang={lang} selected={selected}
                     segment={segment} arrow={arrow} picking={picking !== null} onPick={onPick} onMap={setMap} onDescent={selectDescent} onSegment={selectSegment} onLayer={setLayer}/>

            <Legend layer={activeLayer} onLayerChange={setLayer} hasHeat={!!manifest.heat} hasSurface={!!manifest.segments}
                    covered={selected !== null || segment !== null}/>

            <div data-testid="top-bar" className="absolute top-2 right-2 left-2 sm:left-auto z-[1000] flex flex-col sm:flex-row sm:items-center sm:justify-end gap-2">
                <div className="w-full sm:flex-none sm:w-[300px]">
                    <SkiAreaSelector areas={skiAreas}
                                     onSelect={([lat, lon]) => map?.flyTo({center: [lon, lat], zoom: AREA_ZOOM})}/>
                </div>
                <div className="flex flex-row items-center justify-end gap-2">
                    <LocateControl map={map}/>
                    {manifest.routes && <RouteControl onClick={openRoute}/>}
                    <OfflineControl onClick={openOffline}/>
                    <ShareControl map={map} layer={activeLayer}/>
                    <LangControl/>
                    <InfoControl onClick={() => setIsInfoOpen(true)}/>
                </div>
            </div>

            <OfflineChip onClick={openOffline}/>
            <OfflineSheet map={map} manifest={manifest} open={offlineOpen} onClose={closeOffline}/>
            {manifest.routes && <RouteSheet map={map} manifest={manifest} open={routeOpen} onClose={closeRoute}
                                           picking={picking} onPicking={setPicking} picked={picked}/>}
            <DescentSheet statsUrl={tileUrl(manifest, 'descents')} id={selected} onClose={closeSheet}/>
            {manifest.segstats && <SegmentSheet statsUrl={tileUrl(manifest, 'segstats')} id={segment} onClose={closeSegment}/>}
        </div>
    )
}
