// The page of every recorded ski area: resorts.json (tools/resorts.py in the map build), read, looked up and sorted.
import type {LatLon} from '../route/graph'

export type Grade = 0 | 1 | 2

export interface ResortRun {
    name: string;
    /** The marked colour (0 blue, 1 red, 2 black); null where none is known. */
    signed: Grade | null;
    /** Per cent; no maximum where the recordings give only an unbelievable one. */
    len: number; avg: number; max: number | null;
    sections: number;
    /** How many of its sections are steeper than marked; sections known from few recordings are not judged. */
    steeper: number;
    /** How many recordings it is known from. */
    rec: number;
    /** Metres of height, of a run that nobody has recorded (its `name` is empty where it has none). */
    drop?: number;
    /** Measured from few descents only. */
    rough?: boolean;
    /** Its steepest section, and where that is ([lon, lat]). */
    at: string; c: [number, number];
}

/** A marked run that nobody has recorded yet. */
export interface MissingRun {
    name: string; signed: Grade | null;
    /** The middle of its line ([lon, lat]). */
    c: [number, number];
}

export interface Resort {
    id: string; slug: string; name: string; country?: string;
    /** Nobody has recorded here: the numbers are the terrain model's (resort/places.ts). */
    estimated?: true;
    /** The nearest town, where the area has no name (`name` is empty then): see placeName. */
    near?: string;
    /** [lat, lon] of an area whose name is not its own (its lift's, or none): people can suggest one. */
    unnamed?: [number, number];
    /** A shorter name for the address, where the slug is long. */
    short?: string;
    /** west, south, east, north */
    box: [number, number, number, number];
    recordings: number;
    /** The latest winter, by the year it ends in. */
    last?: number;
    /** How many marked runs the area has. */
    marked: number;
    runs: ResortRun[];
    /** The marked runs that nobody has recorded; absent in files of older map builds. */
    missing?: MissingRun[];
    /** The colours of the marked runs recorded under the name of a run beside them. */
    beside?: Grade[];
    /** A lift pass over many ski areas: most of its runs are on their pages, so its own are not counted. */
    pass?: true;
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const text = (v: unknown): v is string => typeof v === 'string' && v !== ''
const nums = (v: unknown, n: number): boolean => Array.isArray(v) && v.length === n && v.every(num)

function parseRun(v: unknown): ResortRun[] {
    const r = (v ?? {}) as Record<string, unknown>
    const ok = text(r.name) && text(r.at) && nums(r.c, 2) && [r.len, r.avg, r.sections, r.steeper, r.rec].every(num)
        && (r.max === null || num(r.max))
        && graded(r.signed)
    return ok ? [v as ResortRun] : []
}

const graded = (v: unknown): v is Grade | null => v === null || v === 0 || v === 1 || v === 2

function parseMissing(v: unknown): MissingRun[] {
    const r = (v ?? {}) as Record<string, unknown>
    return text(r.name) && nums(r.c, 2) && graded(r.signed) ? [v as MissingRun] : []
}

/** The areas a page can be shown for; a row that is not whole is left out. */
export function parseResorts(json: unknown): Resort[] {
    const {format, resorts} = (json ?? {}) as {format?: unknown; resorts?: unknown}
    if (format !== 1 || !Array.isArray(resorts)) return []
    return resorts.flatMap((v: unknown): Resort[] => {
        const r = (v ?? {}) as Record<string, unknown>
        if (!text(r.id) || !text(r.slug) || !text(r.name) || !nums(r.box, 4) || !num(r.recordings) || !num(r.marked) || !Array.isArray(r.runs)) return []
        const runs = r.runs.flatMap(parseRun)
        return runs.length ? [{...v as Resort, runs, ...(Array.isArray(r.missing) ? {missing: r.missing.flatMap(parseMissing), beside: Array.isArray(r.beside) ? r.beside.filter((g): g is Grade => graded(g) && g !== null) : []} : {})}] : []
    })
}

/** How many of the marked runs somebody has recorded; known_runs in tools/area_pages.py counts the same for the shared links. */
export const knownRuns = (r: Resort): number => r.missing ? r.marked - r.missing.length : r.runs.length

const loads = new Map<string, Promise<Resort[]>>()

/** Loads once per address; a failed load is forgotten, so the next call tries again. */
export function loadResorts(url: string, fetchFn: typeof fetch = fetch): Promise<Resort[]> {
    const known = loads.get(url)
    if (known) return known
    const p = (async () => {
        const res = await fetchFn(url)
        if (!res.ok) throw new Error(`resorts ${res.status}`)
        return parseResorts(await res.json())
    })()
    loads.set(url, p)
    p.catch(() => { if (loads.get(url) === p) loads.delete(url) })
    return p
}

const holds = ([w, s, e, n]: Resort['box'], [lat, lon]: LatLon) => lon >= w && lon <= e && lat >= s && lat <= n
const size = ([w, s, e, n]: Resort['box']) => (e - w) * (n - s)

/** The area with this id or address; else the one of this name around the point, else the smallest one around it. */
export function resortBy(list: Resort[], by: {id?: string; slug?: string; name?: string; at?: LatLon}): Resort | null {
    if (by.slug !== undefined) return list.find(r => r.slug === by.slug!.toLowerCase() || r.short === by.slug!.toLowerCase()) ?? null
    const exact = by.id ? list.find(r => r.id === by.id) : undefined
    if (exact || !by.at) return exact ?? null
    const around = list.filter(r => holds(r.box, by.at!)).sort((a, b) => size(a.box) - size(b.box))
    return around.find(r => r.name.toLowerCase() === by.name?.toLowerCase()) ?? around[0] ?? null
}

/** The runs of one marked colour, the gentlest first. */
export function filterRuns(runs: ResortRun[], grade: Grade | 'all'): ResortRun[] {
    return runs.filter(r => grade === 'all' || r.signed === grade)
        .sort((a, b) => a.avg - b.avg || (a.max ?? 0) - (b.max ?? 0) || a.name.localeCompare(b.name))
}

export const gradesOf = (runs: ResortRun[]): Grade[] => ([0, 1, 2] as const).filter(g => runs.some(r => r.signed === g))

/** How many marked runs have a section steeper than their colour, how many have none, and how many are known from too
 *  few recordings to say. */
export function summary(runs: ResortRun[]): {within: number; steeper: number; few: number} {
    const marked = runs.filter(r => r.signed !== null)
    const few = marked.filter(r => r.rough).length
    const steeper = marked.filter(r => !r.rough && r.steeper > 0).length
    return {within: marked.length - few - steeper, steeper, few}
}

/** The address of an area's page (tools/area_pages.py makes it), which chats show with the area's own picture. */
export const resortUrl = (base: string, r: Pick<Resort, 'slug' | 'short'>): string => `${base}t/${r.short ?? r.slug}`

/** The area that the path /t/<name> asks for, or /t/<name>/en, which a chat shows in English; the first script of index.html makes it a `?terep=` for the app. */
export const parseResortPath = (path: string): string | null => /^\/t\/([a-z0-9-]{1,80})(?:\/en)?\/?$/i.exec(path)?.[1].toLowerCase() ?? null

/** The area an address asks for; null when it asks for none. */
export function parseResortLink(search: string): string | null {
    const slug = new URLSearchParams(search).get('terep')
    return slug && /^[a-z0-9-]{1,80}$/i.test(slug) ? slug.toLowerCase() : null
}

/** A screen taller than this many degrees shows countries, not a ski area. */
const FAR_DEG = 1.5

/** Whether an area is still what the map shows (`screen`: west, south, east, north). */
export function inSight([w, s, e, n]: Resort['box'], screen: [number, number, number, number]): boolean {
    const [sw, ss, se, sn] = screen
    return sn - ss <= FAR_DEG && w <= se && e >= sw && s <= sn && n >= ss
}
