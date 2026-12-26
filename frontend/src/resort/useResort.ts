import {useCallback, useEffect, useRef, useState} from 'react'
import type maplibregl from 'maplibre-gl'
import {fitOptions} from '../map/bearing'
import type {LatLon} from '../route/graph'
import {loadPlace} from './places'
import {inSight, loadResorts, resortBy, type Resort, type ResortRun} from './resorts'

const RUN_ZOOM = 14.5

/** Room for the sheet: the lower half of a phone, the card at the right of a laptop. */
export function fitPadding(w: number, h: number, wide: boolean) {
    return wide ? {top: 80, bottom: 40, left: 40, right: 420} : {top: 130, bottom: Math.round(h / 2) + 20, left: Math.min(24, w / 10), right: Math.min(24, w / 10)}
}

/** The ski area the map shows, once one was picked: it stays until the map leaves it. `url` is resorts.json; without
 *  it there are no pages. `areasUrl` is areas.json, which knows the areas that nobody has recorded. `open`: its page is on the screen (or just under another card). */
export function useResort({map, url, areasUrl, wide, open, onOpen, onUnknown}: {
    map: maplibregl.Map | null; url: string | undefined; areasUrl?: string; wide: boolean; open: boolean;
    onOpen: () => void; onUnknown: () => void;
}) {
    const [resort, setResort] = useState<Resort | null>(null)
    const asked = useRef(0)

    /** A ski area was picked in the search: its page is offered if it has one. */
    const pick = useCallback((by: {id?: string; name: string; at: LatLon}) => {
        const n = ++asked.current
        setResort(null)
        if (!url) return
        loadResorts(url).then(async list => {
            const {id} = by
            // one that nobody has recorded can lie inside a recorded one: its own page goes first
            const own = id && areasUrl && !list.some(r => r.id === id) ? await loadPlace(areasUrl, {id}).catch(() => null) : null
            if (asked.current === n) setResort(own ?? resortBy(list, by))
        }).catch(() => { /* no page is offered */ })
    }, [url, areasUrl])

    /** Opens the page at an address: the map shows the whole area. */
    const openSlug = useCallback((slug: string) => {
        const n = ++asked.current
        if (!url) { onUnknown(); return }
        loadResorts(url).then(async list => {
            const found = resortBy(list, {slug}) ?? (areasUrl ? await loadPlace(areasUrl, {slug}) : null)
            if (asked.current !== n) return
            if (!found) { onUnknown(); return }
            setResort(found)
            onOpen()
            if (!map) return
            const {clientWidth: w, clientHeight: h} = map.getContainer()
            const [west, south, east, north] = found.box
            map.fitBounds([[west, south], [east, north]], fitOptions(map, {padding: fitPadding(w, h, wide), maxZoom: RUN_ZOOM}))
        }).catch(() => { if (asked.current === n) onUnknown() })
    }, [url, areasUrl, map, wide, onOpen, onUnknown])

    /** Flies to a run, beside the card that opens. A moment later: the map must not slide for the card as after a tap. */
    const flyToRun = useCallback((run: ResortRun) => {
        if (!map) return
        const h = map.getContainer().clientHeight
        window.setTimeout(() => map.flyTo({center: run.c, zoom: RUN_ZOOM, offset: wide ? [-190, 0] : [0, -Math.round(h * 0.2)]}), 0)
    }, [map, wide])

    useEffect(() => {
        if (!map || !resort || open) return
        const check = () => {
            const b = map.getBounds()
            if (!inSight(resort.box, [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()])) setResort(null)
        }
        map.on('moveend', check)
        return () => { map.off('moveend', check) }
    }, [map, resort, open])

    return {resort, pick, openSlug, flyToRun}
}
