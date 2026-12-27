import {useCallback, useEffect, useRef, useState} from 'react'
import type maplibregl from 'maplibre-gl'
import {fitOptions} from '../map/bearing'
import type {LatLon} from '../route/graph'
import {loadPlace, placesOn} from './places'
import {inSight, loadResorts, resortBy, type Resort, type ResortRun} from './resorts'
import {type Candidate, candidates, FAR_ZOOM, isAt, type MapPlace, nearestOf, pointsOf, zoomedInto} from './zoomedIn'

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
 *  are no pages. `areasUrl` is areas.json, which knows the areas that nobody has recorded. `open`: its page is on the
 *  screen (or just under another card). `quiet`: something else goes on, so no area comes by itself. */
export function useResort({map, url, areasUrl, wide, open, quiet, onOpen, onUnknown}: {
    map: maplibregl.Map | null; url: string | undefined; areasUrl?: string; wide: boolean; open: boolean; quiet: boolean;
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
        loadResorts(url).then(async list => {
            const {id} = by
            // one that nobody has recorded can lie inside a recorded one: its own page goes first
            const own = id && areasUrl && !list.some(r => r.id === id) ? await loadPlace(areasUrl, {id}).catch(() => null) : null
            if (asked.current === n) ask(own ?? resortBy(list, by))
        }).catch(() => { /* no page is offered */ })
    }, [url, areasUrl, ask])

    /** Opens the page at an address: the map shows the whole area. */
    const openSlug = useCallback((slug: string) => {
        const n = ++asked.current
        if (!url) { onUnknown(); return }
        loadResorts(url).then(async list => {
            const found = resortBy(list, {slug}) ?? (areasUrl ? await loadPlace(areasUrl, {slug}) : null)
            if (asked.current !== n) return
            if (!found) { onUnknown(); return }
            ask(found)
            onOpen()
            if (!map) return
            const {clientWidth: w, clientHeight: h} = map.getContainer()
            const [west, south, east, north] = found.box
            map.fitBounds([[west, south], [east, north]], fitOptions(map, {padding: fitPadding(w, h, wide), maxZoom: RUN_ZOOM}))
        }).catch(() => { if (asked.current === n) onUnknown() })
    }, [url, areasUrl, map, wide, onOpen, onUnknown, ask])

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
        let turn = 0, byMove = false
        const look = (moved: boolean) => {
            const n = ++turn
            byMove = moved
            // The runs of the areas that nobody has recorded come with the map's tiles. Until those are here the line of the
            // area that the map is still at stays, and no other one comes: it could be a recorded neighbour's.
            const early = !!areasUrl && !!map.getSource('europe') && !map.isSourceLoaded('europe')
            const show = (list: Candidate<Resort>[], early = false) => {
                if (live && n === turn && !map.isMoving()) setShown(now => {
                    if (!moved && now && !now.offered) return now
                    const view = viewOf(map), next = nextShown(now, list, view, closed.current)
                    if (!early || next === now) return next
                    return now && isAt(pointsOf(now.resort), view) ? now : null
                })
            }
            if (quiet || map.getZoom() < FAR_ZOOM - 1) { show([]); return }
            loadResorts(url).then(async list => {
                const own = candidates(list), {center} = viewOf(map)
                const place = areasUrl ? nearestOf(placesOn(map, new Set(list.map(r => r.id))), center) : null
                const nearer = place && nearestOf<unknown>([...own, place], center) === place
                const page = nearer && areasUrl ? await loadPlace(areasUrl, {id: place.area}).catch(() => null) : null
                show(place && page ? [...own, {area: page, points: place.points}] : own, early)
            }).catch(() => show([]))
            if (early) { map.on('sourcedata', onTiles); map.on('idle', onTiles) }
        }
        const stop = () => { map.off('sourcedata', onTiles); map.off('idle', onTiles) }
        const onTiles = () => { if (map.isSourceLoaded('europe')) { stop(); look(byMove) } }
        const wait = () => { window.clearTimeout(timer); stop() }
        const soon = (moved: boolean) => { wait(); timer = window.setTimeout(() => look(moved), SETTLE_MS) }
        const onEnd = () => soon(true)
        map.on('movestart', wait)
        map.on('moveend', onEnd)
        soon(false) // the map may stand in an area already
        return () => { live = false; wait(); map.off('movestart', wait); map.off('moveend', onEnd) }
    }, [map, url, areasUrl, open, quiet])

    return {resort: shown?.resort ?? null, offered: shown?.offered ?? false, pick, openSlug, flyToRun, close}
}
