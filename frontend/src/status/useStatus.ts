import {useEffect, useMemo, useRef, useState} from 'react'
import {LIVE_URL} from '../live/client'
import type {Resort} from '../resort/resorts'
import {closedIds, loadStatus, REUSE_MS, type ResortStatus} from './status'

export interface Status {
    /** The reports for the shown ski area: undefined while they are on their way, empty where there are none. */
    here: ResortStatus[] | undefined
    /** Those of every area the map was at since the app was opened. */
    all: ResortStatus[]
    /** The lines that are closed today (map/closed.ts). The same list as long as nothing changes. */
    closed: string[]
    /** What the reports' age was counted by. */
    now: Date
}

function storage(): Storage | undefined {
    try { return window.localStorage } catch { return undefined }
}

/** What is open at the ski area that the map shows, asked again as long as the app is looked at. */
export function useStatus(resort: Resort | null, areasUrl: string | undefined): Status {
    const [seen, setSeen] = useState<ReadonlyMap<string, ResortStatus[]>>(new Map())
    const [now, setNow] = useState(() => new Date())
    useEffect(() => {
        const look = () => { if (!document.hidden) setNow(new Date()) }
        const timer = window.setInterval(look, REUSE_MS)
        document.addEventListener('visibilitychange', look)
        return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', look) }
    }, [])
    const area = resort && !resort.pass && LIVE_URL && areasUrl ? resort.id : null
    useEffect(() => {
        if (!area || !areasUrl) return
        let live = true
        void loadStatus(area, {fetch: (...a) => fetch(...a), storage: storage(), now: Date.now, live: LIVE_URL, areasUrl}).then(found => {
            if (live) setSeen(m => new Map(m).set(area, found))
        })
        return () => { live = false }
    }, [area, areasUrl, now])
    // Two areas can name the same resort, with the same lines.
    const all = useMemo(() => [...new Map([...seen.values()].flat().map(s => [s.ties.key, s])).values()], [seen])
    const last = useRef<string[]>([])
    const closed = useMemo(() => {
        const next = closedIds(all, now)
        if (next.join() !== last.current.join()) last.current = next
        return last.current
    }, [all, now])
    return {here: area ? seen.get(area) : [], all, closed, now}
}
