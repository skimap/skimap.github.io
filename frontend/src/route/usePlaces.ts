// The places a route goes through and the ones it keeps away from, with what can be done to them.
import {useMemo, useState} from 'react'
import type {StringKey} from '../i18n'
import type {LatLon, RouteGraph} from './graph'
import {avoidedAt, closedBy, closedEdges, MAX_AVOIDED, MAX_STOPS, type Avoided, type AvoidKind} from './ways'

export interface Places {
    stops: LatLon[]
    /** Minutes of break at each of the stops (0: none), as many as there are stops. */
    pauses: number[]
    avoided: Avoided[]
    /** While following: how many of the stops lie behind. */
    done: number
}

/** The stops at these places of the list, in this order, each with its break. */
const pick = (p: Places, order: number[]): Places => ({...p, stops: order.map(i => p.stops[i]), pauses: order.map(i => p.pauses[i])})

export const swapStops = (p: Places, i: number): Places => {
    const order = [...p.stops.keys()]
    if (i >= 0 && i + 1 < order.length) [order[i], order[i + 1]] = [order[i + 1], order[i]]
    return pick(p, order)
}
export const removeStop = (p: Places, i: number): Places => ({...pick(p, [...p.stops.keys()].filter(k => k !== i)), done: i < p.done ? p.done - 1 : p.done})
export const reverseStops = (p: Places): Places => pick(p, [...p.stops.keys()].reverse())
/** Without the stops that lie behind. */
export const dropDone = (p: Places): Places => p.done ? {...pick(p, [...p.stops.keys()].slice(p.done)), done: 0} : p
export const setPause = (p: Places, i: number, minutes: number): Places => ({...p, pauses: p.pauses.map((m, k) => k === i ? minutes : m)})

/** One more place to avoid: the places then, or what to say when that cannot be. A place that closes nothing new changes nothing. */
export function addAvoided(p: Places, g: RouteGraph, at: LatLon, kind?: AvoidKind): Places | StringKey {
    if (p.avoided.length >= MAX_AVOIDED) return 'route.fullAvoid'
    const a = kind ? {at, kind} : avoidedAt(g, at)
    const closes = a ? closedBy(g, a) : []
    if (!a || !closes.length) return 'route.nothingHere'
    const already = closedEdges(g, p.avoided)
    return closes.every(e => already.has(e)) ? p : {...p, avoided: [...p.avoided, a]}
}

export const addStop = (p: Places, at: LatLon): Places | StringKey =>
    p.stops.length >= MAX_STOPS ? 'route.fullStops' : {...p, stops: [...p.stops, at], pauses: [...p.pauses, 0]}

export function usePlaces(initial: {stops?: LatLon[]; pauses?: number[]; avoided?: Avoided[]} | undefined) {
    const [places, setPlaces] = useState<Places>(() => ({stops: initial?.stops ?? [], pauses: (initial?.stops ?? []).map((_, i) => initial?.pauses?.[i] ?? 0), avoided: initial?.avoided ?? [], done: 0}))
    const {stops, pauses, done} = places
    const ahead = useMemo(() => stops.slice(done), [stops, done])
    const pausesAhead = useMemo(() => pauses.slice(done), [pauses, done])
    return {places, setPlaces, ahead, pausesAhead}
}
