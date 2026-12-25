import {useCallback, useEffect, useState} from 'react'
import SkiMap from './components/SkiMap'
import {useLang} from './i18n'
import {loadManifestInfo, Manifest} from './map/manifest'
import {offlineManifest, pruneStaleAssets} from './offline/areas'
import {tileStore} from './offline/runtime'
import {reloadWhenSafe} from './offline/update'
import {watchBuild} from './map/newBuild'
import {fetchJson} from './fetchTimeout'

export interface SkiData {
    ski_areas: Record<string, [number, number]>;
}

/** How long the list of ski areas may take before the page offers to try again. */
const DATA_WAIT_MS = 15_000;

type Tiles = { status: 'loading' } | { status: 'error' } | { status: 'ready'; manifest: Manifest };

function App() {
    const [data, setData] = useState<SkiData | null>(null);
    const [dataFailed, setDataFailed] = useState(false);
    const [tiles, setTiles] = useState<Tiles>({status: 'loading'});
    const {t} = useLang();

    const fetchData = useCallback(() => {
        setDataFailed(false);
        fetchJson('/map_data.json', DATA_WAIT_MS)
            .then(d => setData(d as SkiData))
            .catch(err => {
                console.error('Failed to load map data', err);
                setDataFailed(true);
            });
    }, []);
    useEffect(fetchData, [fetchData]);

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
    const shown = tiles.status === 'ready' ? tiles.manifest : null;
    useEffect(() => shown ? watchBuild(shown, () => reloadWhenSafe()) : undefined, [shown]);

    const center = 'h-full w-full flex flex-col gap-3 items-center justify-center px-6 text-center text-[15px]';
    if (tiles.status === 'error' || dataFailed) {
        return (
            <div className={center} role="alert">
                <p className="m-0">{t(tiles.status === 'error' ? 'tiles.error' : 'error')}</p>
                <button onClick={() => { if (tiles.status === 'error') fetchTiles(); if (dataFailed) fetchData(); }}
                        className="min-h-[44px] px-5 rounded-full bg-blue-600 text-white font-semibold border-none cursor-pointer">
                    {t('tiles.retry')}
                </button>
            </div>
        );
    }
    if (!data || tiles.status === 'loading') return <div className={center} role="status">{t('loading')}</div>;

    return (
        <div className="h-full w-full relative">
            <SkiMap skiAreas={data.ski_areas} manifest={tiles.manifest}/>
        </div>
    )
}

export default App
