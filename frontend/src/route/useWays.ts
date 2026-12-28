// The planned ways of the route window: planned again whenever something about the plan changes. The first way is there at once;
// the other ways follow a try at a time, so that the screen never waits for them.
import {useCallback, useEffect, useRef, useState} from 'react'
import {sunRoute, type SunAnswer, type SunField} from '../sun/routeSun'
import type {LatLon, Mode, RouteGraph, RouteResult} from './graph'
import {departure, type Departure} from './plan'
import type {RouteSunStatus} from './useRouteSun'
import {asWay, backTo, otherWays, trip, wayKey, worthShowing, type Way} from './ways'

/** `forecast`: the clouds are in it. */
export type RouteSun = (SunAnswer & {forecast: boolean}) | 'loading' | 'none' | 'failed'

/** What stands in the way: the avoided places, or a stop (its number among the ones still ahead); `off`: far from every slope and lift. */
export type Trouble = {kind: 'avoided'} | {kind: 'stop'; stop: number; off: boolean}

export interface WaysFor {from: LatLon; to: LatLon; mode: Mode; noLifts: boolean; sunnier?: boolean; via?: string}

export interface Ways {
    id: number
    /** The first is the one the planner recommends; empty when there is no way. */
    ways: Way[]
    /** Which of them is chosen. */
    at: number
    /** The chosen way, or why there is none. */
    result: RouteResult
    trouble: Trouble | null
    /** What the sun does on the first way (with the switch on). */
    sun: RouteSun | null
    depart: Date
    why: Departure['why']
    for: WaysFor
    /** The other ways have been looked for. */
    settled: boolean
}

export interface Plan {
    graph: RouteGraph | null
    open: boolean
    from: LatLon | null
    to: LatLon | null
    mode: Mode
    noLifts: boolean
    sunny: boolean
    field: SunField | null
    sunStatus: RouteSunStatus
    /** The stops still ahead. */
    stops: LatLon[]
    avoid: ReadonlySet<number>
    leave: string | null
    close: string
    following: boolean
    /** Another number: read the clock again. */
    again: number
    /** What the person asked for, as a text. A chosen way counts as long as this stays the same: not when they only moved. */
    intent: string
}

/** What stops the way that was not found. `free`: planned without the avoided places, there is one. */
export function troubleOf(r: RouteResult, stops: number, free: () => boolean): Trouble | null {
    if (r.ok) return null
    if (r.reason !== 'start-off-network' && free()) return {kind: 'avoided'}
    if (r.leg === undefined || (r.reason === 'end-off-network' && r.leg === stops) || (r.reason === 'start-off-network' && r.leg === 0)) return null
    return {kind: 'stop', stop: Math.min(r.leg, stops - 1), off: r.reason === 'end-off-network'}
}

let ids = 0

/** The sun counts for the way only with the switch on: the data is loaded without it too, to say how sunny a way is. */
export function useWays(p: Plan): {computed: Ways | null; choose: (i: number) => void} {
    const [computed, setComputed] = useState<Ways | null>(null)
    const latest = useRef(computed)
    latest.current = computed
    const chosen = useRef<{intent: string; edges: ReadonlySet<number>} | null>(null)
    const wasFollowing = useRef(false)
    const intent = useRef(p.intent)
    intent.current = p.intent
    const {graph, open, from, to, mode, noLifts, stops, avoid, leave, close, following, again} = p
    const field = p.sunny ? p.field : null, sunStatus = p.sunny ? p.sunStatus : 'off'

    useEffect(() => {
        if (!open || !graph || !from || !to) { setComputed(null); return }
        const now = new Date(), opts = {noLifts, stops, avoid}
        // Until the sun data is here, and where there is none, the plain way shows.
        const plan = (at: Date) => {
            if (field) return sunRoute(graph, from, to, mode, opts, field, at)
            const first = trip(graph, from, to, mode, opts)
            return {...first, plain: first, sun: null}
        }
        let leaves = departure(now, {leave: following ? null : leave, close, lifts: false})
        let r = plan(leaves.at)
        if (!following && leaves.why === 'now' && r.result.ok && r.result.lifts > 0) {
            const next = departure(now, {leave: null, close, lifts: true})
            if (next.why === 'stopped') {
                leaves = next
                if (field) r = plan(next.at)
            }
        }
        const depart = leaves.at
        const sun: RouteSun | null = r.sun && field ? {...r.sun, forecast: field.cloud(('day' in r.sun && r.sun.day) || depart) !== null}
            : sunStatus === 'loading' || sunStatus === 'none' || sunStatus === 'failed' ? sunStatus : null
        const first = asWay(r), plain = asWay(r.plain)
        // Go, and its end, change where the way starts, not what was asked for.
        if (chosen.current && wasFollowing.current !== following) chosen.current.intent = intent.current
        wasFollowing.current = following
        const mine = chosen.current?.intent === intent.current ? chosen.current : null
        if (!mine) chosen.current = null
        const ways: Way[] = first ? [first] : []
        let at = 0
        if (first && mine) {
            const w = backTo(graph, from, to, mode, opts, mine.edges, first)
            if (following) ways[0] = w
            else if (wayKey(w) !== wayKey(first)) at = ways.push(w) - 1
        }
        // the faster way that the sunny one is compared with
        if (!following && plain && plain !== first && ways.length < 2 && first && worthShowing(plain, ways)) ways.push(plain)
        const id = ++ids
        setComputed({
            id, ways, at, result: ways[at]?.result ?? r.result, sun, depart, why: leaves.why, settled: !first || following,
            trouble: troubleOf(r.result, stops.length, () => avoid.size > 0 && trip(graph, from, to, mode, {noLifts, stops}).result.ok),
            for: {from, to, mode, noLifts, sunnier: r.sun?.kind === 'sunnier', via: [...stops.map(String), '|', ...avoid].join(' ')},
        })
        if (!first || following) return
        const search = otherWays(graph, from, to, mode, opts, ways), found = [...ways]
        let timer = 0
        const turn = () => {
            const next = search.next()
            if (!next.done) {
                if (next.value) found.push(next.value)
                timer = window.setTimeout(turn)
                return
            }
            const all = [found[0], ...found.slice(1).sort((a, b) => a.result.total - b.result.total)]
            setComputed(c => c?.id === id ? {...c, ways: all, at: Math.max(0, all.indexOf(c.ways[c.at])), settled: true} : c)
        }
        timer = window.setTimeout(turn)
        return () => window.clearTimeout(timer)
    }, [open, graph, from, to, mode, noLifts, field, sunStatus, stops, avoid, leave, close, following, again])

    const choose = useCallback((i: number) => {
        const c = latest.current, w = c?.ways[i]
        if (!c || !w || i === c.at) return
        chosen.current = i === 0 ? null : {intent: intent.current, edges: new Set(w.used.keys())}
        setComputed({...c, at: i, result: w.result})
    }, [])
    return {computed, choose}
}
