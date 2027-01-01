// The page of a ski area that nobody has recorded: its runs as steep as the terrain model says, from its card
// (tools/area_cards.py), a small file of its own that is loaded when the page is asked for.
import {format, type StringKey} from '../i18n'
import type maplibregl from 'maplibre-gl'
import type {Estimate} from '../map/estimate'
import {cardUrl, loadEuAreas, type EuArea} from '../map/euAreas'
import type {Grade, Resort, ResortRun} from './resorts'
import type {Candidate} from './zoomedIn'

/** What an area is called: one that has no name (tools/unnamed.py), and no lift with one, after the town beside it. */
export function placeName(a: {name: string; near?: string}, t: (k: StringKey) => string): string {
    return a.name || (a.near ? format(t('place.near'), {town: a.near}) : t('offline.unnamed'))
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const DIFF = ['easy', 'intermediate', 'advanced'] as const // OpenSkiData's words for our colours, as in map/estimate.ts

function parseRun(v: unknown): ResortRun[] {
    const {name, signed, len, avg, max, drop, at, c} = (v ?? {}) as Record<string, unknown>
    if (![len, avg, drop].every(num) || !(max === null || num(max)) || typeof at !== 'string') return []
    if (!Array.isArray(c) || c.length !== 2 || !c.every(num)) return []
    const grade = signed === 0 || signed === 1 || signed === 2 ? signed as Grade : null
    return [{name: typeof name === 'string' ? name : '', signed: grade, len: len as number, avg: avg as number, max, at, c: c as [number, number],
        sections: 0, steeper: 0, rec: 0, drop: drop as number}]
}

/** The page's contents from an area's row in areas.json and its card; null when the card is not one we can read. */
export function parseCard(area: EuArea, json: unknown): Resort | null {
    const {format: version, box, runs} = (json ?? {}) as {format?: unknown; box?: unknown; runs?: unknown}
    if (version !== 1 || !area.slug || !Array.isArray(box) || box.length !== 4 || !box.every(num) || !Array.isArray(runs)) return null
    const rows = runs.flatMap(parseRun)
    if (!rows.length) return null
    return {id: area.id, slug: area.slug, name: area.name, ...(area.near ? {near: area.near} : {}), ...(area.unnamed ? {unnamed: [area.lat, area.lon] as [number, number]} : {}),
        ...(area.country ? {country: area.country} : {}),
        box: box as Resort['box'], recordings: 0, marked: rows.length, runs: rows, estimated: true}
}

const kept = new Map<string, Promise<Resort | null>>()

/** The page of an area of areas.json; null when it has none. Rejects when its card cannot be loaded. A page that was
 *  read once is the same object the next time. */
export async function loadCard(area: EuArea, fetchFn: typeof fetch = fetch): Promise<Resort | null> {
    if (!area.card) return null
    const key = `${area.id} ${area.card}`
    const read = async (url: string) => {
        const res = await fetchFn(url)
        if (!res.ok) throw new Error(`card ${res.status}`)
        return parseCard(area, await res.json())
    }
    const page = kept.get(key) ?? read(cardUrl(area.card))
    kept.set(key, page)
    page.catch(() => kept.delete(key))
    return page
}

/** The page of the area with this id or address; null when it has none. Rejects when a file cannot be loaded. */
export async function loadPlace(areasUrl: string, by: {id: string} | {slug: string}, fetchFn: typeof fetch = fetch): Promise<Resort | null> {
    const areas = await loadEuAreas(areasUrl, fetchFn)
    const slug = 'slug' in by ? by.slug.toLowerCase() : null
    const area = areas.find(a => slug === null ? a.id === (by as {id: string}).id : a.slug === slug)
    return area ? loadCard(area, fetchFn) : null
}

/** The areas of the estimated runs (tools/europe.py) in the map's loaded tiles, by id, without those of `known`: the
 *  middle of each run, as the cards of recorded areas have one point of each. */
export function placesOn(map: maplibregl.Map, known: ReadonlySet<string>): Candidate<string>[] {
    if (!map.getSource('europe')) return []
    const found = new Map<string, [number, number][]>()
    for (const {properties, geometry} of map.querySourceFeatures('europe', {sourceLayer: 'eu_runs'})) {
        const area: unknown = properties?.area
        if (typeof area !== 'string' || !area || known.has(area)) continue
        const lines = geometry.type === 'LineString' ? [geometry.coordinates] : geometry.type === 'MultiLineString' ? geometry.coordinates : []
        const points = found.get(area) ?? []
        for (const line of lines) if (line.length) points.push(line[line.length >> 1] as [number, number])
        if (points.length) found.set(area, points)
    }
    return [...found].map(([area, points]) => ({area, points}))
}

/** The card of a run of such a page, as after a tap on its line. */
export function estimateOf(run: ResortRun): Estimate {
    return {id: run.at, name: run.name || null, diff: run.signed === null ? null : DIFF[run.signed], avg: run.avg, max: run.max ?? run.avg, len: run.len, drop: run.drop ?? 0}
}
