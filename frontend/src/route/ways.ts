// Ways through stops and around avoided places, and other ways to choose from. The search between two points is graph.ts;
// here the legs are put together, places are turned into closed edges, and the search is asked again for a way that differs.
import {ALL_WALKS, edgesNear, isLift, isSlope, outEdges, planned, tooSteep, type LatLon, type Mode, type PassedStop, type Planned, type RouteGraph, type RouteOptions, type RouteResult, type Step} from './graph'
import type {RouteOk} from './follow'

export const MAX_STOPS = 5
export const MAX_AVOIDED = 5
export const MAX_WAYS = 3
/** The breaks to choose from at a stop, in minutes. */
export const BREAKS = [15, 30, 45, 60, 90]

/** slope: every slope within 50 m; lift: that lift; run: a whole slope, chosen by its name. */
export type AvoidKind = 'slope' | 'lift' | 'run'
export interface Avoided {at: LatLon; kind: AvoidKind}
export interface TripOptions extends RouteOptions {
    stops?: LatLon[]
    /** Minutes of break at each of the stops. */
    pauses?: number[]
    /** The stops are only points on the way: a slope that goes on past one stays one step. */
    through?: boolean
}
/** `used`: the seconds spent on each edge, in the order of the way. */
export interface Way {result: RouteOk; used: Map<number, number>}

type LonLat = [number, number]

const NEAR_M = 50
/** Slopes of one name are one slope this far around: the same number may be another slope in the next valley. */
const SAME_NAME_M = 3000
const M_PER_DEG = 6371008.8 * Math.PI / 180
/** As in graph.ts: a shorter walk is none. */
const SHORT_WALK_M = 25

const metres = (a: LonLat, b: LonLat) =>
    Math.hypot((b[0] - a[0]) * Math.cos((a[1] + b[1]) / 2 * Math.PI / 180), b[1] - a[1]) * M_PER_DEG

/** What is meant by a tap that hit no card: the nearest lift or slope. Null: there is none within 50 m. */
export function avoidedAt(g: RouteGraph, at: LatLon): Avoided | null {
    const near = edgesNear(g, at, NEAR_M)[0]
    return near ? {at, kind: isLift(g, near.edge) ? 'lift' : 'slope'} : null
}

/** The edges that one avoided place closes. */
export function closedBy(g: RouteGraph, {at, kind}: Avoided): number[] {
    const near = edgesNear(g, at, NEAR_M).map(n => n.edge)
    if (kind === 'slope') return near.filter(e => isSlope(g, e))
    const one = near.find(e => kind === 'lift' ? isLift(g, e) : isSlope(g, e))
    if (one === undefined) return []
    const {run, from, to, kind: what, name} = g.edges[one]
    const here: LonLat = [at[1], at[0]]
    return g.edges.flatMap((e, i) => {
        if (e.kind !== what) return []
        if (i === one || (run >= 0 && e.run === run)) return [i]
        if (kind === 'lift') return run < 0 && e.from === to && e.to === from ? [i] : []
        return name !== null && e.name === name && metres(here, g.nodes[e.from]) <= SAME_NAME_M ? [i] : []
    })
}

/** What the avoided place is called. */
export function avoidedName(g: RouteGraph, a: Avoided): string | null {
    const lift = a.kind === 'lift'
    const near = edgesNear(g, a.at, NEAR_M).find(n => isLift(g, n.edge) === lift && g.edges[n.edge].name !== null)
    return near ? g.edges[near.edge].name : null
}

export function closedEdges(g: RouteGraph, avoided: Avoided[]): Set<number> {
    return new Set(avoided.flatMap(a => closedBy(g, a)))
}

const kept = new WeakMap<RouteGraph, RouteGraph>()

/** The network without the ski routes that no machine prepares; the same one where there are none. */
export function groomed(g: RouteGraph): RouteGraph {
    let r = kept.get(g)
    if (r) return r
    const now = new Map<number, number>()
    g.edges.forEach((e, i) => { if (!e.wild) now.set(i, now.size) }) // the walk up a wild slope is as wild
    if (now.size === g.edges.length) r = g
    else {
        const edges = [...now.keys()].map(i => {
            const e = g.edges[i]
            return {...e, ...(e.up === undefined ? {} : {up: now.get(e.up)}), ...(e.back === undefined ? {} : {back: now.get(e.back)})}
        })
        r = {...g, edges, ...outEdges(g.nodes.length, edges)}
    }
    kept.set(g, r)
    return r
}

