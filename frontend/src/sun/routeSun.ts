// The sun on a planned way. The planner's network and the sun data are matched by place, because only the
// recorded areas number their stretches the same in both. A way is planned plain and with the shade counting more;
// the sunnier one is taken when it is clearly sunnier and not much longer.
import type {LatLon, Mode, Planned, RouteGraph} from '../route/graph'
import {trip, type TripOptions} from '../route/ways'
import type {RouteOk} from '../route/follow'
import {MORNING, addDays, localParts, localToDate} from './clock'
import {hourAt, type Forecast} from './forecast'
import type {SunBlock, SunResortInfo} from './format'
import {isSunlit} from './light'
import {sunPosition, type SunPos} from './position'

/** The sunnier way has at least this much more of its slopes in the sun ... */
export const MIN_GAIN = 0.1
/** ... and takes at most this much longer, in seconds. */
export const MAX_EXTRA_S = 600
/** ... and is not sunny only because it hardly skis: it has at least this much of the plain way's slopes, more sunny
 *  metres than it, and at most this much more walking, in seconds. */
const MIN_SKIED = 0.75
const MAX_WALK_S = 60
/** Of several such ways: a minute longer has to bring this much more sun. */
const PER_MINUTE = 0.02
/** How many times a minute in the shade counts, to look for such ways. */
const WEIGHTS = [2, 3, 5, 8]
/** Over this cloud cover (%) nothing is called sunny, as in light.ts. */
const THICK_CLOUD = 80

const NEAR_M = 60, STEP_M = 40, SLOT_MS = 600_000
const M_PER_DEG = 6371008.8 * Math.PI / 180

type LonLat = [number, number]

export interface SunField {
    info: SunResortInfo
    /** The nearest sun point within 60 m, or -1. */
    near(p: LonLat): number
    /** The sun reaches that point over the skyline then; clouds are not in this. */
    lit(sample: number, when: Date): boolean
    /** Cloud cover in %, null without a forecast for that hour. */
    cloud(when: Date): number | null
    /** The sun is over the horizon there. */
    up(when: Date): boolean
}

export function sunField(block: SunBlock, forecast: Forecast | null): SunField {
    const {info, lon, lat, horizon} = block
    const kLon = M_PER_DEG * Math.cos(info.lat * Math.PI / 180)
    // cells of 60 m: a point within 60 m is always in one of the nine around
    const cell = (x: number, y: number) => x * 0x100000 + y
    const cells = new Map<number, number[]>()
    const X = new Float64Array(lon.length), Y = new Float64Array(lon.length)
    for (let i = 0; i < lon.length; i++) {
        X[i] = (lon[i] - info.bbox[0]) * kLon
        Y[i] = (lat[i] - info.bbox[1]) * M_PER_DEG
        const key = cell(Math.floor(X[i] / NEAR_M), Math.floor(Y[i] / NEAR_M))
        const list = cells.get(key)
        if (list) list.push(i); else cells.set(key, [i])
    }
    const suns = new Map<number, SunPos>()
    const sun = (when: Date) => {
        const slot = Math.floor(when.getTime() / SLOT_MS)
        let pos = suns.get(slot)
        if (!pos) { pos = sunPosition(new Date(slot * SLOT_MS), info.lat, info.lon); suns.set(slot, pos) }
        return pos
    }
    return {
        info,
        near([x0, y0]) {
            const x = (x0 - info.bbox[0]) * kLon, y = (y0 - info.bbox[1]) * M_PER_DEG
            const cx = Math.floor(x / NEAR_M), cy = Math.floor(y / NEAR_M)
            let best = -1, bestD = NEAR_M * NEAR_M
            for (let i = cx - 1; i <= cx + 1; i++) for (let j = cy - 1; j <= cy + 1; j++) for (const s of cells.get(cell(i, j)) ?? []) {
                const d = (X[s] - x) ** 2 + (Y[s] - y) ** 2
                if (d <= bestD) { bestD = d; best = s }
            }
            return best
        },
        lit: (sample, when) => isSunlit(horizon, sample, sun(when)),
        cloud: when => {
            const {ymd, minutes} = localParts(when, info.tz)
            return hourAt(forecast, ymd, minutes)?.cloud ?? null
        },
        up: when => sun(when).elevation > 0,
    }
}

const metres = (a: LonLat, b: LonLat) =>
    Math.hypot((b[0] - a[0]) * Math.cos((a[1] + b[1]) / 2 * Math.PI / 180), b[1] - a[1]) * M_PER_DEG

/** A line as the middles of its pieces of at most 40 m, each with its length. */
function pieces(coords: LonLat[]): {at: LonLat; m: number}[] {
    const out: {at: LonLat; m: number}[] = []
    for (let i = 1; i < coords.length; i++) {
        const [a, b] = [coords[i - 1], coords[i]]
        const len = metres(a, b), n = Math.max(1, Math.ceil(len / STEP_M))
        for (let k = 0; k < n; k++) {
            const f = (k + 0.5) / n
            out.push({at: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], m: len / n})
        }
    }
    return out
}

