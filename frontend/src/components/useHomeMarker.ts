import {useEffect, useRef} from 'react'
import maplibregl from 'maplibre-gl'
import {useLang} from '../i18n'
import {fitOptions} from '../map/bearing'
import {setRoute} from '../map/routeLayer'
import type {LatLon, RouteResult} from '../route/graph'
import type {WayHome} from '../route/home'
import {routeBounds} from './RouteSheet'

/** A small house on the map where the person is staying; a tap opens the way home. */
export function useHomeMarker(map: maplibregl.Map | null, at: LatLon | null, onTap: () => void) {
    const {t} = useLang(), tap = useRef(onTap)
    tap.current = onTap
    const name = t('home.marker'), [lat, lon] = at ?? [null, null]
    useEffect(() => {
        if (!map || lat === null || lon === null) return
        const el = document.createElement('div')
        el.className = 'home-mark'
        el.dataset.testid = 'home-mark'
        el.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11 12 4l9 7M5.5 9.5V20h13V9.5M10 20v-6h4v6"/></svg>'
        el.addEventListener('click', e => { e.stopPropagation(); tap.current() })
        const marker = new maplibregl.Marker({element: el}).setLngLat([lon, lat]).addTo(map)
        el.setAttribute('aria-label', name) // after MapLibre's own
        return () => { marker.remove() }
    }, [map, lat, lon, name])
}

/** The way home on the map, above its sheet. The map moves for it once. */
export function useHomeWay(map: maplibregl.Map | null, way: WayHome | null, padding: (w: number, h: number) => maplibregl.PaddingOptions) {
    const pad = useRef(padding)
    pad.current = padding
    const fitted = useRef(false)
    // Walking on changes the way every few seconds: the line follows, the map stays.
    useEffect(() => {
        if (!map) return
        if (!way) {
            if (fitted.current) try { setRoute(map, null) } catch { /* gone with the style */ }
            fitted.current = false
            return
        }
        const line: RouteResult = {ok: true, steps: way.steps, total: way.secs, lifts: way.lifts.length, steepest: null, steepestEst: false}
        const draw = () => { try { setRoute(map, line) } catch { /* style not ready: styledata comes */ } }
        const again = () => { if (!map.getSource('route')) draw() }
        draw()
        map.on('styledata', again)
        const box = fitted.current ? null : routeBounds(way.steps)
        fitted.current = true
        if (box) {
            const {clientWidth: w, clientHeight: h} = map.getContainer()
            map.fitBounds(box, fitOptions(map, {padding: pad.current(w, h), maxZoom: 15, duration: 600}))
        }
        return () => { map.off('styledata', again) }
    }, [map, way])
}
