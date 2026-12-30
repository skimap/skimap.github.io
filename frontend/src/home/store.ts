// The person's home while they ski, and the last ride they read from the board at a lift. Both stay on the phone.
import {useCallback, useSyncExternalStore} from 'react'
import type {LatLon} from '../route/graph'
import type {AimedLift} from '../route/liftFoot'
import {dayOf} from '../status/corrections'

/** `lift`: `at` is only the place on this lift that was tapped; its bottom station takes over once the network is here. */
export interface Home {at: LatLon; label: string | null; lift?: AimedLift}

const HOME = 'skimap.home', BOARD = 'skimap.home.board'

export function readHome(raw: string | null): Home | null {
    try {
        const v = JSON.parse(raw ?? 'null') as {at?: unknown; label?: unknown; lift?: {id?: unknown; name?: unknown}} | null
        const [lat, lon] = Array.isArray(v?.at) ? v.at as unknown[] : []
        if (typeof lat !== 'number' || typeof lon !== 'number' || !(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) return null
        const {id, name} = v?.lift ?? {}
        return {at: [lat, lon], label: typeof v?.label === 'string' && v.label ? v.label : null, ...typeof id === 'string' && typeof name === 'string' && {lift: {id, name}}}
    } catch { return null }
}

/** "15:45", typed today. */
export function readBoard(raw: string | null, day: string): string | null {
    try {
        const v = JSON.parse(raw ?? 'null') as {day?: unknown; at?: unknown} | null
        return v?.day === day && typeof v.at === 'string' && /^\d\d:\d\d$/.test(v.at) ? v.at : null
    } catch { return null }
}

const listeners = new Set<() => void>()
const memory = new Map<string, string | null>() // also for a browser that keeps nothing
const get = (key: string): string | null => {
    if (!memory.has(key)) { let v: string | null = null; try { v = localStorage.getItem(key) } catch { /* private mode */ } memory.set(key, v) }
    return memory.get(key)!
}
function put(key: string, v: string | null) {
    memory.set(key, v)
    try { if (v === null) localStorage.removeItem(key); else localStorage.setItem(key, v) } catch { /* private mode */ }
    listeners.forEach(l => l())
}
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }

let read: {raw: string | null; home: Home | null} = {raw: null, home: null}
const home = (): Home | null => { const raw = get(HOME); if (raw !== read.raw) read = {raw, home: readHome(raw)}; return read.home }
export const setHome = (h: Home | null) => put(HOME, h && JSON.stringify(h))
export const useHome = (): Home | null => useSyncExternalStore(subscribe, home, () => null)

export function useBoard(now: Date): [string | null, (at: string) => void] {
    const day = dayOf(now), raw = useSyncExternalStore(subscribe, () => get(BOARD), () => null)
    return [readBoard(raw, day), useCallback((at: string) => put(BOARD, JSON.stringify({day: dayOf(new Date()), at})), [])]
}
