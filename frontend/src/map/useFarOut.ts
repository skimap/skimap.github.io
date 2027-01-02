import {useEffect, useState} from 'react'
import type maplibregl from 'maplibre-gl'
import {PICK_FROM} from './routeTap'

/** Whether the map is zoomed out too far for a point of a route, while one is asked for (`on`). */
export function useFarOut(map: Pick<maplibregl.Map, 'getZoom' | 'on' | 'off'> | null, on: boolean): boolean {
    const [far, setFar] = useState(false)
    useEffect(() => {
        if (!map || !on) return
        const look = () => setFar(map.getZoom() < PICK_FROM)
        map.on('zoom', look)
        look()
        return () => { map.off('zoom', look) }
    }, [map, on])
    return on && far
}
