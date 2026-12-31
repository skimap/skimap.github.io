// When to leave for home: one search backwards from home gives, for every place at once, the latest moment to be there and
// still make every lift on the way. A wrong time can leave somebody on the wrong side of a mountain, so it always has time to
// spare in it, and what it guesses it says. Times are seconds of the day.
import {ACROSS_M, cut, EDGE_SNAP_M, edgesNear, GRADE_LIMIT, Heap, LIFT, LONGEST_CLIMB_M, metres, NODE_SNAP_M, onFoot, SKI, timesFrom, type LatLon, type RouteGraph, type Step} from './graph'

/** `slack`: how many times longer than planned; `queue`: seconds before each lift; `margin`: seconds before its last ride. */
export interface Spare {slack: number; queue: number; margin: number}
export const spareFor = (ownSpeed: boolean): Spare => ({slack: ownSpeed ? 1.25 : 1.5, queue: 300, margin: 600})
/** Only to know when it is too late. Never shown: people would plan with it. */
export const NOTHING_SPARE: Spare = {slack: 1, queue: 0, margin: 0}

const clock = (h: number, m = 0) => h * 3600 + m * 60
/** What a lift counts with when nobody knows when it stops: the earliest last ride among those that are known. */
export const UNKNOWN_LAST = clock(15, 30)
/** Nobody should be on the slopes later. */
const DAY_END = clock(17, 30)

export interface LastRide {at: number; known: 'list' | 'typed' | 'guess'}
export interface HomePlan {
    spare: Spare
    last: (lines: readonly string[] | undefined) => LastRide
    /** Edges that are reported closed. */
    shut?: ReadonlySet<number>
}

/** A home may lie away from the slopes; the walk there is no matter of a last lift. */
const HOME_FAR_M = 3000
/** On a lift rather than on the slope under it. */
const ON_LIFT_M = 25, STATION_M = 50
const SHORT_WALK_M = 25

export interface HomeTimes {
    /** For each node the latest moment to be there, -Infinity without a way home. */
    by: Float64Array
    /** The edge to take from there: ARRIVED at the last one, ALONG for home beside the slope that begins there. */
    next: Int32Array
    /** Home beside a slope: how far down that is. */
    end: {edge: number; frac: number} | null
    home: LatLon
    plan: HomePlan
}
const ARRIVED = -1, ALONG = -2

const into = new WeakMap<RouteGraph['edges'], {start: Int32Array; edges: Int32Array}>()
/** The edges that lead to each node. */
function edgesInto(g: RouteGraph) {
    let x = into.get(g.edges)
    if (!x) {
        const start = new Int32Array(g.nodes.length + 1), edges = new Int32Array(g.edges.length)
        for (const e of g.edges) start[e.to + 1]++
        for (let i = 0; i < g.nodes.length; i++) start[i + 1] += start[i]
        const at = start.slice()
        g.edges.forEach((e, i) => { edges[at[e.to]++] = i })
        into.set(g.edges, x = {start, edges})
    }
    return x
}

const lonLat = ([lat, lon]: LatLon): [number, number] => [lon, lat]
const latLon = ([lon, lat]: [number, number]): LatLon => [lat, lon]

/** Seconds that a slope or a walk counts. Straight over the snow is the last resort, as in the planner. */
const counts = (e: {kind: number; time: number; quick?: number}, {slack}: Spare) =>
    slack > 1 && e.kind !== SKI ? Math.max(e.quick ?? 0, e.time * slack) : e.time * slack

