import {useCallback, useEffect, useMemo, useRef, useState} from 'react'
import type maplibregl from 'maplibre-gl'
import type {useLive} from './useLive'
import {format, useLang, type StringKey} from '../i18n'
import type {WayKind} from '../live/client'
import {cleanLabel, splitRouteStart} from '../live/meetLogic'
import {planSplit, splitPlaces, type Limit, type SplitPlace} from '../live/split'
import {splitNews, type SplitNews} from '../live/splitNews'
import {fitOptions} from '../map/bearing'
import type {SheetBox} from '../map/keepInView'
import {tileUrl, type Manifest} from '../map/manifest'
import {positionFeed} from '../map/position'
import {setSplitLines, type SplitLines} from '../map/splitLayer'
import {markPlace, showWayMarks} from '../map/wayMarks'
import {isOffline} from '../offline/status'
import type {LatLon, RouteGraph} from '../route/graph'
import {reportedOn} from '../route/reported'
import {useRouteGraph} from '../route/useRouteGraph'
import {groomed} from '../route/ways'
import {useClosedAround, type Status} from '../status/useStatus'
import {clearOf, covered} from '../ui/freeMap'
import {padTop, safeAreaTop} from '../ui/safeArea'
import {routeBounds, liftsStopped} from './RouteSheet'
import {KINDS, kindKey} from './SplitWays'

/** So many places are looked for; the ones after that make the groups wait longer. */
const PLACES = 6
const NONE: SplitPlace[] = []

interface Search {from: LatLon; limit: Limit; /** The other limit is tried when this one finds nothing: nobody has chosen it yet. */ first: boolean}

