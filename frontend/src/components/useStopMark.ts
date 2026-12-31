import {useEffect} from 'react'
import maplibregl from 'maplibre-gl'
import {useLang} from '../i18n'
import type {LatLon} from '../route/graph'
import {covered} from '../ui/freeMap'

/** Room between the mark and what covers the map. */
const EDGE = 40
/** Below the search row. */
const TOP = 90
const MOVE_MS = 300

/** Where the map's middle has to be moved from, in px, for the mark to come to the middle of the map's free part; null when the
 *  mark is seen there already. `card`: the day's card, across the lower part of a phone or on the right of a wide screen. */
export function markOffset(p: {x: number; y: number}, view: {w: number; h: number}, card: {left: number; top: number; width: number} | null, top: number): [number, number] | null {
    const across = card !== null && card.width >= view.w
    const right = card && !across ? card.left : view.w, bottom = across ? card.top : view.h
    const first = Math.max(TOP, top + EDGE)
    if (p.x >= EDGE && p.x <= right - EDGE && p.y >= first && p.y <= bottom - EDGE) return null
    return [right / 2 - view.w / 2, (Math.min(first, bottom) + bottom) / 2 - view.h / 2]
}

/** A ring around the place of the stop chosen on the day's card. It is an element over the map, not a part of it, and so
 *  never gets into the day's picture. */
export function useStopMark(map: maplibregl.Map | null, at: LatLon | null): void {
    const {t} = useLang()
    const name = t('day.stops.mark')
    const [lat, lon] = at ?? []
    useEffect(() => {
        if (!map || lat === undefined || lon === undefined) return
        const el = document.createElement('div')
        el.className = 'stop-mark'
        el.dataset.testid = 'stop-mark'
        el.append(document.createElement('span'))
        const marker = new maplibregl.Marker({element: el}).setLngLat([lon, lat]).addTo(map)
        el.setAttribute('role', 'img')
        el.setAttribute('aria-label', name)
        const box = document.querySelector('[data-testid="shown-day"]')?.closest('section')?.getBoundingClientRect() ?? null
        const {clientWidth: w, clientHeight: h} = map.getContainer()
        const offset = markOffset(map.project([lon, lat]), {w, h}, box, covered().top)
        if (offset) map.easeTo({center: [lon, lat], offset, duration: MOVE_MS})
        return () => { marker.remove() }
    }, [map, lat, lon, name])
}
