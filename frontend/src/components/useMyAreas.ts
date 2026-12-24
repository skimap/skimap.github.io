import {useCallback, useEffect, useRef, useState} from 'react'
import maplibregl from 'maplibre-gl'
import {drawPicture, type MapShot, MAP_PART, sharePicture} from '../day/areasPicture'
import type {MyUpload} from '../day/client'
import {boundsOf, byFirst, cropFor, dotRadius, isNear, labelCorner, myAreas, type MyArea, type MyAreas, placeLabels, shortName} from '../day/myAreas'
import {loadResortCentres} from '../day/resortCentres'
import type {Lang, StringKey} from '../i18n'
import {fitOptions} from '../map/bearing'
import {fitPadding} from '../resort/useResort'

const FAR_ZOOM = 9.5
/** The dots light up one after another in this time at most. */
const LIGHT_MS = 2400
const STEP_MS = 260
/** The map's own bubbles for ski areas would stand among the dots. */
const BUBBLES = ['ski-areas-clusters', 'ski-areas-count', 'ski-areas-points']

const still = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

function dotElement(area: MyArea, delay: number): {root: HTMLElement; label: HTMLElement} {
    const root = document.createElement('div')
    root.className = 'area-dot'
    root.dataset.testid = 'area-dot'
    const r = dotRadius(area.days)
    const dot = document.createElement('span')
    dot.className = 'area-dot-mark bg-accent text-on-accent'
    dot.style.width = dot.style.height = `${2 * r}px`
    dot.style.animationDelay = `${delay}ms`
    dot.textContent = String(area.days)
    const label = document.createElement('span')
    label.className = 'area-dot-name'
    label.style.animationDelay = `${delay + 120}ms`
    label.textContent = shortName(area.name)
    root.append(dot, label)
    return {root, label}
}

/** The dots of `mine` on the map, their names where there is room; the map flies out to all of them. Returns the remover, which
 *  gives the map back as it was unless the person has moved it. */
function showDots(map: maplibregl.Map, mine: MyAreas, wide: boolean, moved: {current: boolean}): () => void {
    const placed = mine.areas.filter(a => a.at)
    const order = byFirst(placed), quick = still()
    const step = Math.min(STEP_MS, LIGHT_MS / Math.max(1, placed.length))
    const dots = placed.map(area => {
        const el = dotElement(area, quick ? 0 : 900 + order.indexOf(area) * step)
        // areas with more days lie on top of the others
        el.root.style.zIndex = String(area.days)
        return {area, ...el, marker: new maplibregl.Marker({element: el.root}).setLngLat([area.at![1], area.at![0]]).addTo(map)}
    })
    // measured once: a name's size does not change while the map moves
    const sizes = dots.map(d => ({r: dotRadius(d.area.days), w: d.label.offsetWidth, h: d.label.offsetHeight}))
    const names = () => {
        const near = isNear(map.getZoom())
        for (const d of dots) d.root.classList.toggle('area-dot-near', near)
        const at = dots.map((d, i) => ({...map.project([d.area.at![1], d.area.at![0]]), ...sizes[i]}))
        const sides = placeLabels(at, map.getContainer().clientWidth)
        dots.forEach((d, i) => {
            const side = sides[i]
            d.label.style.visibility = side ? 'visible' : 'hidden'
            if (!side) return
            const [x, y] = labelCorner(at[i], side), {r} = sizes[i]
            d.label.style.left = `${x - at[i].x + r}px`
            d.label.style.top = `${y - at[i].y + r}px`
        })
    }
    const bubbles = (seen: boolean) => {
        for (const id of BUBBLES) if (map.getLayer(id) && (map.getLayoutProperty(id, 'visibility') !== 'none') !== seen) map.setLayoutProperty(id, 'visibility', seen ? 'visible' : 'none')
    }
    const hideBubbles = () => { try { bubbles(false) } catch { /* the style is loading: styledata comes */ } }
    const before = {center: map.getCenter(), zoom: map.getZoom(), bearing: map.getBearing()}
    const onMove = (e: {originalEvent?: unknown}) => { if (e.originalEvent) moved.current = true }
    hideBubbles()
    fitAll(map, placed, wide, !quick)
    names()
    map.on('move', names)
    map.on('movestart', onMove)
    map.on('styledata', hideBubbles)
    return () => {
        map.off('move', names)
        map.off('movestart', onMove)
        map.off('styledata', hideBubbles)
        for (const d of dots) d.marker.remove()
        try { bubbles(true) } catch { /* the map is already gone */ }
        if (!moved.current) map.easeTo({...before, duration: 600})
    }
}

