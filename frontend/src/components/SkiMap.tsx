import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import icon from 'leaflet/dist/images/marker-icon.png';
import iconShadow from 'leaflet/dist/images/marker-shadow.png';
import iconRetina from 'leaflet/dist/images/marker-icon-2x.png';

import {useState, useEffect} from 'react'
import {MapContainer, TileLayer, useMap, useMapEvents, Marker, Popup} from 'react-leaflet'
import MarkerClusterGroup from 'react-leaflet-cluster'
import {SkiData} from '../App'
import SkiAreaSelector from './SkiAreaSelector'
import InfoModal from './InfoModal'
import {basemapFor} from '../basemap'
import Legend from './Legend'
import {LayerId} from '../legend'
import TrackLayer from './TrackLayer'
import {useLang} from '../i18n'

// Fix for default marker icons in React Leaflet
delete (L.Icon.Default.prototype as any)._getIconUrl;

L.Icon.Default.mergeOptions({
    iconRetinaUrl: iconRetina,
    iconUrl: icon,
    shadowUrl: iconShadow,
});

interface SkiMapProps {
    data: SkiData;
}

function FlyToLocation({target}: { target: [number, number] | null }) {
    const map = useMap();
    useEffect(() => {
        if (target) {
            map.flyTo(target, 13, {animate: true, duration: 1.5});
        }
    }, [target, map]);
    return null;
}

// Shareable view in the address: #zoom/lat/lon, plus /heat for the heat map.
interface HashView { zoom: number; center: [number, number]; layer?: LayerId }