/** One slope in two steps, made one again. */
const joined = (a: Step, b: Step): Step => ({...a, time: a.time + b.time, coords: [...a.coords, ...b.coords.slice(1)], est: a.est || b.est,
    grade: a.grade === null || b.grade === null ? a.grade ?? b.grade : Math.max(a.grade, b.grade),
    ...(a.steep === undefined && b.steep === undefined ? {} : {steep: Math.max(a.steep ?? 0, b.steep ?? 0)})})

const lengthOf = (s: Step) => s.coords.reduce((n, c, i) => i ? n + metres(s.coords[i - 1], c) : 0, 0)

/** planned() through the stops, in their order. */
export function trip(g: RouteGraph, from: LatLon, to: LatLon, mode: Mode, {stops = [], pauses = [], through, ...opts}: TripOptions = {}): Planned {
    if (!stops.length) return planned(g, from, to, mode, opts)
    const steps: Step[] = [], passed: PassedStop[] = [], used = new Map<number, number>()
    let time = 0, resting = 0, lifts = 0, steepest: number | null = null, steepestEst = false
    let here = from
    const targets = [...stops, to]
    for (let leg = 0; leg < targets.length; leg++) {
        const more = {...opts, later: (opts.later ?? 0) + time}
        let p = planned(g, here, targets[leg], mode, more)
        // The slope that led here may end nowhere, while the stop itself is beside another one.
        if (!p.result.ok && leg > 0) p = planned(g, targets[leg - 1], targets[leg], mode, more)
        const r: RouteResult = p.result
        if (!r.ok) return {result: {...r, leg}, used: new Map()}
        const end = steps[steps.length - 1]?.coords.slice(-1)[0], begin = r.steps[0]?.coords[0]
        const gap = end && begin ? metres(end, begin) : 0
        if (gap > SHORT_WALK_M) {
            steps.push({kind: 'walk', name: null, time: gap, grade: null, coords: [end, begin], startOffset: time, est: false, run: -1, runGrade: null})
            time += gap
        }
        r.steps.forEach((s, i) => {
            const before = steps[steps.length - 1]
            if (through && i === 0 && before?.kind === 'ski' && s.kind === 'ski' && s.run === before.run) {
                for (const p of passed) if (p.step === steps.length) Object.assign(p, {step: steps.length - 1, along: lengthOf(before)})
                steps[steps.length - 1] = joined(before, s)
            }
            else steps.push({...s, startOffset: s.startOffset + time})
        })
        for (const [e, t] of p.used) used.set(e, (used.get(e) ?? 0) + t)
        time += r.total
        lifts += r.lifts
        if (r.steepest !== null && (steepest === null || r.steepest > steepest)) { steepest = r.steepest; steepestEst = r.steepestEst }
        if (leg < stops.length) {
            const pause = (pauses[leg] ?? 0) * 60
            passed.push({step: steps.length, at: time, ...(pause ? {pause} : {})})
            time += pause
            resting += pause
        }
        const last = r.steps[r.steps.length - 1]?.coords.slice(-1)[0]
        here = last ? [last[1], last[0]] : targets[leg]
    }
    return {result: {ok: true, steps, total: time, lifts, steepest, steepestEst, stops: passed, ...(resting ? {pause: resting} : {})}, used}
}

export const asWay = (p: Planned): Way | null => p.result.ok ? {result: p.result, used: p.used} : null

/** The same way as long as it takes the same edges: the start may move along the first of them. */
export const wayKey = (w: Way): string => [...w.used.keys()].join('-')

/** How much more a stretch counts for each time a way has used it. */
const AGAIN = 1.4
const TRIES = 6
const NEW_SHARE = 0.3, NEW_S = 120
const LONGER = 1.4, LONGER_S = 300, LONGEST_S = 1200, WALK_S = 120
/** So much less on foot, in seconds, makes a way worth choosing for that alone. */
const LESS_WALK_S = 60

