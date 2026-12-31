import {useEffect, useState} from 'react'
import type maplibregl from 'maplibre-gl'

/** Whether the map has been at this zoom or nearer yet: what only shows from there need not be fetched before,
 *  so that the first opening does not wait for it. */
export function useZoomedTo(map: maplibregl.Map | null, zoom: number): boolean {
    const [near, setNear] = useState(false)
    useEffect(() => {
        if (!map || near) return
        const look = () => { if (map.getZoom() >= zoom) setNear(true) }
        map.on('zoom', look)
        look()
        return () => { map.off('zoom', look) }
    }, [map, zoom, near])
    return near
}
