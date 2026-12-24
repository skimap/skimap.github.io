// The circles of the zoomed-out map: one for every recorded ski area. The app itself knows only those of the archive it
// was built with; the map's own list (resorts.json) has all of them, and is loaded when the map shows circles.
import {useEffect, useState} from 'react'
import type maplibregl from 'maplibre-gl'
import {loadResorts} from './resorts'

type Areas = Record<string, [number, number]>
export interface ZoomedMap { getZoom(): number; on(type: 'moveend', f: () => void): unknown; off(type: 'moveend', f: () => void): unknown }

/** From this zoom on the circles have faded out (see the ski-areas layers in style.ts). */
const NO_CIRCLES = 13

/** Hands over the recorded areas ([lat, lon] by name) once the map is far enough out to show them. A failed load is
 *  tried again when the map has moved. Returns how to stop. */
export function watchRecorded(map: ZoomedMap, url: string, got: (areas: Areas) => void): () => void {
    let done = false
    const stop = () => { done = true; map.off('moveend', look) }
    const look = () => {
        if (map.getZoom() >= NO_CIRCLES) return
        loadResorts(url).then(list => {
            if (done || !list.length) return
            stop()
            const areas: Areas = {}
            for (const {name, slug, box: [w, s, e, n]} of list) areas[name in areas ? `${name} (${slug})` : name] = [(s + n) / 2, (w + e) / 2]
            got(areas)
        }).catch(() => { /* the archive's stay */ })
    }
    map.on('moveend', look)
    look()
    return stop
}

/** The recorded ski areas for the circles: the archive's until the list is there. `url` is resorts.json. */
export function useCircles(archive: Areas, url: string | undefined, map: maplibregl.Map | null): Areas {
    const [recorded, setRecorded] = useState<Areas | null>(null)
    useEffect(() => map && url ? watchRecorded(map, url, setRecorded) : undefined, [map, url])
    return recorded ?? archive
}