function fitAll(map: maplibregl.Map, areas: MyArea[], wide: boolean, animate: boolean) {
    const box = boundsOf(areas)
    if (!box) return
    const {clientWidth: w, clientHeight: h} = map.getContainer(), pad = fitPadding(w, h, wide)
    map.fitBounds([[box[0], box[1]], [box[2], box[3]]], fitOptions(map, {padding: {...pad, left: pad.left + 24, right: pad.right + 24, top: pad.top + 10, bottom: pad.bottom + 20}, maxZoom: FAR_ZOOM, duration: animate ? 900 : 0}))
}

/** The map as it is drawn now, cut to the picture's shape around the dots; null when a dot is not on the screen. */
function shoot(map: maplibregl.Map, areas: MyArea[]): Promise<MapShot | null> {
    return new Promise(done => {
        // The canvas can be read only in the frame that draws it.
        map.once('render', () => {
            const source = map.getCanvas(), w = map.getContainer().clientWidth, h = map.getContainer().clientHeight
            const at = areas.map(a => map.project([a.at![1], a.at![0]]))
            const cut = cropFor(at.map(p => [p.x, p.y]), {w, h}, MAP_PART.w / MAP_PART.h)
            const inside = at.length > 0 && at.every(p => p.x >= cut.x && p.x <= cut.x + cut.w && p.y >= cut.y && p.y <= cut.y + cut.h)
            const image = document.createElement('canvas')
            image.width = MAP_PART.w; image.height = MAP_PART.h
            const c = image.getContext('2d')
            if (!inside || !c) { done(null); return }
            const px = source.width / w, k = MAP_PART.w / cut.w
            c.imageSmoothingQuality = 'high'
            c.drawImage(source, cut.x * px, cut.y * px, cut.w * px, cut.h * px, 0, 0, image.width, image.height)
            done({image, dots: areas.map((a, i) => ({x: (at[i].x - cut.x) * k, y: (at[i].y - cut.y) * k, days: a.days, name: shortName(a.name)}))})
        })
        map.triggerRepaint()
    })
}

const settled = (map: maplibregl.Map, ms: number) => new Promise<void>(done => {
    const timer = window.setTimeout(done, ms)
    map.once('idle', () => { window.clearTimeout(timer); done() })
})

/** "Síterepeim": the person's ski areas on the map while `open`, and the picture of them. */
export function useMyAreas({map, uploads, open, wide, lang, toast}: {
    map: maplibregl.Map | null; uploads: MyUpload[] | null; open: boolean; wide: boolean; lang: Lang; toast: (key: StringKey) => void;
}) {
    const [mine, setMine] = useState<MyAreas | null>(null)
    const [busy, setBusy] = useState(false)
    const [near, setNear] = useState(false)
    const moved = useRef(false)
    // Taken as soon as the map with all dots is drawn: sharing has to follow the tap at once.
    const shot = useRef<MapShot | null>(null)
    const wideRef = useRef(wide)
    wideRef.current = wide

    useEffect(() => {
        if (!uploads) { setMine(null); return }
        let live = true
        void loadResortCentres().then(centres => { if (live) setMine(myAreas(uploads, centres)) })
        return () => { live = false }
    }, [uploads])

    useEffect(() => {
        if (!map || !mine || !open) return
        moved.current = false
        shot.current = null
        const remove = showDots(map, mine, wideRef.current, moved)
        const placed = mine.areas.filter(a => a.at)
        let live = true
        map.once('idle', () => { if (live && !moved.current) void shoot(map, placed).then(s => { if (live) shot.current = s }) })
        return () => { live = false; remove() }
    }, [map, mine, open])

    // The overview ends where the person zooms in, and comes back when they zoom out.
    useEffect(() => {
        if (!map || !open) return
        const check = () => setNear(isNear(map.getZoom()))
        check()
        map.on('zoom', check)
        return () => { map.off('zoom', check); setNear(false) }
    }, [map, open])

    /** The map stays where the person went. */
    const leave = useCallback(() => { moved.current = true }, [])

    const share = useCallback(async () => {
        if (!map || !mine || busy) return
        setBusy(true)
        try {
            const placed = mine.areas.filter(a => a.at)
            if (!shot.current) {
                fitAll(map, placed, wideRef.current, false)
                await settled(map, 4000)
                shot.current = await shoot(map, placed)
            }
            const blob = shot.current && await drawPicture(shot.current, mine, lang)
            if (!blob) { toast('areas.failed'); return }
            if (await sharePicture(blob, lang === 'hu' ? 'siterepeim.png' : 'my-ski-areas.png') === 'saved') toast('areas.saved')
        } catch {
            toast('areas.failed')
        } finally {
            setBusy(false)
        }
    }, [map, mine, busy, lang, toast])

    /** The dots are what the map shows: it stands back behind them. */
    const overview = open && !near

    return {mine, overview, busy, share, leave}
}
