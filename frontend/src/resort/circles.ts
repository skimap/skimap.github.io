// The circles of the zoomed-out map: one for every recorded ski area. The app itself knows only those of the archive it
// was built with; the map's own list (resorts.json) has all of them, and is loaded when the map shows circles.
// The other European areas (areas.json) have a name there and no circle.
import {useEffect, useMemo, useState} from 'react'
import type maplibregl from 'maplibre-gl'
import {loadEuAreas, type EuArea} from '../map/euAreas'
import {NAMES_END, OTHER_NAMES_FROM, type NamedPlace} from '../map/resortNames'
import {loadResorts, type Resort} from './resorts'

type Areas = Record<string, [number, number]>
/** `id`: the ski area's in OpenSkiData; the archive's own list has none. */
export interface Circle extends NamedPlace { id?: string }
export interface ZoomedMap { getZoom(): number; on(type: 'moveend', f: () => void): unknown; off(type: 'moveend', f: () => void): unknown }

/** Where an area's circle stands, [lat, lon]: on the run that is nearest to all the others. The middle of the area's
 *  box can be an empty mountainside. */
export function circlePoint({runs, box: [w, s, e, n]}: Pick<Resort, 'runs' | 'box'>): [number, number] {
    const at = runs.map(r => r.c)
    if (!at.length) return [(s + n) / 2, (w + e) / 2]
    const narrow = Math.cos((s + n) / 2 * Math.PI / 180)
    const far = (a: [number, number]) => at.reduce((sum, b) => sum + Math.hypot((a[0] - b[0]) * narrow, a[1] - b[1]), 0)
    const [lon, lat] = at.reduce((best, a) => far(a) < far(best) ? a : best)
    return [lat, lon]
}

/** Hands over a list once the map stands at a zoom that shows it (`from` up to `to`). A failed load is tried again when
 *  the map has moved. Returns how to stop. */
function watchZooms<T>(map: ZoomedMap, from: number, to: number, load: () => Promise<T[]>, got: (list: T[]) => void): () => void {
    let done = false
    const stop = () => { done = true; map.off('moveend', look) }
    const look = () => {
        const zoom = map.getZoom()
        if (zoom < from || zoom >= to) return
        load().then(list => {
            if (done || !list.length) return
            stop()
            got(list)
        }).catch(() => { /* what is shown stays */ })
    }
    map.on('moveend', look)
    look()
    return stop
}

/** The recorded areas, once the map is far enough out to show their circles. `url` is resorts.json. */
export const watchRecorded = (map: ZoomedMap, url: string, got: (circles: Circle[]) => void) =>
    watchZooms(map, 0, NAMES_END, () => loadResorts(url), list =>
        got(list.map(r => ({id: r.id, name: r.name, at: circlePoint(r), ...(r.pass ? {pass: r.pass} : {})}))))

/** Every European area, once the map stands where the ones without a circle are named. `url` is areas.json. */
export const watchOthers = (map: ZoomedMap, url: string, got: (areas: EuArea[]) => void) =>
    watchZooms(map, OTHER_NAMES_FROM, NAMES_END, () => loadEuAreas(url), got)

/** The areas that have no circle, but a name to write. A circle of the archive's list has no id, so it is known by its name. */
export function otherAreas(areas: EuArea[], circles: Circle[]): Circle[] {
    const ids = new Set(circles.map(c => c.id)), names = new Set(circles.filter(c => !c.id).map(c => c.name))
    return areas.filter(a => a.name && !ids.has(a.id) && !names.has(a.name)).map(a => ({id: a.id, name: a.name, at: [a.lat, a.lon]}))
}

/** What the zoomed-out map writes: the circles of the recorded areas (the archive's until the list is there), and the
 *  other areas to name. `resorts` and `areas` are the addresses of the two lists. */
export function useCircles(archive: Areas, resorts: string | undefined, areas: string | undefined, map: maplibregl.Map | null): {circles: Circle[]; others: Circle[]} {
    const [recorded, setRecorded] = useState<Circle[] | null>(null)
    const [all, setAll] = useState<EuArea[]>([])
    useEffect(() => map && resorts ? watchRecorded(map, resorts, setRecorded) : undefined, [map, resorts])
    useEffect(() => map && areas ? watchOthers(map, areas, setAll) : undefined, [map, areas])
    const circles = useMemo(() => recorded ?? Object.entries(archive).map(([name, at]) => ({name, at})), [recorded, archive])
    const others = useMemo(() => otherAreas(all, circles), [all, circles])
    return {circles, others}
}
