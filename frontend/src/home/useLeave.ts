// When to leave for home, joined from the route network, the reports, the position and the clock.
import {useCallback, useEffect, useMemo, useState} from 'react'
import type {Pace} from '../day/pace'
import {tileUrl, type Manifest} from '../map/manifest'
import {locate, positionFeed, recentFix} from '../map/position'
import {snap, type LatLon} from '../route/graph'
import {liftFoot} from '../route/liftFoot'
import {edgeKey, type HomeState, type LastRide, NOTHING_SPARE, spareFor, stateOf, timesHome, UNKNOWN_LAST, wayFrom, type WayHome} from '../route/home'
import {mustBeOpen, type Reported, reportedOn} from '../route/reported'
import {useRouteGraph} from '../route/useRouteGraph'
import {closedAt, openLines} from '../status/status'
import {lastRides} from '../status/lastRides'
import {type Status, useReportsNear} from '../status/useStatus'
import {type Home, setHome, useBoard, useHome} from './store'

/** Last year's hotel, or the couch at home: nobody leaves for there today. */
const NEAR_KM = 40
/** This near they are at home. */
const THERE_M = 150
const TICK_MS = 30_000, ASK_MS = 60_000
/** A step this short changes nothing: about 10 m. */
const STEP = 1e4

const kmBetween = (a: LatLon, b: LatLon) => Math.hypot(a[0] - b[0], (a[1] - b[1]) * Math.cos(a[0] * Math.PI / 180)) * 111.195
export const nearHome = (home: Home | null, at: LatLon | null): boolean => !!home && !!at && kmBetween(home.at, at) <= NEAR_KM

/** off: no slope or lift is near. noway: `shut` are the closed lifts and slopes that the way would need. way with `doubt`: it
 *  takes these, reported closed, because `lift` runs and no other way leads down from it. */
export type Answer = {kind: 'home'} | {kind: 'off'} | {kind: 'noway'; shut: Reported[]}
    | {kind: 'way'; way: WayHome; state: HomeState; guess: boolean; doubt?: {lift: string | null; shut: Reported[]}}

export interface Leave {
    home: Home | null
    me: LatLon | null
    /** Null while the network is on its way. */
    answer: (at: LatLon, moving?: boolean) => Answer | null
    failed: boolean
    graph: ReturnType<typeof useRouteGraph>['graph']
    /** The last ride that was typed in today. */
    board: string | null
    setBoard: (at: string) => void
    /** Asks for the position; false: there is none. */
    ask: () => Promise<boolean>
    own: Status['own']
}

const NONE: ReadonlyMap<number, string | null> = new Map()
const secondsOf = (now: Date) => now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds()

/** Where they are, once the browser may say so: from the location button, or asked for every minute. */
function useMe(on: boolean): [LatLon | null, () => Promise<boolean>] {
    const [me, setMe] = useState<LatLon | null>(() => recentFix())
    const move = useCallback((at: LatLon) => setMe(was => {
        const next: LatLon = [Math.round(at[0] * STEP) / STEP, Math.round(at[1] * STEP) / STEP]
        return was && was[0] === next[0] && was[1] === next[1] ? was : next
    }), [])
    const ask = useCallback(() => locate().then(at => { move(at); return true }, () => false), [move])
    useEffect(() => on ? positionFeed.subscribe(f => move(f.at)) : undefined, [on, move])
    const known = me !== null
    useEffect(() => {
        if (!on) return
        let live = true
        // a fix less than a minute old will do
        const again = () => { if (live && !document.hidden) { const at = recentFix(Date.now() + ASK_MS); if (at) move(at); else void ask() } }
        // never the browser's question by itself: only a tap may bring that up
        const start = known ? Promise.resolve(true) : navigator.permissions?.query({name: 'geolocation'}).then(p => p.state === 'granted', () => false) ?? Promise.resolve(false)
        let timer = 0
        void start.then(may => { if (live && may) { again(); timer = window.setInterval(again, ASK_MS) } })
        document.addEventListener('visibilitychange', wake)
        function wake() { if (timer) again() }
        return () => { live = false; window.clearInterval(timer); document.removeEventListener('visibilitychange', wake) }
    }, [on, known, ask, move])
    return [me, ask]
}

