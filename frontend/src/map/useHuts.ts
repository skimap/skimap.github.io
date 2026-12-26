import {useEffect, useState} from 'react'
import type maplibregl from 'maplibre-gl'
import {hutFeatures, HUTS_FROM, loadHuts, NO_HUTS, type Hut, type HutFeatures} from './huts'

/** The places beside the slopes for the map. They are fetched when the map first comes near the zoom that draws
 *  them, so that the first opening does not wait for them; after a failure the next move of the map tries again. */
export function useHuts(map: maplibregl.Map | null, url: string | undefined, shown: boolean): HutFeatures {
    const [huts, setHuts] = useState<HutFeatures>(NO_HUTS)
    useEffect(() => {
        if (!map || !url || !shown) return
        let live = true
        const stop = () => { live = false; map.off('moveend', look) }
        const look = () => {
            if (map.getZoom() < HUTS_FROM - 1) return
            loadHuts(url).then(all => { if (live) { stop(); setHuts(hutFeatures(all)) } }).catch(() => { /* the next move asks again */ })
        }
        map.on('moveend', look)
        look()
        return stop
    }, [map, url, shown])
    return huts
}

/** The places as a list, for the route planner: empty until they are loaded, and where they cannot be. */
export function useHutList(url: string | undefined, wanted: boolean): Hut[] {
    const [huts, setHuts] = useState<Hut[]>([])
    useEffect(() => {
        if (!url || !wanted) return
        let live = true
        loadHuts(url).then(all => { if (live) setHuts(all) }).catch(() => { /* runs and lifts are found without them */ })
        return () => { live = false }
    }, [url, wanted])
    return huts
}
