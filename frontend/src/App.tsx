import {useCallback, useEffect, useState} from 'react'
import SkiMap from './components/SkiMap'
import {useLang} from './i18n'
import {loadManifestInfo, Manifest} from './map/manifest'
import {offlineManifest, pruneStaleAssets} from './offline/areas'
import {tileStore} from './offline/runtime'

export interface SkiData {
    ski_areas: Record<string, [number, number]>;
}

type Tiles = { status: 'loading' } | { status: 'error' } | { status: 'ready'; manifest: Manifest };

function App() {
    const [data, setData] = useState<SkiData | null>(null);
    const [loading, setLoading] = useState(true);
    const [tiles, setTiles] = useState<Tiles>({status: 'loading'});
    const {t} = useLang();

    useEffect(() => {
        fetch('/map_data.json')
            .then(res => res.json())
            .then(d => setData(d))
            .catch(err => console.error('Failed to load map data', err))
            .finally(() => setLoading(false));
    }, []);

    const fetchTiles = useCallback(() => {
        setTiles({status: 'loading'});
        loadManifestInfo()
            .then(async ({manifest, fromKept}) => {
                if (!fromKept) return manifest;
                // Offline start: use the newest saved area's build, so its tiles and the json cards match.
                const store = await tileStore;
                return offlineManifest(manifest, store ? await store.listAreas().catch(() => []) : []);
            })
            .then(async manifest => {
                setTiles({status: 'ready', manifest});
                const store = await tileStore;
                await pruneStaleAssets(manifest, store ? await store.listAreas().catch(() => []) : []);
            })
            .catch(err => {
                console.warn('Tiles unavailable', err);
                setTiles({status: 'error'});
            });
    }, []);
    useEffect(fetchTiles, [fetchTiles]);

    const center = 'h-full w-full flex flex-col gap-3 items-center justify-center px-6 text-center text-[15px]';
    if (tiles.status === 'error') {
        return (
            <div className={center} role="alert">
                <p className="m-0">{t('tiles.error')}</p>
                <button onClick={fetchTiles}
                        className="min-h-[44px] px-5 rounded-full bg-blue-600 text-white font-semibold border-none cursor-pointer">
                    {t('tiles.retry')}
                </button>
            </div>
        );
    }
    if (loading || tiles.status === 'loading') return <div className={center}>{t('loading')}</div>;
    if (!data) return <div className={center}>{t('error')}</div>;

    return (
        <div className="h-full w-full relative">
            <SkiMap skiAreas={data.ski_areas} manifest={tiles.manifest}/>
        </div>
    )
}

export default App
