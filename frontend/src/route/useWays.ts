// The planned ways of the route window: planned again whenever something about the plan changes. The first way is there at once;
// the other ways follow a try at a time, so that the screen never waits for them.
import {useCallback, useEffect, useRef, useState} from 'react'
import {sunRoute, type SunAnswer, type SunField} from '../sun/routeSun'
import type {LatLon, Mode, RouteGraph, RouteResult} from './graph'
import {edgeKey} from './home'
import {departure, type Departure} from './plan'
import {reportedIn, type Reported} from './reported'
import type {RouteSunStatus} from './useRouteSun'
import {asWay, backTo, otherWays, trip, wayKey, worthShowing, type Way} from './ways'

/** `forecast`: the clouds are in it. */
export type RouteSun = (SunAnswer & {forecast: boolean}) | 'loading' | 'none' | 'failed'

/** What stands in the way: the avoided places, or a stop (its number among the ones still ahead); `off`: far from every slope and lift. */
export type Trouble = {kind: 'avoided'} | {kind: 'stop'; stop: number; off: boolean}

export interface WaysFor {from: LatLon; to: LatLon; mode: Mode; noLifts: boolean; sunnier?: boolean; via?: string; /** the breaks at the stops */ pauses?: string; /** what is left out as closed */ shut?: string}

export interface Ways {
    id: number
    /** The first is the one the planner recommends; empty when there is no way. */
    ways: Way[]
    /** Which of them is chosen. */
    at: number
    /** The chosen way, or why there is none. */
    result: RouteResult
    trouble: Trouble | null
    /** What today's reports call closed. `out`: it is left out, though the way would go over it. `only`: there is no way without it, so the ways may use it. */
    shut: {out: Reported[]; only: boolean}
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
    /** They are only points on the way (ways.ts). */
    through?: boolean
    /** Minutes of break at each of them. */
    pauses?: number[]
    avoid: ReadonlySet<number>
    /** What today's reports call closed there. */
    shut?: Reported[]
    leave: string | null
    close: string
    following: boolean
    /** While following: the break that has begun ends then (ms); the rest of the way leaves no sooner. */
    until?: number | null
    /** Another number: read the clock again. */
    again: number
    /** What the person asked for, as a text. A chosen way counts as long as this stays the same: not when they only moved. */
    intent: string
    /** The way to begin with and to keep to (home.ts, edgeKey), instead of the quickest one. */
    keep?: readonly string[]
}

/** What stops the way that was not found. `free`: planned without the avoided places, there is one. */
export function troubleOf(r: RouteResult, stops: number, free: () => boolean): Trouble | null {
    if (r.ok) return null
    if (r.reason !== 'start-off-network' && free()) return {kind: 'avoided'}
    if (r.leg === undefined || (r.reason === 'end-off-network' && r.leg === stops) || (r.reason === 'start-off-network' && r.leg === 0)) return null
    return {kind: 'stop', stop: Math.min(r.leg, stops - 1), off: r.reason === 'end-off-network'}
}

/** So much longer than before, in seconds, and the points of an agreed way are not worth going back for. */
const ASTRAY_S = 300

let ids = 0
const NOTHING: Reported[] = []
const NO_BREAKS: number[] = []