/** The metres of the slopes, those the sun data knows, and those in the sun when the skier gets there. */
function measure(r: RouteOk, field: SunField, depart: Date): {all: number; known: number; lit: number} {
    let all = 0, known = 0, lit = 0
    for (const s of r.steps) {
        if (s.kind !== 'ski') continue
        const ps = pieces(s.coords)
        const total = ps.reduce((n, p) => n + p.m, 0)
        let done = 0
        for (const p of ps) {
            const when = new Date(depart.getTime() + (s.startOffset + (total > 0 ? (done + p.m / 2) / total : 0) * s.time) * 1000)
            done += p.m
            const sample = field.near(p.at)
            if (sample < 0) continue
            known += p.m
            if (field.lit(sample, when) && (field.cloud(when) ?? 0) <= THICK_CLOUD) lit += p.m
        }
        all += total
    }
    return {all, known, lit}
}

/** How much of the way's slopes is in the sun, 0 to 1; null when the sun data knows less than half of them. */
export function litShare(r: RouteOk, field: SunField, depart: Date): number | null {
    return shareOf(measure(r, field, depart))
}

/** Every slope of the way is under thick cloud when the skier gets there. */
const clouded = (r: RouteOk, field: SunField, when: Date) => r.steps.every(s => s.kind !== 'ski'
    || (field.cloud(new Date(when.getTime() + (s.startOffset + s.time / 2) * 1000)) ?? 0) > THICK_CLOUD)

/** litShare() as something to say beside a way: null as well under thick cloud and when the sun is down. */
export function sunOn(r: RouteOk, field: SunField, when: Date): number | null {
    return !field.up(when) || clouded(r, field, when) ? null : litShare(r, field, when)
}

const shareOf = ({all, known, lit}: ReturnType<typeof measure>) => known > 0 && known * 2 >= all ? lit / known : null
const walked = (r: RouteOk) => r.steps.reduce((n, s) => s.kind === 'walk' ? n + s.time : n, 0)

/** `day`: the time the way was chosen for when the sun is down now. `share`: 0 to 1; `plain`: the same
 *  on the way without the switch, and `instead` is that way. `extra`: seconds. */
export type SunAnswer =
    | {kind: 'sunnier'; share: number; plain: number; instead: RouteOk; extra: number; day: Date | null}
    | {kind: 'same'; share: number; day: Date | null}
    | {kind: 'cloud'; day: Date | null}
    | {kind: 'unknown'}

/** The time the sun counts for: now, or ten in the morning of the next day with sun. */
function sunTime(field: SunField, depart: Date): {when: Date; day: Date | null} {
    if (field.up(depart)) return {when: depart, day: null}
    const {ymd, minutes} = localParts(depart, field.info.tz)
    const day = localToDate(field.info.tz, minutes < MORNING ? ymd : addDays(ymd, 1), MORNING)
    return {when: day, day}
}

/** How much more a slope counts than its time: 1 in the sun, `weight` in the shade, half way where nothing is known. */
function shadeFactor(g: RouteGraph, field: SunField, when: Date, weight: number, samples: Map<number, number[]>) {
    const memo = new Map<string, number>()
    return (edge: number, startOffset: number): number => {
        const t = when.getTime() + startOffset * 1000
        const key = `${edge}:${Math.floor(t / SLOT_MS)}`
        let f = memo.get(key)
        if (f === undefined) {
            let near = samples.get(edge)
            if (!near) {
                const e = g.edges[edge]
                near = e.geom < 0 ? [] : pieces(g.geoms[e.geom]).map(p => field.near(p.at)).filter(s => s >= 0)
                samples.set(edge, near)
            }
            const at = new Date(t)
            const shade = near.length ? near.filter(s => !field.lit(s, at)).length / near.length : 0.5
            f = 1 + (weight - 1) * shade
            memo.set(key, f)
        }
        return f
    }
}

/** The way that prefers sunny slopes, and what to say about it; the plain way when there is no better one. `plain`: the
 *  way without the switch, which is the same one unless a sunnier was found. */
export function sunRoute(g: RouteGraph, from: LatLon, to: LatLon, mode: Mode, opts: TripOptions, field: SunField, depart: Date):
    Planned & {plain: Planned; sun: SunAnswer | null} {
    const first = trip(g, from, to, mode, opts), plain = first.result
    const same = (sun: SunAnswer | null) => ({...first, plain: first, sun})
    if (!plain.ok || !plain.steps.some(s => s.kind === 'ski')) return same(null)
    const {when, day} = sunTime(field, depart)
    const has = measure(plain, field, when)
    const share = shareOf(has)
    if (share === null) return same({kind: 'unknown'})
    if (clouded(plain, field, when)) return same({kind: 'cloud', day})
    let best: {way: Planned; total: number; share: number; worth: number} | null = null
    const samples = new Map<number, number[]>()
    for (const weight of WEIGHTS) {
        const way = trip(g, from, to, mode, {...opts, factor: shadeFactor(g, field, when, weight, samples)}), r = way.result
        if (!r.ok || r.total > plain.total + MAX_EXTRA_S) continue
        if (walked(r) > walked(plain) + MAX_WALK_S) continue
        const m = measure(r, field, when), s = shareOf(m)
        if (s === null || s < share + MIN_GAIN || m.all < has.all * MIN_SKIED || m.lit <= has.lit) continue
        const worth = s - PER_MINUTE * (r.total - plain.total) / 60
        if (!best || worth > best.worth) best = {way, total: r.total, share: s, worth}
    }
    if (!best) return same({kind: 'same', share, day})
    return {...best.way, plain: first, sun: {kind: 'sunnier', share: best.share, plain: share, instead: plain, extra: Math.max(0, best.total - plain.total), day}}
}
