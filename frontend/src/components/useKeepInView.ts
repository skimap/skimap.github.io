import {useEffect, useRef} from 'react'
import type maplibregl from 'maplibre-gl'
import {createKeeper, type KeepMap, type SheetBox} from '../map/keepInView'
import type {LatLon} from '../route/graph'

/** Slides the map just enough to keep the tapped place `at` clear of its open card (see createKeeper).
 *  `topInset`: px the search field and the status line take at the top; `off`: a route is being followed. */
export function useKeepInView(map: maplibregl.Map | null, at: LatLon | null, box: SheetBox | null, {topInset, off}: {topInset: number; off: boolean}): void {
    const keeper = useRef<ReturnType<typeof createKeeper> | null>(null);
    useEffect(() => {
        if (!map) return;
        const k = createKeeper(map as unknown as KeepMap);
        keeper.current = k;
        return () => { keeper.current = null; k.stop(); };
    }, [map]);
    useEffect(() => { keeper.current?.update(at, box, {topInset, off}); }, [map, at, box, topInset, off]);
}