/** Null: no slope or lift is near enough to this home. */
export function timesHome(g: RouteGraph, home: LatLon, plan: HomePlan): HomeTimes | null {
    const {spare, last, shut} = plan
    const by = new Float64Array(g.nodes.length).fill(-Infinity), next = new Int32Array(g.nodes.length).fill(ARRIVED), heap = new Heap()
    const reach = (node: number, t: number, edge: number) => { if (t > by[node]) { by[node] = t; next[node] = edge; heap.push(-t, node) } }

    const far = g.nodes.map(n => metres(lonLat(home), n)), nearest = far.reduce((a, b) => Math.min(a, b), Infinity)
    const slope = edgesNear(g, home, EDGE_SNAP_M).find(n => g.edges[n.edge].kind === SKI)
    if (nearest > HOME_FAR_M && !slope) return null
    const within = slope || nearest <= NODE_SNAP_M ? NODE_SNAP_M : Math.min(HOME_FAR_M, nearest + NODE_SNAP_M)
    // the walk from the last station counts as time only: there is no other way to it
    far.forEach((m, i) => { if (m <= within) reach(i, DAY_END - onFoot(m).time * spare.slack, ARRIVED) })
    const end = slope && g.edges[slope.edge].len > 0 ? {edge: slope.edge, frac: slope.along / g.edges[slope.edge].len} : null
    if (end && !shut?.has(end.edge)) reach(g.edges[end.edge].from, DAY_END - counts(g.edges[end.edge], spare) * end.frac, ALONG)

    const {start, edges} = edgesInto(g)
    while (heap.size) {
        const [neg, v] = heap.pop()
        if (-neg < by[v]) continue
        for (let k = start[v]; k < start[v + 1]; k++) {
            const i = edges[k], e = g.edges[i]
            if (shut?.has(i) || (e.up !== undefined && (shut?.has(e.up) || e.len > LONGEST_CLIMB_M))) continue
            reach(e.from, e.kind === LIFT ? Math.min(by[v] - e.time, last(e.lines).at - spare.margin) - spare.queue : by[v] - counts(e, spare), i)
        }
    }
    return {by, next, end, home, plan}
}

export interface HomeLift {name: string | null; /** the latest moment to be at its bottom station */ by: number; last: LastRide}
export interface WayHome {
    /** The latest moment to leave, with time to spare. */
    by: number
    /** Seconds that it takes as planned. */
    secs: number
    lifts: HomeLift[]
    steps: Step[]
    /** Its lifts and slopes (edgeKey), for the planner to keep to. */
    keys: string[]
    /** Where the network ends, and metres on foot from there. */
    ends: LatLon; walk: number
    black: boolean
}

/** An edge by its place: the planner may have loaded other areas beside this one. */
export const edgeKey = (g: RouteGraph, i: number): string => {
    const e = g.edges[i]
    return `${e.kind}|${g.nodes[e.from]}|${g.nodes[e.to]}|${Math.round(e.len)}`
}

interface Begin {by: number; node: number; /** the part of an edge that leads there */ piece?: {edge: number; from: number}; walk?: number; /** home lies on the same slope */ straight?: boolean}

/** The way home from a place; null when there is none. `moving`: it is a person's position, who may be riding a lift. */
export function wayFrom(g: RouteGraph, h: HomeTimes, at: LatLon, moving = false): WayHome | null {
    const {spare, last} = h.plan
    const near = edgesNear(g, at, EDGE_SNAP_M), slope = near.find(n => g.edges[n.edge].kind === SKI)
    const share = (n: {edge: number; along: number}) => g.edges[n.edge].len > 0 ? n.along / g.edges[n.edge].len : 0
    let best: Begin | null = null
    const offer = (b: Begin) => { if (b.by > (best?.by ?? -Infinity)) best = b }
    if (slope) {
        const e = g.edges[slope.edge], from = share(slope)
        offer({by: h.by[e.to] - counts(e, spare) * (1 - from), node: e.to, piece: {edge: slope.edge, from}})
        if (h.end?.edge === slope.edge && h.end.frac >= from) offer({by: DAY_END - counts(e, spare) * (h.end.frac - from), node: e.to, piece: {edge: slope.edge, from}, straight: true})
    }
    g.nodes.forEach((n, node) => {
        if (h.by[node] === -Infinity) return
        const walk = metres(lonLat(at), n)
        if (walk <= (slope ? ACROSS_M : NODE_SNAP_M)) offer({by: h.by[node] - onFoot(walk).time * spare.slack, node, walk})
    })
    const lift = moving ? near.find(n => g.edges[n.edge].kind === LIFT && !g.edges[n.edge].down) : undefined
    if (lift && lift.dist <= ON_LIFT_M && lift.along > STATION_M && (!slope || lift.dist < slope.dist)) {
        // The slope under a lift is not where they are, unless they only cross there: the earlier of the two is the careful one.
        const e = g.edges[lift.edge], ride = h.by[e.to] - e.time * (1 - share(lift))
        if (ride > -Infinity && (!best || ride < (best as Begin).by)) best = {by: ride, node: e.to, piece: {edge: lift.edge, from: share(lift)}}
    }
    const begin = best as Begin | null
    if (!begin || begin.by === -Infinity) return null

    const way: WayHome = {by: begin.by, secs: 0, lifts: [], steps: [], keys: [], ends: at, walk: 0, black: false}
    const add = (edge: number, f0: number, f1: number) => {
        if (f1 - f0 < 1e-3) return
        const e = g.edges[edge], time = e.time * (f1 - f0), coords = cut(g, edge, f0, f1)
        way.steps.push({kind: e.kind === LIFT ? 'lift' : e.kind === SKI ? 'ski' : 'walk', name: e.name, time, grade: e.kind === SKI ? e.grade : null, coords, startOffset: way.secs,
            est: e.est, run: e.run, runGrade: g.runs[e.run]?.grade ?? null, ...(e.down ? {down: true} : {})})
        way.secs += time
        way.keys.push(edgeKey(g, edge))
        way.black ||= e.kind === SKI && (e.grade ?? 0) > GRADE_LIMIT.red
    }
    const onSnow = (a: [number, number], b: [number, number]) => {
        const long = metres(a, b), time = onFoot(long).time
        if (long >= SHORT_WALK_M) way.steps.push({kind: 'walk', name: null, time, grade: null, coords: [a, b], startOffset: way.secs, est: false, run: -1, runGrade: null})
        way.secs += time
        return long
    }
    if (begin.piece) add(begin.piece.edge, begin.piece.from, begin.straight ? h.end!.frac : 1)
    else onSnow(lonLat(at), g.nodes[begin.node])
    let u = begin.node, before = -1
    while (!begin.straight && h.next[u] >= 0) {
        const i = h.next[u], e = g.edges[i]
        // a lift with a middle station is one lift
        if (e.kind === LIFT && !(before >= 0 && g.edges[before].kind === LIFT && g.edges[before].name === e.name)) way.lifts.push({name: e.name, by: h.by[u], last: last(e.lines)})
        else if (e.kind === LIFT) { const l = way.lifts[way.lifts.length - 1], own = last(e.lines); if (own.at < l.last.at) l.last = own }
        add(i, 0, 1)
        before = i
        u = e.to
    }
    if (!begin.straight && h.next[u] === ALONG) add(h.end!.edge, 0, h.end!.frac)
    const alongside = begin.straight || h.next[u] === ALONG
    way.ends = alongside ? h.home : latLon(g.nodes[u])
    if (!alongside) way.walk = onSnow(g.nodes[u], lonLat(h.home))
    return way
}

