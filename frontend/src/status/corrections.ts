// What the person knows better than the report: "it is open", and a switch that leaves the reports out of the route
// planner. Both are of today: tomorrow there are new reports.
import {useCallback, useMemo, useState} from 'react'

const KEY = 'skimap.statusOwn'

export interface Corrections {
    /** The lines that are open whatever was reported, by the beginnings of their ids. */
    open: ReadonlySet<string>
    /** The route planner does not look at the reports. */
    off: boolean
}
export interface OwnStatus extends Corrections {
    mark: (lines: readonly string[], open: boolean) => void
    setOff: (off: boolean) => void
}

const NONE: Corrections = {open: new Set(), off: false}
export const dayOf = (now: Date): string => [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('-')

export function readCorrections(raw: string | null, day: string): Corrections {
    try {
        const v = JSON.parse(raw ?? 'null') as {day?: unknown; open?: unknown; off?: unknown} | null
        if (!v || v.day !== day) return NONE
        return {open: new Set(Array.isArray(v.open) ? v.open.filter((x): x is string => typeof x === 'string') : []), off: v.off === true}
    } catch { return NONE }
}

const stored = (day: string): Corrections => { try { return readCorrections(localStorage.getItem(KEY), day) } catch { return NONE } }

export function useCorrections(now: Date): OwnStatus {
    const day = dayOf(now)
    const [kept, setKept] = useState(() => ({day, value: stored(day)}))
    const value = kept.day === day ? kept.value : NONE
    const change = useCallback((next: (c: Corrections) => Corrections) => setKept(k => {
        const today = dayOf(new Date()), v = next(k.day === today ? k.value : NONE)
        try {
            if (v.open.size || v.off) localStorage.setItem(KEY, JSON.stringify({day: today, open: [...v.open], off: v.off}))
            else localStorage.removeItem(KEY)
        } catch { /* private mode */ }
        return {day: today, value: v}
    }), [])
    const mark = useCallback((lines: readonly string[], open: boolean) => change(c => {
        const all = new Set(c.open)
        for (const l of lines) if (open) all.add(l); else all.delete(l)
        return {...c, open: all}
    }), [change])
    const setOff = useCallback((off: boolean) => change(c => ({...c, off})), [change])
    return useMemo(() => ({...value, mark, setOff}), [value, mark, setOff])
}
