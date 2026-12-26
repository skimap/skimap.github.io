import {useCallback, useEffect, useRef, useState} from 'react'
import type maplibregl from 'maplibre-gl'
import {fitOptions} from '../map/bearing'
import type {LatLon} from '../route/graph'
import {inSight, loadResorts, resortBy, type Resort, type ResortRun} from './resorts'
import {type Candidate, candidates, FAR_ZOOM, isAt, type MapPlace, pointsOf, zoomedInto} from './zoomedIn'

const RUN_ZOOM = 14.5
/** The map stands still this long before the area is looked for: between two pinches nothing blinks. */
export const SETTLE_MS = 300

/** Room for the sheet: the lower half of a phone, the card at the right of a laptop. */
export function fitPadding(w: number, h: number, wide: boolean) {
    return wide ? {top: 80, bottom: 40, left: 40, right: 420} : {top: 130, bottom: Math.round(h / 2) + 20, left: Math.min(24, w / 10), right: Math.min(24, w / 10)}
}

/** `offered`: nobody asked for it, the map was zoomed into it. */
export interface Shown { resort: Resort; offered: boolean }
/** `screen`: west, south, east, north. */
export interface View extends MapPlace { screen: [number, number, number, number] }

const holds = ([w, s, e, n]: Resort['box'], [lon, lat]: [number, number]) => lon >= w && lon <= e && lat >= s && lat <= n

/** What is shown once the map has moved. An area that was asked for stays while the map is at it, and beside it until
 *  another one is zoomed into; one that came by itself goes when the map is not zoomed into it any more. `closed`: the
 *  addresses of the areas whose line was closed. */
export function nextShown(now: Shown | null, list: Candidate<Resort>[], view: View, closed: ReadonlySet<string>): Shown | null {
    const asked = now && !now.offered && inSight(now.resort.box, view.screen) ? now : null
    if (asked && (asked.resort.pass ? holds(asked.resort.box, view.center) : isAt(pointsOf(asked.resort), view))) return asked
    const found = zoomedInto(list, view, now?.resort)
    if (!found) return asked
    if (found === now?.resort) return now
    return closed.has(found.slug) ? null : {resort: found, offered: true}
}

function viewOf(map: maplibregl.Map): View {
    const b = map.getBounds(), c = map.getCenter()
    return {zoom: map.getZoom(), center: [c.lng, c.lat], screen: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]}
}

/** The ski area the map shows: picked, opened by its address, or zoomed into. `url` is resorts.json; without it there
 *  are no pages. `open`: its page is on the screen (or just under another card). `quiet`: something else goes on, so no
 *  area comes by itself. */
export function useResort({map, url, wide, open, quiet, onOpen, onUnknown}: {
    map: maplibregl.Map | null; url: string | undefined; wide: boolean; open: boolean; quiet: boolean;
    onOpen: () => void; onUnknown: () => void;
}) {
    const [shown, setShown] = useState<Shown | null>(null)
    const closed = useRef(new Set<string>()) // until the app is opened again, or the area is asked for
    const ask = useCallback((resort: Resort | null) => {
        if (resort) closed.current.delete(resort.slug)
        setShown(resort && {resort, offered: false})
    }, [])
    const asked = useRef(0)

    /** A ski area was picked in the search: its page is offered if it has one. */
    const pick = useCallback((by: {id?: string; name: string; at: LatLon}) => {
        const n = ++asked.current
        setShown(null)
        if (!url) return
        loadResorts(url).then(list => { if (asked.current === n) ask(resortBy(list, by)) }).catch(() => { /* no page is offered */ })
    }, [url, ask])

    /** Opens the page at an address: the map shows the whole area. */
    const openSlug = useCallback((slug: string) => {
        const n = ++asked.current
        if (!url) { onUnknown(); return }
        loadResorts(url).then(list => {
            if (asked.current !== n) return
            const found = resortBy(list, {slug})
            if (!found) { onUnknown(); return }
            ask(found)
            onOpen()
            if (!map) return
            const {clientWidth: w, clientHeight: h} = map.getContainer()
            const [west, south, east, north] = found.box
            map.fitBounds([[west, south], [east, north]], fitOptions(map, {padding: fitPadding(w, h, wide), maxZoom: RUN_ZOOM}))
        }).catch(() => { if (asked.current === n) onUnknown() })
    }, [url, map, wide, onOpen, onUnknown, ask])

    /** Flies to a run, beside the card that opens. A moment later: the map must not slide for the card as after a tap. */
    const flyToRun = useCallback((run: ResortRun) => {
        if (!map) return
        const h = map.getContainer().clientHeight
        window.setTimeout(() => map.flyTo({center: run.c, zoom: RUN_ZOOM, offset: wide ? [-190, 0] : [0, -Math.round(h * 0.2)]}), 0)
    }, [map, wide])

    /** The person closed the line. */
    const close = useCallback(() => {
        asked.current++
        if (shown) closed.current.add(shown.resort.slug)
        setShown(null)
    }, [shown])

    useEffect(() => {
        if (!map || !url) return
        if (open) { setShown(now => now?.offered ? {...now, offered: false} : now); return } // its page was asked for
        if (quiet) setShown(now => now?.offered ? null : now)
        let live = true
        let timer: number | undefined
        const look = (moved: boolean) => {
            const show = (list: Candidate<Resort>[]) => {
                if (live && !map.isMoving()) setShown(now => !moved && now && !now.offered ? now : nextShown(now, list, viewOf(map), closed.current))
            }
            if (quiet || map.getZoom() < FAR_ZOOM - 1) show([])
            else loadResorts(url).then(list => show(candidates(list))).catch(() => show([]))
        }
        const wait = () => window.clearTimeout(timer)
        const soon = (moved: boolean) => { wait(); timer = window.setTimeout(() => look(moved), SETTLE_MS) }
        const onEnd = () => soon(true)
        map.on('movestart', wait)
        map.on('moveend', onEnd)
        soon(false) // the map may stand in an area already
        return () => { live = false; wait(); map.off('movestart', wait); map.off('moveend', onEnd) }
    }, [map, url, open, quiet])

    return {resort: shown?.resort ?? null, offered: shown?.offered ?? false, pick, openSlug, flyToRun, close}
}