/** What is rounded is rounded to the careful side. */
export const floor5 = (s: number): number => Math.floor(s / 300) * 300

/** none: no lift on the way. soon: half an hour before. now: the shown time is past. late: not even with nothing to spare. */
export type HomeState = 'none' | 'fine' | 'soon' | 'now' | 'late'
const SOON_S = 1800
/** From 21:00 to 6:00 nobody is late: they look at the next day. */
const awake = (now: number) => now >= clock(6) && now < clock(21)

/** `hard`: the latest moment with NOTHING_SPARE; asked for only when it matters. */
export function stateOf(way: WayHome, hard: () => number, now: number): HomeState {
    if (!way.lifts.length) return 'none'
    const by = floor5(way.by)
    if (!awake(now) || now < by - SOON_S) return 'fine'
    return now < by ? 'soon' : now <= hard() ? 'now' : 'late'
}

/** The lowest place that can be reached without a lift; `lift`: the name is that of a lift which begins there. Null: the place is as low as it gets, or off the network. */
export function lowestWithout(g: RouteGraph, at: LatLon): {at: LatLon; secs: number; name: string | null; lift: boolean} | null {
    const z = g.z, times = z?.length ? timesFrom(g, at, 'fastest', true) : null
    if (!z || !times) return null
    const height = (i: number) => z[i] ?? Infinity, there = g.nodes.map((_, i) => i).filter(i => times[i] < Infinity && height(i) < Infinity)
    const from = there.reduce((a, b) => times[b] < times[a] ? b : a, there[0]), low = there.reduce((m, i) => Math.min(m, height(i)), Infinity)
    if (!there.length || low > height(from) - LOWER_M) return null
    const node = there.filter(i => height(i) <= low + LOWER_M).reduce((a, b) => times[b] < times[a] ? b : a)
    const lift = g.edges.find(e => e.kind === LIFT && !e.down && e.name !== null && metres(g.nodes[e.from], g.nodes[node]) <= NODE_SNAP_M)
    return {at: latLon(g.nodes[node]), secs: times[node], name: lift?.name ?? g.edges.find(e => e.kind === SKI && e.to === node && e.name !== null)?.name ?? null, lift: !!lift}
}
const LOWER_M = 30