/** The seconds on foot. */
export const walked = (r: RouteOk) => r.steps.reduce((n, s) => s.kind === 'walk' ? n + s.time : n, 0)
/** The seconds without the breaks. */
export const moving = (r: RouteOk) => r.total - (r.pause ?? 0)
const walksLess = (w: Way, than: Way) => walked(w.result) <= walked(than.result) - LESS_WALK_S
/** `w` does not take too long to show beside `first`. */
const inTime = (w: Way, first: Way, less: boolean) => {
    const total = moving(first.result)
    return moving(w.result) <= (less ? total + LONGEST_S : Math.min(total + LONGEST_S, Math.max(total * LONGER, total + LONGER_S)))
}
const ridesDown = (r: RouteOk) => r.steps.filter(s => s.down).length

/** Enough of `w` is on stretches that `kept` does not use. */
function differs(w: Way, kept: Way): boolean {
    let all = 0, fresh = 0
    for (const [e, t] of w.used) { all += t; if (!kept.used.has(e)) fresh += t }
    return fresh >= Math.max(NEW_S, all * NEW_SHARE)
}

/** `w` is worth showing beside the kept ways; the first of them is the one to measure by. */
export function worthShowing(w: Way, kept: Way[]): boolean {
    const [first] = kept, less = kept.every(k => walksLess(w, k))
    return inTime(w, first, less) && walked(w.result) <= walked(first.result) + WALK_S
        && ridesDown(w.result) <= ridesDown(first.result) && (less || kept.every(k => differs(w, k)))
}

/** Looks for other ways than `known` (the first is the one that is chosen). Every try is a turn: it gives a new way, or
 *  null when that try found none worth showing. Beside the quickest way the first try is the one with less walking. */
export function* otherWays(g: RouteGraph, from: LatLon, to: LatLon, mode: Mode, opts: TripOptions, known: Way[]): Generator<Way | null, void> {
    const kept = [...known], times = new Map<number, number>()
    const note = (w: Way) => { for (const e of w.used.keys()) times.set(e, (times.get(e) ?? 1) * AGAIN) }
    const quickest = Math.min(...known.map(w => w.result.total))
    const over = (w: Way) => w.result.steps.some(s => tooSteep(s, mode)), keeps = known.length > 0 && !over(known[0])
    kept.forEach(note)
    for (let i = mode === 'fastest' ? -1 : 0; i < TRIES && kept.length < MAX_WAYS; i++) {
        const w = asWay(trip(g, from, to, mode, {...opts, lessWalking: ALL_WALKS, ...(i < 0 ? {} : {weight: e => times.get(e) ?? 1})}))
        if (!w) return
        note(w)
        // a quicker one goes further over the open snow, or "Fastest" would have it
        const good = worthShowing(w, kept) && (mode !== 'fastest' || w.result.total >= quickest) && !(keeps && over(w))
        if (good) kept.push(w)
        yield good ? w : null
    }
}

/** How much more a stretch off the chosen way counts, on the way back to it. */
const OFF_IT = 4
/** ...and off a way that has to be kept to. */
const NEVER_OFF_IT = 40

/** From where the skier is now, on along the chosen way: it stays the chosen one, unless that has become much longer
 *  than `plain`. `keep`: also then (the way home, where the quicker one goes over a lift that stops sooner). */
export function backTo(g: RouteGraph, from: LatLon, to: LatLon, mode: Mode, opts: TripOptions, chosen: ReadonlySet<number>, plain: Way, keep = false): Way {
    const w = asWay(trip(g, from, to, mode, {...opts, lessWalking: e => !chosen.has(e), weight: e => chosen.has(e) ? 1 : keep ? NEVER_OFF_IT : OFF_IT}))
    return w && (keep || inTime(w, plain, walksLess(w, plain))) ? w : plain
}

/** The lines of the closed edges, to draw them. */
export function closedLines(g: RouteGraph, closed: ReadonlySet<number>): LonLat[][] {
    const geoms = new Set([...closed].map(e => g.edges[e].geom).filter(i => i >= 0))
    return [...geoms].map(i => g.geoms[i])
}