function parseHash(): HashView | null {
    const m = window.location.hash.match(/^#(\d{1,2})\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)(?:\/(piste|heat))?$/);
    if (!m) return null;
    const [zoom, lat, lon] = [+m[1], +m[2], +m[3]];
    if (zoom > 19 || Math.abs(lat) > 85 || Math.abs(lon) > 180) return null;
    return {zoom, center: [lat, lon], layer: m[4] as LayerId | undefined};
}

function hashFor(map: L.Map, layer: LayerId) {
    const c = map.getCenter(), p = map.getZoom() >= 12 ? 5 : 3;
    return `#${map.getZoom()}/${c.lat.toFixed(p)}/${c.lng.toFixed(p)}${layer === 'heat' ? '/heat' : ''}`;
}

function HashSync({layer, onLayer}: { layer: LayerId; onLayer: (l: LayerId) => void }) {
    const map = useMapEvents({
        moveend: () => window.history.replaceState(null, '', hashFor(map, layer)),
    });
    useEffect(() => {
        if (window.location.hash) window.history.replaceState(null, '', hashFor(map, layer));
    }, [map, layer]);
    useEffect(() => {
        // A link pasted into the same tab.
        const onHash = () => {
            const v = parseHash();
            if (!v) return;
            map.setView(v.center, v.zoom);
            if (v.layer) onLayer(v.layer);
        };
        window.addEventListener('hashchange', onHash);
        return () => window.removeEventListener('hashchange', onHash);
    }, [map, onLayer]);
    return null;
}

const controlButton = "bg-white hover:bg-gray-100 w-[38px] h-[38px] flex items-center justify-center cursor-pointer border-none rounded-md";

function ShareControl({map, layer}: { map: L.Map | null; layer: LayerId }) {
    const {t} = useLang();
    const [done, setDone] = useState(false);
    const share = async () => {
        if (!map) return;
        const url = window.location.href.split('#')[0] + hashFor(map, layer);
        window.history.replaceState(null, '', hashFor(map, layer));
        try {
            if (navigator.share && window.matchMedia('(pointer: coarse)').matches) await navigator.share({url});
            else { await navigator.clipboard.writeText(url); setDone(true); setTimeout(() => setDone(false), 1800); }
        } catch { /* cancelled or not allowed: the address bar already shows the link */ }
    };
    return (
        <div className="leaflet-control leaflet-bar pointer-events-auto m-0 shadow-md relative">
            <button onClick={share} className={controlButton} title={t('share')} aria-label={t('share')}>
                <svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" strokeWidth="2" fill="none"
                     strokeLinecap="round" strokeLinejoin="round" className="text-gray-700">
                    <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path>
                    <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path>
                </svg>
            </button>
            {done && <span role="status" className="absolute right-0 top-[44px] whitespace-nowrap rounded bg-gray-800 text-white text-xs px-2 py-1">{t('share.done')}</span>}
        </div>
    );
}

function LangControl() {
    const {lang, setLang, t} = useLang();
    return (
        <div className="leaflet-control leaflet-bar pointer-events-auto m-0 shadow-md">
            <button onClick={() => setLang(lang === 'hu' ? 'en' : 'hu')} className={controlButton + ' text-xs font-bold text-gray-700'}
                    title={t('lang.switch')} aria-label={t('lang.switch')} lang={lang === 'hu' ? 'en' : 'hu'}>
                {lang === 'hu' ? 'EN' : 'HU'}
            </button>
        </div>
    );
}

function LocateControl({ map }: { map: L.Map | null }) {
    const {t} = useLang();
    const handleLocate = () => {
        if (map) {
            map.locate({setView: true, maxZoom: 16});
        }
    };

    return (
        <div className="leaflet-control leaflet-bar pointer-events-auto m-0 shadow-md">
            <button
                onClick={handleLocate}
                className="bg-white hover:bg-gray-100 w-[38px] h-[38px] flex items-center justify-center cursor-pointer border-none rounded-md"
                title={t('locate')}
                aria-label={t('locate')}
            >
                <svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" strokeWidth="2" fill="none"
                     strokeLinecap="round" strokeLinejoin="round" className="text-gray-700">
                    <circle cx="12" cy="12" r="3"></circle>
                    <path d="M12 2L12 5M12 19L12 22M2 12L5 12M19 12L22 12"></path>
                </svg>
            </button>
        </div>
    );
}

function InfoControl({ onClick }: { onClick: () => void }) {
    const {t} = useLang();
    return (
        <div className="leaflet-control leaflet-bar pointer-events-auto m-0 shadow-md">
            <button
                onClick={onClick}
                className="bg-white hover:bg-gray-100 w-[38px] h-[38px] flex items-center justify-center cursor-pointer border-none rounded-md"
                title={t('about')}
                aria-label={t('about')}
            >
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

const initialView = parseHash();

export default function SkiMap({data}: SkiMapProps) {
    const [layer, setLayerState] = useState<LayerId>(() => initialView?.layer ?? loadLayer());
    const setLayer = (l: LayerId) => {
        setLayerState(l);
        try { localStorage.setItem(LAYER_STORAGE_KEY, l); } catch { /* private mode */ }
    };
    const layers = data.layers ?? {piste: {url: data.tile_url, maxNativeZoom: 19}};
    const activeLayer = layer === 'heat' && layers.heat ? 'heat' : 'piste';
    const tracks = activeLayer === 'heat' ? layers.heat! : layers.piste;
    const basemap = basemapFor(activeLayer === 'heat' ? 'dark' : 'light');
    const [target, setTarget] = useState<[number, number] | null>(null);
    const [map, setMap] = useState<L.Map | null>(null);
    const [isInfoOpen, setIsInfoOpen] = useState(false);

    return (
        <div className="relative w-full h-full">
            <InfoModal isOpen={isInfoOpen} onClose={() => setIsInfoOpen(false)} />
            
            <MapContainer
                center={initialView?.center ?? [47.85, 16.01]}
                zoom={initialView?.zoom ?? 6}
                scrollWheelZoom={true}
                className="w-full h-full z-0"
                preferCanvas={true}
                ref={setMap}
            >
                <TileLayer
                    key={`base-${activeLayer}`}
                    attribution={basemap.attribution}
                    url={basemap.url}
                    maxNativeZoom={basemap.maxNativeZoom}
                />

                <TrackLayer
                    key={`tracks-${activeLayer}`}
                    url={tracks.url}
                    maxNativeZoom={tracks.maxNativeZoom}
                    opacity={activeLayer === 'heat' ? 1 : 0.95}
                />

                <MarkerClusterGroup chunkedLoading>
                    {Object.entries(data.ski_areas).map(([name, coords]) => (
                        <Marker 
                            key={name} 
                            position={coords}
                            eventHandlers={{
                                click: () => {
                                    setTarget(coords);
                                },
                            }}
                        >
                            <Popup>{name}</Popup>
                        </Marker>
                    ))}
                </MarkerClusterGroup>

                <FlyToLocation target={target}/>
                <HashSync layer={activeLayer} onLayer={setLayer}/>
            </MapContainer>

            <Legend layer={activeLayer} onLayerChange={setLayer} hasHeat={!!layers.heat}/>

            {/* Overlay Controls */}
            <div className="absolute top-2 right-2 left-14 sm:left-auto z-[1000] flex flex-row items-center justify-end gap-2">
                <div className="flex-1 min-w-0 sm:flex-none sm:w-[300px]">
                    <SkiAreaSelector
                        areas={data.ski_areas}
                        onSelect={(coords) => setTarget(coords)}
                    />
                </div>
                <LocateControl map={map} />
                <ShareControl map={map} layer={activeLayer} />
                <LangControl />
                <InfoControl onClick={() => setIsInfoOpen(true)} />
            </div>
        </div>
    )
}