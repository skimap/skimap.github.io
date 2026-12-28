// The places a route goes through and the ones it keeps away from, with what can be done to them.
import {useMemo, useState} from 'react'
import type {StringKey} from '../i18n'
import type {LatLon, RouteGraph} from './graph'
import {avoidedAt, closedBy, closedEdges, MAX_AVOIDED, MAX_STOPS, type Avoided, type AvoidKind} from './ways'

export interface Places {
    stops: LatLon[]
    avoided: Avoided[]
    /** While following: how many of the stops lie behind. */
    done: number
}

export const swapStops = (p: Places, i: number): Places => {
    const stops = [...p.stops]
    if (i >= 0 && i + 1 < stops.length) [stops[i], stops[i + 1]] = [stops[i + 1], stops[i]]
    return {...p, stops}
}
export const removeStop = (p: Places, i: number): Places => ({...p, stops: p.stops.filter((_, k) => k !== i), done: i < p.done ? p.done - 1 : p.done})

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
    p.stops.length >= MAX_STOPS ? 'route.fullStops' : {...p, stops: [...p.stops, at]}

export function usePlaces(initial: {stops?: LatLon[]; avoided?: Avoided[]} | undefined) {
    const [places, setPlaces] = useState<Places>(() => ({stops: initial?.stops ?? [], avoided: initial?.avoided ?? [], done: 0}))
    const {stops, done} = places
    const ahead = useMemo(() => stops.slice(done), [stops, done])
    return {places, setPlaces, ahead}
}