/** Everything about a group that splits up and meets again, but the sheets themselves. */
export function useSplit(a: {
    map: maplibregl.Map | null; manifest: Manifest; live: ReturnType<typeof useLive>; status: Status; wide: boolean
    /** The routes around this phone and the meeting point, at the person's own speed (useMeet). */
    graph: RouteGraph | null
    /** Which of its sheets is on top. */
    top: 'find' | 'pick' | null
    onSent: () => void; onToast: (k: StringKey) => void
    onRoute: (start: ReturnType<typeof splitRouteStart>) => void
}) {
    const {map, manifest, live, status, wide, graph: own, top, onSent, onToast, onRoute} = a
    const {t} = useLang()
    const {meet, members, me, way, elapsed} = live
    const split = meet?.split ?? null
    const mine = members.find(m => m.id === me)
    // The newest position this phone has: what the group last heard of can be from before the pocket.
    const lastFix = useRef<LatLon | null>(null)
    const [located, setLocated] = useState(false)
    useEffect(() => positionFeed.subscribe(f => { lastFix.current = f.at; setLocated(true) }), [])
    const here = useCallback((): LatLon | null => lastFix.current ?? (mine && mine.lat !== null && mine.lon !== null ? [mine.lat, mine.lon] : null), [mine])
    const known = located || (!!mine && mine.lat !== null)

    // -- looking for a place --
    const [search, setSearch] = useState<Search | null>(null)
    const {graph: all, failed} = useRouteGraph(manifest, search !== null, search?.from ?? null, null)
    const [found, setFound] = useState<{places: SplitPlace[]; busy: boolean}>({places: NONE, busy: false})
    const [at, setAt] = useState(0)
    const [lap, setLap] = useState(false)
    const [look, setLook] = useState<WayKind | null>(null)
    const [sending, setSending] = useState(false)

    // What today's reports call closed, around the group and the place. The edges are counted in the network without the ungroomed routes.
    const [pickedFrom, setPickedFrom] = useState<LatLon | null>(null)
    const around = useMemo(() => [search?.from ?? pickedFrom, meet && split ? [meet.lat, meet.lon] as LatLon : null].filter((p): p is LatLon => p !== null), [search?.from, pickedFrom, meet?.lat, meet?.lon, split?.id]) // eslint-disable-line react-hooks/exhaustive-deps
    const reported = useClosedAround(around, manifest.areas ? tileUrl(manifest, 'areas') : undefined, status)
    const net = useMemo(() => all && groomed(all), [all]), ownNet = useMemo(() => own && split ? groomed(own) : null, [own, split === null]) // eslint-disable-line react-hooks/exhaustive-deps
    const {open: right, off} = status.own
    const shut = useCallback((g: RouteGraph) => new Set(off ? [] : reportedOn(g, reported).filter(r => !r.lines.some(l => right.has(l))).flatMap(r => r.edges)), [reported, right, off])

    // A place at a time, so that the screen never waits.
    useEffect(() => {
        if (!search || !net) return
        const turns = splitPlaces(net, search.from, {limit: search.limit, closed: shut(net), lifts: !liftsStopped(new Date())})
        const places: SplitPlace[] = []
        setFound({places: NONE, busy: true}); setAt(0); setLap(false); setLook(null)
        let timer = 0
        const turn = () => {
            const next = turns.next()
            if (!next.done && next.value) { places.push(next.value); setFound({places: [...places], busy: true}) }
            if (!next.done && places.length < PLACES) { timer = window.setTimeout(turn); return }
            if (!places.length && search.first) setSearch(s => s && {...s, limit: s.limit === 'red' ? 'blue' : 'red', first: false})
            else setFound({places: [...places], busy: false})
        }
        timer = window.setTimeout(turn)
        return () => window.clearTimeout(timer)
    }, [search, net, shut])
    const toast = useRef(onToast)
    toast.current = onToast
    useEffect(() => { if (search && failed) { toast.current(isOffline() ? 'route.notSaved' : 'route.loadFailed'); setSearch(null) } }, [search, failed])

    const ask = useCallback((): boolean => {
        const from = here()
        if (!from) { toast.current('live.noPosition'); return false }
        setFound({places: NONE, busy: true})
        setSearch({from, limit: 'red', first: true})
        return true
    }, [here])
    const place = found.places[at] ?? null
    const send = async () => {
        if (!place || sending) return
        setSending(true)
        const via = (lap && place.lap ? place.lap.via : place.via).map(p => p.map(v => Math.round(v * 1e6) / 1e6) as LatLon)
        const r = await live.setMeet({lat: place.at[0], lon: place.at[1], label: cleanLabel(format(t('meet.bottom'), {lift: place.lift})), mode: place.limit, noLifts: false, split: {via}})
        setSending(false)
        if (r === 'ok') { setSearch(null); setLook(null); onSent() } else onToast(r === 'busy' ? 'live.busy' : 'live.offline')
    }

    // -- choosing a way --
    const picking = top === 'pick'
    useEffect(() => { if (picking) setPickedFrom(here()); else { setPickedFrom(null); setLook(null) } }, [picking, known]) // eslint-disable-line react-hooks/exhaustive-deps
    const ways = useMemo(() => picking && ownNet && pickedFrom && meet && split && meet.mode !== 'fastest'
        ? planSplit(ownNet, pickedFrom, [meet.lat, meet.lon], meet.mode, split.via, shut(ownNet)) : null, [picking, ownNet, pickedFrom, split?.id, shut]) // eslint-disable-line react-hooks/exhaustive-deps
    const go = (kind: WayKind) => {
        if (!meet || !split) return
        const from = here()
        const via = ways?.via ?? (ownNet && from && kind === 'hard' && meet.mode !== 'fastest' ? planSplit(ownNet, from, [meet.lat, meet.lon], meet.mode, split.via, shut(ownNet)).via : split.via)
        onRoute(splitRouteStart(meet, kind, via, String(Date.now())))
    }
    const pick = (kind: WayKind) => { live.setWay(kind, ways?.[kind]?.total ?? null); go(kind) }

    const news = useMemo((): SplitNews | null => split ? splitNews(members, me, way, elapsed, Date.now()) : null, [split, members, me, way, elapsed])

    // -- the map --
    const lines = useMemo((): SplitLines | null => top === 'find' && place ? {easy: place.easy, hard: lap && place.lap ? place.lap.hard : place.hard, look}
        : top === 'pick' && ways ? {easy: ways.easy, hard: ways.hard, look} : null, [top, place, lap, ways, look])
    useEffect(() => {
        if (!map) return
        const draw = () => { try { setSplitLines(map, lines) } catch { /* style not ready: styledata comes */ } }
        const again = () => { if (lines && !map.getSource('split')) draw() }
        draw()
        map.on('styledata', again)
        return () => { map.off('styledata', again) }
    }, [map, lines])
    const both = lines && {easy: lines.easy, hard: lines.hard}, drawn = useRef(both)
    if (drawn.current?.easy !== both?.easy || drawn.current?.hard !== both?.hard) drawn.current = both
    const shown = drawn.current
    useEffect(() => {
        if (!map || !shown) return
        return showWayMarks(map, KINDS.flatMap(kind => {
            const one = shown[kind], other = shown[kind === 'easy' ? 'hard' : 'easy'], spot = one && markPlace(one, other ? [other] : [])
            return spot ? [{at: spot, text: t(kindKey[kind]), onTap: () => setLook(l => l === kind ? null : kind)}] : []
        }))
    }, [map, shown, t])
    // Both ways above the sheet, once it stands.
    const [box, setBox] = useState<SheetBox | null>(null)
    const boxTop = box ? Math.round(box.top) : null
    useEffect(() => {
        const b = shown && routeBounds(KINDS.flatMap(k => shown[k]?.steps ?? []))
        if (!map || !b || boxTop === null) return
        const w = window.innerWidth, h = window.innerHeight
        const pad = wide ? {top: 80, bottom: 40, left: 40, right: 420} : {top: 70, bottom: Math.min(h - boxTop, h - 220) + 24, left: 36, right: 36}
        map.fitBounds(b, fitOptions(map, {padding: clearOf({...pad, top: padTop(pad.top, safeAreaTop())}, covered(), w, h), maxZoom: 16, duration: 600}))
    }, [map, shown, boxTop, wide])

    return {
        /** Offered: the server knows it, and this phone knows where it is. */
        can: live.canMeet && live.supportsSplit && known,
        ask, end: useCallback(() => setSearch(null), []),
        place, busy: found.busy && !place, lap: lap && !!place?.lap, setLap, limit: search?.limit ?? 'red', setLimit: useCallback((limit: Limit) => setSearch(s => s && {...s, limit, first: false}), []),
        other: found.places.length > 1 ? () => { setAt(i => (i + 1) % found.places.length); setLap(false); setLook(null) } : undefined,
        send, sending, look, setLook, ways, pick, go, news, setBox,
    }
}