/** `place`: that of the card on top. `open`: the sheet of the way home is. */
export function useLeave({manifest, pace, status, place, open}: {manifest: Manifest; pace: Pace | null; status: Status; place: LatLon | null; open: boolean}): Leave {
    const home = useHome()
    const [me, ask] = useMe(home !== null)
    const [now, setNow] = useState(() => new Date())
    useEffect(() => {
        if (!home) return
        const tick = () => { if (!document.hidden) setNow(new Date()) }
        tick()
        const timer = window.setInterval(tick, TICK_MS)
        document.addEventListener('visibilitychange', tick)
        return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', tick) }
    }, [home])
    const [board, setBoard] = useBoard(now)

    const here = nearHome(home, me) ? me : null, there = nearHome(home, place) ? place : null
    const on = !!home && (!!here || !!there || (open && !!me) || !!home.lift)
    const areas = manifest.areas ? tileUrl(manifest, 'areas') : undefined
    const {graph, failed} = useRouteGraph(manifest, on, here ?? there, home?.at ?? null, useMemo(() => there ? [there] : [], [there]), pace)
    const ends = useMemo(() => on && home ? [home.at, ...here ? [here] : [], ...there ? [there] : []] : [], [on, home, here, there])
    useEffect(() => { if (graph && home?.lift) setHome({at: liftFoot(graph, home.lift, home.at) ?? home.at, label: home.label}) }, [graph, home])
    const reports = useReportsNear(ends, areas, on ? status : undefined)
    const {open: known, off} = status.own

    const plan = useMemo(() => {
        const listed = lastRides(reports, status.now), [h, m] = (board ?? '').split(':').map(Number)
        const typed: LastRide | null = board ? {at: h * 3600 + m * 60, known: 'typed'} : null
        const last = (lines: readonly string[] | undefined): LastRide => {
            const all = (lines ?? []).flatMap(l => listed.get(l) ?? [])
            return all.length ? {at: Math.min(...all), known: 'list'} : typed ?? {at: UNKNOWN_LAST, known: 'guess'}
        }
        const shut = graph && !off ? reportedOn(graph, closedAt(reports, status.now)).filter(r => !r.lines.some(l => known.has(l))) : []
        const edges = new Set(shut.flatMap(r => r.edges)), freed = graph ? mustBeOpen(graph, edges, openLines(reports, status.now)) : NONE
        return {last, shut, edges, freed, still: new Set([...edges].filter(e => !freed.has(e)))}
    }, [graph, reports, status.now, board, known, off])

    const answer = useMemo(() => {
        if (!graph || !home) return () => null
        const table = (careful: boolean, shut?: ReadonlySet<number>) => {
            let t: ReturnType<typeof timesHome> | undefined
            return () => t === undefined ? t = timesHome(graph, home.at, {spare: careful ? spareFor(pace !== null) : NOTHING_SPARE, last: plan.last, shut}) : t
        }
        const open = [table(true, plan.edges), table(false, plan.edges)] as const, freed = [table(true, plan.still), table(false, plan.still)] as const, all = table(true)
        const from = (t: ReturnType<typeof table>, at: LatLon, moving: boolean) => { const h = t(); return h && wayFrom(graph, h, at, moving) }
        return (at: LatLon, moving = false): Answer => {
            if (kmBetween(at, home.at) * 1000 <= THERE_M) return {kind: 'home'}
            const taken = (way: WayHome) => { const keys = new Set(way.keys); return (e: number) => keys.has(edgeKey(graph, e)) }
            for (const [safe, bare] of plan.freed.size ? [open, freed] : [open]) {
                const way = from(safe, at, moving)
                if (!way) continue
                const on = safe === freed[0] ? [...plan.freed.keys()].filter(taken(way)) : []
                return {kind: 'way', way, state: stateOf(way, () => from(bare, at, moving)?.by ?? way.by, secondsOf(now)), guess: way.lifts.some(l => l.last.known === 'guess'),
                    ...on.length ? {doubt: {lift: plan.freed.get(on[0]) ?? null, shut: plan.shut.filter(r => r.edges.some(e => on.includes(e)))}} : {}}
            }
            const anyway = from(all, at, moving)
            if (anyway) { const on = taken(anyway); return {kind: 'noway', shut: plan.shut.filter(r => r.edges.some(on))} }
            return snap(graph, at) ? {kind: 'noway', shut: []} : {kind: 'off'}
        }
    }, [graph, home, plan, pace, now])
    return {home, me, answer, failed, graph, board, setBoard, ask, own: status.own}
}