/** The sun counts for the way only with the switch on: the data is loaded without it too, to say how sunny a way is. */
export function useWays(p: Plan): {computed: Ways | null; choose: (i: number) => void} {
    const [computed, setComputed] = useState<Ways | null>(null)
    const latest = useRef(computed)
    latest.current = computed
    const chosen = useRef<{intent: string; edges: ReadonlySet<number>; keep?: boolean} | null>(null)
    const asked = useRef(p.keep)
    const wasFollowing = useRef(false)
    const intent = useRef(p.intent)
    intent.current = p.intent
    const {graph, open, from, to, mode, noLifts, stops, pauses = NO_BREAKS, through, avoid, shut = NOTHING, leave, close, following, until = null, again} = p
    const field = p.sunny ? p.field : null, sunStatus = p.sunny ? p.sunStatus : 'off'

    useEffect(() => {
        if (!open || !graph || !from || !to) { setComputed(null); return }
        const now = new Date(), all = {noLifts, stops, pauses, through, avoid}
        const without = {...all, avoid: new Set([...avoid, ...shut.flatMap(r => r.edges)])}
        let opts = all
        // Until the sun data is here, and where there is none, the plain way shows.
        const search = (at: Date) => {
            if (field) return sunRoute(graph, from, to, mode, opts, field, at)
            const first = trip(graph, from, to, mode, opts)
            return {...first, plain: first, sun: null}
        }
        // The reports are of today, so they say nothing about a way that leaves tomorrow. Where nothing else leads there, the way
        // goes over what is reported closed: the report may be wrong.
        const planned = (at: Date) => {
            opts = shut.length && at.toDateString() === now.toDateString() ? without : all
            const r = search(at)
            if (r.result.ok || opts === all) return r
            opts = all
            const anyway = search(at)
            return anyway.result.ok ? anyway : r
        }
        const was = latest.current?.result
        const plan = (at: Date) => {
            const r = planned(at)
            if (!through || !following || !stops.length || !was?.ok || (r.result.ok && r.result.total <= was.total + ASTRAY_S)) return r
            // They went another way, and the points of the agreed one lie behind or above them by now: straight on to the place.
            opts = {...opts, stops: [], pauses: []}
            const on = search(at)
            return on.result.ok ? on : r
        }
        let leaves = departure(now, {leave: following ? null : leave, close, lifts: false})
        if (following && until !== null && until > now.getTime()) leaves = {at: new Date(until), why: 'now'}
        let r = plan(leaves.at)
        if (!following && leaves.why === 'now' && r.result.ok && r.result.lifts > 0) {
            const next = departure(now, {leave: null, close, lifts: true})
            if (next.why === 'stopped') {
                leaves = next
                if (field || shut.length) r = plan(next.at)
            }
        }
        const depart = leaves.at
        const sun: RouteSun | null = r.sun && field ? {...r.sun, forecast: field.cloud(('day' in r.sun && r.sun.day) || depart) !== null}
            : sunStatus === 'loading' || sunStatus === 'none' || sunStatus === 'failed' ? sunStatus : null
        const first = asWay(r), plain = asWay(r.plain)
        const today = shut.length > 0 && depart.toDateString() === now.toDateString(), only = today && first !== null && opts === all
        const out = today && first && !only ? reportedIn(graph, trip(graph, from, to, mode, all).used.keys(), shut) : []
        if (asked.current) {
            const keys = new Set(asked.current)
            asked.current = undefined
            chosen.current = {intent: intent.current, keep: true, edges: new Set(graph.edges.flatMap((_, i) => keys.has(edgeKey(graph, i)) ? [i] : []))}
        }
        // Go, and its end, change where the way starts, not what was asked for.
        if (chosen.current && wasFollowing.current !== following) chosen.current.intent = intent.current
        wasFollowing.current = following
        const mine = chosen.current?.intent === intent.current ? chosen.current : null
        if (!mine) chosen.current = null
        const ways: Way[] = first ? [first] : []
        let at = 0
        if (first && mine) {
            const w = backTo(graph, from, to, mode, opts, mine.edges, first, mine.keep)
            if (following) ways[0] = w
            else if (wayKey(w) !== wayKey(first)) at = ways.push(w) - 1
        }
        // the faster way that the sunny one is compared with
        if (!following && plain && plain !== first && ways.length < 2 && first && worthShowing(plain, ways)) ways.push(plain)
        const id = ++ids
        const wanted = {from, to, mode, noLifts, sunnier: r.sun?.kind === 'sunnier', via: [...stops.map(String), '|', ...avoid].join(' '), pauses: pauses.join(' '), shut: out.map(r => r.lines[0]).join(' ')}
        // The same plan again, at another time: the boxes of the other ways stay instead of going and coming back.
        const before = latest.current, kept = before?.settled && !following && JSON.stringify(before.for) === JSON.stringify(wanted) ? before.ways : []
        const same = kept.map(w => ways.find(x => wayKey(x) === wayKey(w)) ?? w), allThere = ways.every(w => same.includes(w)) && same[0] === first
        const shown = allThere ? same : ways
        if (allThere) at = Math.max(0, same.indexOf(ways[at]))
        setComputed({
            id, ways: shown, at, result: shown[at]?.result ?? r.result, shut: {out, only}, sun, depart, why: leaves.why, settled: !first || following,
            trouble: troubleOf(r.result, stops.length, () => avoid.size > 0 && trip(graph, from, to, mode, {noLifts, stops, through}).result.ok),
            for: wanted,
        })
        if (!first || following) return
        const more = otherWays(graph, from, to, mode, opts, ways), found = [...ways]
        let timer = 0
        const turn = () => {
            const next = more.next()
            if (!next.done) {
                if (next.value) found.push(next.value)
                timer = window.setTimeout(turn)
                return
            }
            const sorted = [found[0], ...found.slice(1).sort((a, b) => a.result.total - b.result.total)]
            setComputed(c => {
                if (c?.id !== id) return c
                const key = c.ways[c.at] && wayKey(c.ways[c.at]), at = Math.max(0, sorted.findIndex(w => wayKey(w) === key))
                return {...c, ways: sorted, at, result: sorted[at].result, settled: true}
            })
        }
        timer = window.setTimeout(turn)
        return () => window.clearTimeout(timer)
    }, [open, graph, from, to, mode, noLifts, field, sunStatus, stops, pauses, through, avoid, shut, leave, close, following, until, again])

    const choose = useCallback((i: number) => {
        const c = latest.current, w = c?.ways[i]
        if (!c || !w || i === c.at) return
        chosen.current = i === 0 ? null : {intent: intent.current, edges: new Set(w.used.keys())}
        setComputed({...c, at: i, result: w.result})
    }, [])
    return {computed, choose}
}
