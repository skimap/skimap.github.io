import {useEffect, useMemo, useRef, useState} from 'react'
import {LIVE_URL} from '../live/client'
import {loadEuAreas, type EuArea} from '../map/euAreas'
import type {Resort} from '../resort/resorts'
import {type OwnStatus, useCorrections} from './corrections'
import {closedAt, loadStatus, REUSE_MS, type ResortStatus} from './status'

export interface Status {
    /** The reports for the shown ski area: undefined while they are on their way, empty where there are none. */
    here: ResortStatus[] | undefined
    /** Those of every area the map was at since the app was opened. */
    all: ResortStatus[]
    /** The lines that are closed today (map/closed.ts), without those the person knows to be open. The same list as long as nothing changes. */
    closed: string[]
    /** What the reports' age was counted by. */
    now: Date
    /** What the person knows better. */
    own: OwnStatus
}

function storage(): Storage | undefined {
    try { return window.localStorage } catch { return undefined }
}

/** The reports of these areas, and of every area asked for before. */
function useReports(areas: string[], areasUrl: string | undefined, now: Date) {
    const [seen, setSeen] = useState<ReadonlyMap<string, ResortStatus[]>>(new Map())
    const key = areas.join()
    useEffect(() => {
        if (!key || !areasUrl) return
        let live = true
        for (const area of key.split(',')) {
            void loadStatus(area, {fetch: (...a) => fetch(...a), storage: storage(), now: Date.now, live: LIVE_URL, areasUrl}).then(found => {
                if (live) setSeen(m => new Map(m).set(area, found))
            })
        }
        return () => { live = false }
    }, [key, areasUrl, now])
    // Two areas can name the same resort, with the same lines.
    const all = useMemo(() => [...new Map([...seen.values()].flat().map(s => [s.ties.key, s])).values()], [seen])
    return {seen, all}
}

/** The same value as long as its text is the same. */
function useSame<T>(value: T, text: string): T {
    const last = useRef({value, text})
    if (last.current.text !== text) last.current = {value, text}
    return last.current.value
}

/** What is open at the ski area that the map shows, asked again as long as the app is looked at. */
export function useStatus(resort: Resort | null, areasUrl: string | undefined): Status {
    const [now, setNow] = useState(() => new Date())
    useEffect(() => {
        const look = () => { if (!document.hidden) setNow(new Date()) }
        const timer = window.setInterval(look, REUSE_MS)
        document.addEventListener('visibilitychange', look)
        return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', look) }
    }, [])
    const own = useCorrections(now)
    const area = resort && !resort.pass && LIVE_URL && areasUrl ? resort.id : null
    const {seen, all} = useReports(area ? [area] : [], areasUrl, now)
    const next = useMemo(() => [...closedAt(all, now).keys()].filter(l => !own.open.has(l)).sort(), [all, now, own.open])
    const closed = useSame(next, next.join())
    return {here: area ? seen.get(area) : [], all, closed, now, own}
}

const AROUND_KM = 15
const AT_MOST = 4

/** The areas with reports around some places, the nearest first. An area's own point can lie km away from its slopes. */
export function reportingNear(areas: EuArea[], places: [number, number][]): string[] {
    const km = (a: EuArea) => Math.min(...places.map(([lat, lon]) => Math.hypot((a.lat - lat) * 111.2, (a.lon - lon) * 111.2 * Math.cos(lat * Math.PI / 180))))
    return areas.filter(a => a.status).map(a => ({id: a.id, km: km(a)})).filter(a => a.km <= AROUND_KM).sort((a, b) => a.km - b.km).slice(0, AT_MOST).map(a => a.id)
}

const NOWHERE = new Map<string, string>()

/** What today's reports call closed around some places: line -> the time of the report. The map may never have been there:
 *  a route can come from a link. The same map as long as nothing changes. */
export function useClosedAround(places: [number, number][], areasUrl: string | undefined, status: Status | undefined): ReadonlyMap<string, string> {
    const [areas, setAreas] = useState<string[]>([])
    // a skier who moves asks for nothing new
    const text = JSON.stringify(places.map(p => p.map(v => Math.round(v * 20) / 20)))
    useEffect(() => {
        const at = JSON.parse(text) as [number, number][]
        if (!status || !LIVE_URL || !areasUrl || !at.length) return
        let live = true
        loadEuAreas(areasUrl).then(all => { if (live) setAreas(reportingNear(all, at)) }, () => { /* no list: no reports */ })
        return () => { live = false }
    }, [text, areasUrl, status === undefined]) // eslint-disable-line react-hooks/exhaustive-deps
    const now = status?.now ?? START
    const {all} = useReports(areas, areasUrl, now)
    const next = useMemo(() => status ? closedAt([...all, ...status.all], now) : NOWHERE, [all, status?.all, now]) // eslint-disable-line react-hooks/exhaustive-deps
    return useSame(next, JSON.stringify([...next].sort()))
}
const START = new Date(0)
