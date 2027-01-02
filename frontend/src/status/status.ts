// Which lifts and slopes are open: the live server's answer (live/status.py) joined with the map build's list of which
// line of the map each reported lift and slope is (tools/status_match.py). A wrong mark is worse than none: whatever is
// not clearly known to be closed today stays as it is.
import {loadEuAreas} from '../map/euAreas'
import {TILES_BASE} from '../map/manifest'

/** o: open, c: closed, p: being prepared, u: not known. */
export type State = 'o' | 'c' | 'p' | 'u'
export interface Thing { name: string; kind: string; state: State }
/** Open and all of them. */
export type Count = [number, number]
export interface Report {
    open: 'open' | 'closed' | null
    /** When it was reported, with the resort's own offset from UTC. */
    at: string
    lifts: Count | null; slopes: Count | null
    l: Thing[]; r: Thing[]
    /** Pages that the report was read from. */
    credit: string[]
}
/** first and last day (YYYY-MM-DD), then the first and last ride (HH:MM). */
export type Hours = [string, string, string, string]
/** The ids are the first ID_LENGTH signs of the map's own. */
export interface Ties { key: string; name: string; site: string; lifts: Record<string, string[]>; slopes: Record<string, string[]>; hours: Record<string, Hours>
    /** Where the line of a lift begins ([lon, lat]), and what resorts.json calls a slope: empty in files of older map builds. */
    spots: Record<string, [number, number]>; runs: Record<string, string[]> }
export interface ResortStatus { ties: Ties; report: Report }

export const ID_LENGTH = 10
export const REUSE_MS = 10 * 60_000
const MAX_AGE_DAYS = 7
/** Before this a lift that a report calls closed may only not have started yet. */
const DAY_BEGINS = '09:00'
const DAY = 86_400_000
const PREFIX = 'skimap.status:'
const KEEP = 12
const TIMEOUT_MS = 20_000 // the server may have to ask two files first

const obj = (v: unknown): Record<string, unknown> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {}
const list = (v: unknown): unknown[] => Array.isArray(v) ? v : []
const text = (v: unknown): string => typeof v === 'string' ? v : ''
const web = (v: unknown): string => /^https?:\/\/[^\s"'<>]+$/.test(text(v)) ? v as string : ''

const AT = /^(\d{4}-\d\d-\d\d)T(\d\d:\d\d)[\d:.]*(?:Z|([+-])(\d\d):(\d\d))$/

/** The resort's own day and time of a report, and what day it is there now. */
function clockOf(at: string, now: Date): {day: string; time: string; today: string} | null {
    const m = AT.exec(at)
    if (!m) return null
    const offset = m[3] ? (m[3] === '-' ? -1 : 1) * (Number(m[4]) * 60 + Number(m[5])) : 0
    return {day: m[1], time: m[2], today: new Date(now.getTime() + offset * 60_000).toISOString().slice(0, 10)}
}

export type Age = 'today' | 'yesterday' | 'older'

/** How old a report is, by the days at the resort; null when it is too old to say anything, or has no time. */
export function ageOf(at: string, now: Date): {age: Age; day: string; time: string} | null {
    const c = clockOf(at, now)
    if (!c) return null
    const days = Math.round((Date.parse(c.today) - Date.parse(c.day)) / DAY)
    if (!(days <= MAX_AGE_DAYS)) return null
    return {age: days <= 0 ? 'today' : days === 1 ? 'yesterday' : 'older', day: c.day, time: c.time}
}

/** A lift's first and last ride today, where its season holds today. */
export function hoursToday(h: Hours | undefined, at: string, now: Date): string | null {
    const today = clockOf(at, now)?.today
    return h && today && h[0] <= today && today <= h[1] ? `${h[2]}–${h[3]}` : null
}

const STATES: readonly unknown[] = ['o', 'c', 'p', 'u']
const things = (v: unknown): Thing[] => list(v).flatMap(row => {
    const [name, kind, state] = list(row)
    return text(name) ? [{name: text(name), kind: text(kind), state: STATES.includes(state) ? state as State : 'u'}] : []
})
const count = (v: unknown): Count | null => Array.isArray(v) && v.length === 2 && v.every(n => Number.isInteger(n) && n >= 0) && v[1] > 0 ? v as Count : null

export function parseReport(json: unknown): Report | null {
    const {open, at, lifts, slopes, l, r, credit} = obj(json)
    if (!AT.test(text(at))) return null
    return {open: open === 'open' || open === 'closed' ? open : null, at: at as string, lifts: count(lifts), slopes: count(slopes),
        l: things(l), r: things(r), credit: list(credit).map(web).filter(Boolean)}
}

const ids = (v: unknown): Record<string, string[]> =>
    Object.fromEntries(Object.entries(obj(v)).map(([name, x]) => [name, list(x).filter((id): id is string => typeof id === 'string')]))
const hours = (v: unknown): Record<string, Hours> =>
    Object.fromEntries(Object.entries(obj(v)).filter(([, h]) => Array.isArray(h) && h.length === 4 && h.every(x => typeof x === 'string'))) as Record<string, Hours>
const spots = (v: unknown): Record<string, [number, number]> =>
    Object.fromEntries(Object.entries(obj(v)).filter(([, c]) => Array.isArray(c) && c.length === 2 && c.every(Number.isFinite))) as Record<string, [number, number]>

export function parseTies(json: unknown): Ties[] {
    const doc = obj(json)
    if (doc.format !== 1) return []
    return list(doc.resorts).map(obj).filter(r => text(r.key)).map(r => (
        {key: text(r.key), name: text(r.name), site: web(r.site), lifts: ids(r.lifts), slopes: ids(r.slopes), hours: hours(r.hours), spots: spots(r.spots), runs: ids(r.runs)}))
}

/** What was reported about each line of the map, by its id; only from the resorts that count. */
function byId(all: Iterable<ResortStatus>, counts: (s: ResortStatus) => boolean): Map<string, {state: State; at: string}[]> {
    const out = new Map<string, {state: State; at: string}[]>()
    for (const s of all) {
        if (!counts(s)) continue
        for (const [rows, ties] of [[s.report.l, s.ties.lifts], [s.report.r, s.ties.slopes]] as const) {
            for (const x of rows) {
                for (const id of Object.prototype.hasOwnProperty.call(ties, x.name) ? ties[x.name] : []) out.set(id, [...out.get(id) ?? [], {state: x.state, at: s.report.at}])
            }
        }
    }
    return out
}

const oldest = (rows: {at: string}[]) => rows.map(x => x.at).sort((a, b) => Date.parse(a) - Date.parse(b))[0]
const shut = (s: State) => s === 'c' || s === 'p'

const ofToday = (now: Date) => (s: ResortStatus): boolean => {
    const a = ageOf(s.report.at, now)
    return s.report.open === 'open' && a?.age === 'today' && a.time >= DAY_BEGINS
}

/** The lines that one of the same reports calls open. */
export const openLines = (all: Iterable<ResortStatus>, now: Date): Set<string> =>
    new Set([...byId(all, ofToday(now))].flatMap(([id, rows]) => rows.some(x => x.state === 'o') ? [id] : []))

/** The lines to draw faint: closed by today's report of a resort that is open, made once its lifts have started. A resort
 *  that is closed altogether is not marked: its whole map would only fade. */
export const closedIds = (all: Iterable<ResortStatus>, now: Date): string[] => [...closedAt(all, now).keys()].sort()

/** The same lines, each with the time of the report: of the oldest one where there are more. */
export function closedAt(all: Iterable<ResortStatus>, now: Date): Map<string, string> {
    return new Map([...byId(all, ofToday(now))].filter(([, rows]) => rows.every(x => shut(x.state))).map(([id, rows]) => [id, oldest(rows)]))
}

/** What was last reported about the lines with these ids (whole ones, or their beginnings): null when nothing was, or
 *  when the reports do not agree. */
export function stateOf(lines: string[], all: Iterable<ResortStatus>, now: Date): {state: 'o' | 'c' | 'p'; at: string} | null {
    const found = byId(all, s => ageOf(s.report.at, now) !== null)
    const rows = [...new Set(lines.map(id => id.slice(0, ID_LENGTH)))].flatMap(id => found.get(id) ?? [])
    if (!rows.length || rows.some(x => x.state === 'u')) return null
    const at = oldest(rows) // the oldest: it holds for all of them
    if (rows.every(x => x.state === 'o')) return {state: 'o', at}
    if (rows.some(x => x.state === 'o')) return null
    return {state: rows.some(x => x.state === 'c') ? 'c' : 'p', at}
}

/** What the resorts say about a lift besides open or closed: its type, and its first and last ride today. */
export function liftFacts(line: string, all: Iterable<ResortStatus>, now: Date): {kind: string; hours: string | null} {
    const id = line.slice(0, ID_LENGTH), out = {kind: '', hours: null as string | null}
    for (const {ties, report} of all) for (const x of report.l) {
        if (!Object.prototype.hasOwnProperty.call(ties.lifts, x.name) || !ties.lifts[x.name].includes(id)) continue
        out.kind ||= x.kind
        if (x.state !== 'c') out.hours ??= hoursToday(ties.hours[x.name], report.at, now)
    }
    return out
}

export interface StatusDeps {
    fetch: typeof fetch
    storage: Storage | undefined
    now: () => number
    /** The live server, and areas.json, which names each area's file. */
    live: string; areasUrl: string
}

interface Stored { t: number; resorts: ResortStatus[] }

function readStored(area: string, storage: Storage | undefined): Stored | null {
    try {
        const s = obj(JSON.parse(storage?.getItem(PREFIX + area) ?? 'null'))
        const resorts = list(s.resorts).map(obj).flatMap(r => {
            const ties = parseTies({format: 1, resorts: [r.ties]})[0], own = obj(r.report)
            const back = (v: unknown) => list(v).map(obj).map(x => [x.name, x.kind, x.state])
            const report = parseReport({...own, l: back(own.l), r: back(own.r)})
            return ties && report ? [{ties, report}] : []
        })
        return typeof s.t === 'number' && resorts.length ? {t: s.t, resorts} : null
    } catch { return null }
}

/** Keeps an area's answer, and only the KEEP newest of all. */
function store(area: string, value: Stored, storage: Storage | undefined): void {
    try {
        if (!storage) return
        storage.setItem(PREFIX + area, JSON.stringify(value))
        const kept: {key: string; t: number}[] = []
        for (let i = 0; i < storage.length; i++) {
            const key = storage.key(i)
            if (key?.startsWith(PREFIX)) kept.push({key, t: Number(/^\{"t":(\d+)/.exec(storage.getItem(key) ?? '')?.[1] ?? 0)})
        }
        for (const {key} of kept.sort((a, b) => b.t - a.t).slice(KEEP)) storage.removeItem(key)
    } catch { /* full or denied: it is asked again the next time */ }
}

async function ask(url: string, deps: StatusDeps): Promise<unknown> {
    const res = await deps.fetch(url, {signal: AbortSignal.timeout(TIMEOUT_MS)})
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
    return res.json()
}

const files = new Map<string, Promise<Ties[]>>()

/** The build's list for an area; it never changes under its address. */
function tiesAt(hash: string, deps: StatusDeps): Promise<Ties[]> {
    const known = files.get(hash)
    if (known) return known
    const p = ask(`${TILES_BASE}/status/${hash}.json`, deps).then(parseTies)
    files.set(hash, p)
    p.catch(() => files.delete(hash))
    return p
}

/** What is known of the resorts of an area, the last answers where the server gives none. Empty where nobody reports. */
export async function loadStatus(area: string, deps: StatusDeps): Promise<ResortStatus[]> {
    const kept = readStored(area, deps.storage), now = deps.now()
    if (kept && kept.t <= now && now - kept.t < REUSE_MS) return kept.resorts
    try {
        const hash = (await loadEuAreas(deps.areasUrl, deps.fetch)).find(a => a.id === area)?.status
        if (!hash) return []
        const ties = await tiesAt(hash, deps)
        const reports = await Promise.all(ties.map(t => ask(`${deps.live}/status?resort=${encodeURIComponent(t.key)}`, deps).then(parseReport, () => null)))
        const resorts = ties.flatMap((t, i) => {
            const report = reports[i] ?? kept?.resorts.find(k => k.ties.key === t.key)?.report
            return report ? [{ties: t, report}] : []
        })
        if (reports.some(Boolean)) store(area, {t: now, resorts}, deps.storage)
        return resorts
    } catch {
        return kept?.resorts ?? []
    }
}
