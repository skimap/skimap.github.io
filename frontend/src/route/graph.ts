// The in-browser router over routes.json (lifts and recorded descents, built by tools/routes.py):
// Dijkstra on time, with easier modes, partial edges for points snapped onto a descent, and the
// lift-closing check. Coordinates in steps are [lon, lat] (GeoJSON order); LatLon is [lat, lon].

/** The grade limit. "No lifts" is a separate option (RouteOptions), so it keeps the limit. "Fastest" is the quickest way; with
 *  the other two, and with `lessWalking`, skiing comes before walking. */
export type Mode = 'fastest' | 'blue' | 'red'
export interface RouteOptions {
    noLifts?: boolean
    /** How many times its time a slope counts in the search (at least 1), for the moment the skier gets to it, in
     *  seconds from departure. The answer still tells the true times. */
    factor?: (edge: number, startOffset: number) => number
    /** Closed edges: never part of the way, except that somebody who stands on one may leave it at its end. */
    avoid?: ReadonlySet<number>
    /** How many times its cost any edge counts in the search (at least 1), to look for another way. */
    weight?: (edge: number) => number
    /** "Fastest" only: the walks (their edges) that count as many times their time, as with the other modes; ALL_WALKS: every one. */
    lessWalking?: (edge: number) => boolean
    /** Seconds from departure at which this way begins, for `factor`. */
    later?: number
}
export const ALL_WALKS = () => true
/** % max steepness, the site's limits: above red is black. */
export const GRADE_LIMIT = {blue: 25, red: 40}

export type LatLon = [number, number]
type LonLat = [number, number]

export const LIFT = 0, SKI = 1, WALK = 2
/** Riding a gondola down counts this much more, in seconds, when ways are compared: it is for where no slope leads. */
const DOWN_COST_S = 3600
/** With a limit, a slope whose steepest 100 m are over it counts this much more for every point over, in seconds, when ways
 *  are compared: they are gone around where another way exists, and stay in the way where none does. */
const STEEP_COST_S = 180
const STEEP_PART_M = 100
/** A walk shorter than this is no step of its own: a position is not known better. */
const SHORT_WALK_M = 25
export const NODE_SNAP_M = 300
export const EDGE_SNAP_M = 100
/** walking pace in ski boots, m/s, and the seconds that every metre climbed on foot adds */
const WALK_MPS = 1
const CLIMB_S = 6
/** Where skiing comes first: when ways are compared, a second on foot counts as this many, one spent climbing as twice as many. */
const ON_FOOT = 5
const CLIMBING = 2 * ON_FOOT
/** Straight across the snow is for the few steps between a slope and a lift. Each metre beyond these counts this much
 *  more, in seconds: a way along the slopes wins, and only where there is none a longer one is left. */
export const ACROSS_M = 60
const ACROSS_COST_S = 10
/** Nobody walks up a slope steeper than this (%), the limit of a blue one... */
const CLIMB_GRADE = 25
/** ...nor up a slope for longer than this, in metres: then there is no way. */
export const LONGEST_CLIMB_M = 200
const M_PER_DEG = 6371008.8 * Math.PI / 180

export interface RouteGraph {
    /** [lon, lat] */
    nodes: LonLat[]
    ids: string[]
    edges: {from: number; to: number; kind: number; time: number; max: number | null; avg: number | null;
        n: number; name: string | null; geom: number;
        /** the typical grade (the 80th percentile over 50 m stretches); the max when the build has none */
        grade: number | null
        /** the grade is estimated (format 2) */
        est: boolean
        /** index into runs; -1 when none (walks, and every edge of format 1) */
        run: number
        /** metres along the geometry */
        len: number
        /** a lift ridden down (a gondola, cable car or funicular) */
        down?: boolean
        /** a slope: the grade of its steepest 100 m, which `grade` may hide, and the metres from its start to them */
        steep?: {grade: number; from: number}
        /** walks: the seconds this counts when ways are compared: where skiing comes first, and for the quickest way */
        cost?: number
        quick?: number
        /** a walk up a slope, along its line: the slope's edge */
        up?: number
        /** a slope: the edge of the walk up it */
        back?: number
        /** the lifts and slopes of the map that it is made of: the beginnings of their ids (status/status.ts, ID_LENGTH) */
        lines?: readonly string[]
        /** a ski route that no machine prepares */
        wild?: boolean}[]
    /** format 2: the run each edge belongs to; empty in format 1 */
    runs: {label: string | null; grade: number | null}[]
    geoms: LonLat[][]
    /** per geometry: cumulative metres along it (same length as the geometry) */
    cum: number[][]
    /** outgoing edge indices of node i are out[outStart[i] .. outStart[i + 1]) */
    outStart: Int32Array
    out: Int32Array
    /** metres above the sea of each node, where the build knows it */
    z?: (number | null)[]
}

export function metres(a: LonLat, b: LonLat): number {
    const k = Math.cos((a[1] + b[1]) / 2 * Math.PI / 180)
    return Math.hypot((b[0] - a[0]) * k, b[1] - a[1]) * M_PER_DEG
}

interface OnFoot {time: number; cost: number; quick: number}
/** A walk of `long` metres that climbs `climb`: its seconds, and what they count when ways are compared (RouteGraph.edges).
 *  `across`: straight over the snow, not along a slope; that is the last resort for the quickest way too. */
export function onFoot(long: number, climb = 0, across = true): OnFoot {
    const flat = long / WALK_MPS, up = Math.max(0, climb) * CLIMB_S, far = across ? Math.max(0, long - ACROSS_M) * ACROSS_COST_S : 0
    return {time: flat + up, cost: flat * ON_FOOT + up * CLIMBING + far, quick: flat + up + far}
}

/** What the build's walks take, and a walk up every slope that is not too steep for it. */
function addWalks(edges: RouteGraph['edges'], z: (number | null)[]): void {
    const rise = (from: number, to: number) => z[from] == null || z[to] == null ? null : z[to] - z[from]
    const bothWays = new Set<string>()
    for (const e of edges) {
        if (e.kind === SKI) bothWays.add(`${e.from}-${e.to}`)
        else if (e.kind !== LIFT) Object.assign(e, onFoot(e.time * WALK_MPS, rise(e.from, e.to) ?? 0)) // the build gives the time on the flat
    }
    for (let i = 0, n = edges.length; i < n; i++) {
        const e = edges[i]
        if (e.kind !== SKI || e.geom < 0 || e.grade === null || e.grade > CLIMB_GRADE || bothWays.has(`${e.to}-${e.from}`)) continue
        e.back = edges.length
        edges.push({...e, from: e.to, to: e.from, kind: WALK, ...onFoot(e.len, rise(e.to, e.from) ?? e.len * e.grade / 100, false),
            name: null, run: -1, back: undefined, steep: undefined, up: i})
    }
}

/** The outgoing-edge index of a graph: edges of node i are out[outStart[i] .. outStart[i + 1]). */
export function outEdges(nodeCount: number, edges: {from: number}[]): {outStart: Int32Array; out: Int32Array} {
    const outStart = new Int32Array(nodeCount + 1)
    for (const e of edges) outStart[e.from + 1]++
    for (let i = 0; i < nodeCount; i++) outStart[i + 1] += outStart[i]
    const fill = outStart.slice(0, nodeCount)
    const out = new Int32Array(edges.length)
    edges.forEach((e, i) => { out[fill[e.from]++] = i })
    return {outStart, out}
}

export function parseRoutes(json: unknown): RouteGraph {
    const j = json as {format?: unknown; nodes?: unknown; ids?: unknown; runs?: unknown; edges?: unknown; geoms?: unknown; z?: unknown; lines?: unknown} | null
    if (!j || typeof j !== 'object' || (j.format !== 1 && j.format !== 2)) throw new Error('routes.json: unsupported format')
    if (!Array.isArray(j.nodes) || !Array.isArray(j.edges) || !Array.isArray(j.geoms)) throw new Error('routes.json: malformed')
    const nodes = j.nodes as LonLat[]
    const geoms = [...j.geoms as LonLat[][]]
    const cum = geoms.map(g => {
        const c = [0]
        for (let i = 1; i < g.length; i++) c.push(c[i - 1] + metres(g[i - 1], g[i]))
        return c
    })
    const lenOf = (geom: number) => geom >= 0 ? cum[geom][cum[geom].length - 1] : 0
    let runs: RouteGraph['runs'] = []
    let edges: RouteGraph['edges']
    if (j.format === 2) {
        if (!Array.isArray(j.runs)) throw new Error('routes.json: malformed')
        runs = (j.runs as unknown[][]).map(r => ({label: (r[0] ?? null) as string | null, grade: (r[1] ?? null) as number | null}))
        const lines = Array.isArray(j.lines) ? j.lines as string[] : []
        edges = (j.edges as unknown[][]).map(e => {
            const run = e[6] as number, its = Array.isArray(e[8]) ? (e[8] as number[]).map(i => lines[i]) : []
            return {
                from: e[0] as number, to: e[1] as number, kind: e[2] as number, time: e[3] as number,
                max: (e[4] ?? null) as number | null, avg: null, n: 0,
                name: run >= 0 ? runs[run]?.label ?? null : null, geom: e[7] as number,
                grade: (e[4] ?? null) as number | null, est: e[5] === 1, run, len: lenOf(e[7] as number), ...(its.length ? {lines: its} : {}),
                ...(typeof e[10] === 'number' && typeof e[11] === 'number' ? {steep: {grade: e[10], from: e[11]}} : {}),
                ...(e[9] === 1 ? {wild: true} : {}),
            }
        })
    } else {
        edges = (j.edges as unknown[][]).map(e => ({
            from: e[0] as number, to: e[1] as number, kind: e[2] as number, time: e[3] as number,
            max: e[4] as number | null, avg: e[5] as number | null, n: e[6] as number,
            name: e[7] as string | null, geom: e[8] as number,
            grade: (e[9] ?? e[4]) as number | null, est: false, run: -1, len: lenOf(e[8] as number),
        }))
    }
    // The file has every lift upwards only; runs[i][2] is 1 for those that take skiers down as well.
    if (j.format === 2) {
        const both = new Set((j.runs as unknown[][]).flatMap((r, i) => r[2] === 1 ? [i] : []))
        for (const e of edges.filter(e => e.kind === LIFT && both.has(e.run))) {
            const geom = e.geom < 0 ? -1 : geoms.length
            if (e.geom >= 0) {
                geoms.push([...geoms[e.geom]].reverse())
                cum.push(cum[e.geom].map(c => e.len - c).reverse())
            }
            edges.push({...e, from: e.to, to: e.from, geom, down: true})
        }
    }
    const z = Array.isArray(j.z) ? j.z as (number | null)[] : []
    addWalks(edges, z)
    const {outStart, out} = outEdges(nodes.length, edges)
    return {nodes, ids: (j.ids as string[]) ?? [], edges, runs, geoms, cum, outStart, out, z}
}

const cache = new Map<string, Promise<RouteGraph>>()

/** Loads once per URL; a failed load is forgotten so the next call tries again. */
export function loadRoutes(url: string, fetchFn: typeof fetch = fetch): Promise<RouteGraph> {
    let p = cache.get(url)
    if (!p) {
        p = (async () => {
            const res = await fetchFn(url)
            if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
            return parseRoutes(await res.json())
        })()
        cache.set(url, p)
        p.catch(() => cache.delete(url))
    }
    return p
}

/** west, south, east, north of every geometry, four numbers each: most lines are far from a point, and this tells it at once. */
const boxes = new WeakMap<LonLat[][], Float64Array>()
function boxesOf(g: RouteGraph): Float64Array {
    let b = boxes.get(g.geoms)
    if (!b) {
        b = new Float64Array(g.geoms.length * 4)
        g.geoms.forEach((geom, i) => {
            let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity
            for (const [x, y] of geom) { if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y }
            b!.set([w, s, e, n], i * 4)
        })
        boxes.set(g.geoms, b)
    }
    return b
}

/** Whether an edge's line can pass within `metres` of a point: false is certain. */
function mayBeNear(g: RouteGraph, metres: number, [lon, lat]: LonLat): (edge: number) => boolean {
    const b = boxesOf(g), dy = metres / M_PER_DEG * 1.01, dx = dy / Math.max(0.01, Math.cos(lat * Math.PI / 180))
    return edge => {
        const i = g.edges[edge].geom * 4
        return i >= 0 && b[i] <= lon + dx && b[i + 2] >= lon - dx && b[i + 1] <= lat + dy && b[i + 3] >= lat - dy
    }
}

/** The nearest place of a line to a point: metres to it, and metres along the line. */
function nearestOn(geom: LonLat[], cum: number[], at: LonLat, k: number): {dist: number; along: number} {
    let dist = Infinity, along = 0
    for (let s = 1; s < geom.length; s++) {
        const a = geom[s - 1], b = geom[s]
        const ax = (a[0] - at[0]) * k, ay = a[1] - at[1], bx = (b[0] - at[0]) * k, by = b[1] - at[1]
        const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy
        const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, -(ax * dx + ay * dy) / len2))
        const d = Math.hypot(ax + t * dx, ay + t * dy) * M_PER_DEG
        if (d < dist) { dist = d; along = cum[s - 1] + t * (cum[s] - cum[s - 1]) }
    }
    return {dist, along}
}

export interface Near {edge: number; dist: number; /** metres along the edge's line */ along: number}

/** Every lift and slope that passes within `maxMeters` of a place, the nearest first. */
export function edgesNear(g: RouteGraph, p: LatLon, maxMeters: number): Near[] {
    const at: LonLat = [p[1], p[0]], k = Math.cos(at[1] * Math.PI / 180), near = mayBeNear(g, maxMeters, at)
    const out: Near[] = []
    for (let i = 0; i < g.edges.length; i++) {
        const e = g.edges[i]
        if ((e.kind !== SKI && e.kind !== LIFT) || !near(i)) continue
        const n = nearestOn(g.geoms[e.geom], g.cum[e.geom], at, k)
        if (n.dist <= maxMeters) out.push({edge: i, ...n})
    }
    return out.sort((a, b) => a.dist - b.dist)
}

export const isLift = (g: RouteGraph, edge: number): boolean => g.edges[edge].kind === LIFT
export const isSlope = (g: RouteGraph, edge: number): boolean => g.edges[edge].kind === SKI

/** The name of the nearest named edge (run or lift) whose line passes within `maxMeters` of `p`, else null. */
export function nearestName(g: RouteGraph, p: LatLon, maxMeters = 50): string | null {
    const at: LonLat = [p[1], p[0]], k = Math.cos(at[1] * Math.PI / 180), near = mayBeNear(g, maxMeters, at)
    let name: string | null = null, best = Infinity
    for (let i = 0; i < g.edges.length; i++) {
        const e = g.edges[i]
        if (e.name === null || !near(i)) continue
        const {dist} = nearestOn(g.geoms[e.geom], g.cum[e.geom], at, k)
        if (dist <= maxMeters && dist < best) { best = dist; name = e.name }
    }
    return name
}

export type Snap = {node: number; dist: number} | {edge: number; frac: number; dist: number}

/** A mode and the stricter ones. Whatever a stricter mode may use, this one may too. */
const FROM_MODE: Record<Mode, Mode[]> = {fastest: ['fastest', 'red', 'blue'], red: ['red', 'blue'], blue: ['blue']}

/** Edges too steep for `mode` are not candidates; with no mode every edge is. */
export function snap(g: RouteGraph, p: LatLon, mode?: Mode): Snap | null {
    return snaps(g, p, [mode])[0]
}

/** snap() for several modes in one pass over the network. */
function snaps(g: RouteGraph, p: LatLon, modes: (Mode | undefined)[], avoid?: ReadonlySet<number>): (Snap | null)[] {
    const at: LonLat = [p[1], p[0]]
    const k = Math.cos(at[1] * Math.PI / 180)
    let node = -1, nodeDist = Infinity
    for (let i = 0; i < g.nodes.length; i++) {
        const d = metres(at, g.nodes[i])
        if (d < nodeDist) { nodeDist = d; node = i }
    }
    const best = modes.map(() => ({edge: -1, dist: Infinity, along: 0}))
    const near = mayBeNear(g, EDGE_SNAP_M, at)
    for (let i = 0; i < g.edges.length; i++) {
        const e = g.edges[i]
        if (e.kind !== SKI || avoid?.has(i) || !near(i)) continue
        const open = best.filter((_, m) => !modes[m] || allowed(g, i, modes[m]))
        if (!open.length) continue
        const {dist, along} = nearestOn(g.geoms[e.geom], g.cum[e.geom], at, k)
        for (const b of open) if (dist < b.dist) { b.dist = dist; b.edge = i; b.along = along }
    }
    return best.map(({edge, dist, along}) => {
        if (edge >= 0 && dist <= EDGE_SNAP_M && dist < nodeDist) {
            const total = (c => c[c.length - 1])(g.cum[g.edges[edge].geom])
            return {edge, frac: total > 0 ? along / total : 0, dist}
        }
        return node >= 0 && nodeDist <= NODE_SNAP_M ? {node, dist: nodeDist} : null
    })
}

export interface Step {
    kind: 'lift' | 'ski' | 'walk'
    name: string | null
    /** seconds */
    time: number
    /** typical grade % (ski only) */
    grade: number | null
    /** the grade % of its steepest 100 m, where that is known (ski only) */
    steep?: number
    /** [lon, lat] */
    coords: [number, number][]
    /** seconds from departure */
    startOffset: number
    /** some of the grade is estimated, not recorded */
    est: boolean
    /** the run (index into the graph's runs), -1 when none */
    run: number
    /** the run's signed grade (0 blue, 1 red, 2 black), to label an unnamed run */
    runGrade: number | null
    /** a lift that is ridden down */
    down?: boolean
}

export type RouteResult =
    | {ok: true; steps: Step[]; total: number; lifts: number; steepest: number | null; steepestEst: boolean
        /** The places in between, in their order. */
        stops?: PassedStop[]
        /** So many seconds of `total` are breaks at the stops; absent without breaks. */
        pause?: number}
    /** `leg`: with stops, which leg has no way (0: from the start to the first stop). */
    | {ok: false; reason: 'start-off-network' | 'end-off-network' | 'no-route'; leg?: number}

/** `step`: the step that begins at the stop (the number of steps when the way ends there); `at`: seconds from departure;
 *  `pause`: seconds of break there, absent without one. */
export interface PassedStop {step: number; at: number; pause?: number; /** Metres along `step`, for a point in the middle of it that is no stop. */ along?: number}

function allowed(g: RouteGraph, ei: number, mode: Mode, noLifts = false, avoid?: ReadonlySet<number>): boolean {
    if (avoid?.has(ei)) return false
    const e = g.edges[ei]
    if (e.kind === LIFT) return !noLifts
    if (e.up !== undefined && avoid?.has(e.up)) return false
    if (e.kind !== SKI || mode === 'fastest') return true
    return e.grade !== null && e.grade <= GRADE_LIMIT[mode]
}

/** The grade of the steepest 100 m of an edge when at least half of them are between two fractions of its length. */
function steepBetween(e: RouteGraph['edges'][number], f0: number, f1: number): number | undefined {
    if (!e.steep) return undefined
    const {grade, from} = e.steep
    return Math.min(f1 * e.len, from + STEEP_PART_M) - Math.max(f0 * e.len, from) >= STEEP_PART_M / 2 ? grade : undefined
}

/** A step, or a part of a slope, whose steepest 100 m are over the limit of `mode`. */
export function tooSteep({steep}: {steep?: number}, mode: Mode): boolean {
    return mode !== 'fastest' && steep !== undefined && steep > GRADE_LIMIT[mode]
}

/** What the part over the limit counts, in seconds. */
function steepCost(e: RouteGraph['edges'][number], mode: Mode, f0 = 0, f1 = 1): number {
    const steep = mode === 'fastest' ? undefined : steepBetween(e, f0, f1)
    return mode === 'fastest' || steep === undefined ? 0 : Math.max(0, steep - GRADE_LIMIT[mode]) * STEEP_COST_S
}

/** The edge's geometry between two fractions of its length. */
export function cut(g: RouteGraph, ei: number, f0: number, f1: number): [number, number][] {
    const e = g.edges[ei]
    if (e.geom < 0) return [g.nodes[e.from], g.nodes[e.to]]
    if (e.up !== undefined) return cut(g, e.up, 1 - f1, 1 - f0).reverse()
    const geom = g.geoms[e.geom], cum = g.cum[e.geom]
    const total = cum[cum.length - 1]
    const at = (d: number): LonLat => {
        let s = 1
        while (s < geom.length - 1 && cum[s] < d) s++
        const span = cum[s] - cum[s - 1]
        const t = span > 0 ? Math.min(1, Math.max(0, (d - cum[s - 1]) / span)) : 0
        return [geom[s - 1][0] + t * (geom[s][0] - geom[s - 1][0]), geom[s - 1][1] + t * (geom[s][1] - geom[s - 1][1])]
    }
    if (f0 <= 0 && f1 >= 1) return geom.map(c => [c[0], c[1]])
    const d0 = f0 * total, d1 = f1 * total
    const pts: LonLat[] = [at(d0)]
    for (let i = 0; i < geom.length; i++) if (cum[i] > d0 && cum[i] < d1) pts.push(geom[i])
    pts.push(at(d1))
    return pts
}

/** The smallest first. */
export class Heap {
    private d: number[] = []
    private v: number[] = []
    get size() { return this.d.length }
    push(dist: number, node: number) {
        let i = this.d.length
        this.d.push(dist); this.v.push(node)
        while (i > 0) {
            const p = (i - 1) >> 1
            if (this.d[p] <= dist) break
            this.d[i] = this.d[p]; this.v[i] = this.v[p]; i = p
        }
        this.d[i] = dist; this.v[i] = node
    }
    pop(): [number, number] {
        const top: [number, number] = [this.d[0], this.v[0]]
        const dl = this.d.pop()!, vl = this.v.pop()!
        const n = this.d.length
        if (n > 0) {
            let i = 0
            for (;;) {
                let c = 2 * i + 1
                if (c >= n) break
                if (c + 1 < n && this.d[c + 1] < this.d[c]) c++
                if (this.d[c] >= dl) break
                this.d[i] = this.d[c]; this.v[i] = this.v[c]; i = c
            }
            this.d[i] = dl; this.v[i] = vl
        }
        return top
    }
}

/** The nearest node within the snap radius that has an allowed way out (start) or in (destination). */
function nearestUsable(g: RouteGraph, p: LatLon, mode: Mode, noLifts: boolean, asStart: boolean, avoid?: ReadonlySet<number>): {node: number; dist: number} | null {
    const at: LonLat = [p[1], p[0]]
    const cand: [number, number][] = []
    for (let i = 0; i < g.nodes.length; i++) {
        const d = metres(at, g.nodes[i])
        if (d <= NODE_SNAP_M) cand.push([d, i])
    }
    if (!cand.length) return null
    cand.sort((x, y) => x[0] - y[0])
    const ok = new Set<number>()
    const serves = (ei: number) => g.edges[ei].up === undefined && allowed(g, ei, mode, noLifts, avoid)
    if (asStart) {
        for (const [d, i] of cand) {
            for (let k = g.outStart[i]; k < g.outStart[i + 1]; k++) if (serves(g.out[k])) { ok.add(i); break }
            if (ok.size) return {node: i, dist: d}
        }
        return null
    }
    const want = new Set(cand.map(c => c[1]))
    for (let ei = 0; ei < g.edges.length && want.size; ei++) {
        const t = g.edges[ei].to
        if (want.has(t) && serves(ei)) { ok.add(t); want.delete(t) }
    }
    for (const [d, i] of cand) if (ok.has(i)) return {node: i, dist: d}
    return null
}

/** The length-weighted 80th percentile of (grade, metres) pairs. */
function percentile80(ps: [number, number][]): number {
    const sorted = [...ps].sort((a, b) => a[0] - b[0])
    const total = sorted.reduce((s, p) => s + p[1], 0)
    let acc = 0
    for (const [grade, len] of sorted) {
        acc += len
        if (acc >= 0.8 * total) return grade
    }
    return sorted[sorted.length - 1][0]
}

interface Piece {edge: number; f0: number; f1: number}

export function route(g: RouteGraph, from: LatLon, to: LatLon, mode: Mode, opts: RouteOptions = {}): RouteResult {
    return planned(g, from, to, mode, opts).result
}

/** `used`: the seconds the way spends on each edge; empty without a way. */
export interface Planned {result: RouteResult; used: Map<number, number>}

/** route(), with the edges it takes. */
export function planned(g: RouteGraph, from: LatLon, to: LatLon, mode: Mode, opts: RouteOptions = {}): Planned {
    let best = plannedBy(g, from, to, mode, opts)
    if (mode !== 'fastest' || opts.lessWalking) return best
    // The search keeps off the open snow at the cost of minutes, and gives a long climb up as a whole. "Fastest" is still
    // never longer than what the other choices of the planner give.
    const down = (p: Planned) => [...p.used.keys()].filter(e => g.edges[e].down).length
    for (const m of FROM_MODE.fastest) {
        const p = plannedBy(g, from, to, m, {...opts, lessWalking: ALL_WALKS})
        if (p.result.ok && (!best.result.ok || (p.result.total < best.result.total && down(p) <= down(best)))) best = p
    }
    return best
}

function plannedBy(g: RouteGraph, from: LatLon, to: LatLon, mode: Mode, opts: RouteOptions): Planned {
    const p = search(g, from, to, mode, opts, false)
    // They are on a closed slope, or its place is the only one near: skiing it to its end is the way out.
    return p.result.ok || !opts.avoid?.size || p.result.reason === 'end-off-network' ? p : search(g, from, to, mode, opts, true)
}

function search(g: RouteGraph, from: LatLon, to: LatLon, mode: Mode, opts: RouteOptions, startAnywhere: boolean): Planned {
    const find = (far: boolean): Planned => {
        const tooHigh = ({used}: Planned) => {
            let climbed = 0
            for (const [e, t] of used) if (g.edges[e].up !== undefined) climbed += t / (g.edges[e].time || 1) * g.edges[e].len
            return climbed > LONGEST_CLIMB_M
        }
        const p = look(g, from, to, mode, opts, startAnywhere, far, true)
        return tooHigh(p) ? look(g, from, to, mode, opts, startAnywhere, far, false) : p
    }
    const p = find(false)
    return p.result.ok || p.result.reason !== 'no-route' ? p : find(true)
}

/** `far`: who is at a slope may leave it straight over the snow for more than a few steps, to or from the network.
 *  `climb`: walking up slopes is allowed. */
function look(g: RouteGraph, from: LatLon, to: LatLon, mode: Mode, opts: RouteOptions, startAnywhere: boolean, far: boolean, climb: boolean): Planned {
    const avoid = opts.avoid, later = opts.later ?? 0
    const no = (reason: 'start-off-network' | 'end-off-network' | 'no-route'): Planned => ({result: {ok: false, reason}, used: new Map()})
    const noLifts = opts.noLifts === true
    // Also the places that the stricter modes start and end at: with its own nearest alone, "Fastest" could begin on
    // a slope that leads the wrong way and take longer than "Up to red".
    const modes = FROM_MODE[mode]
    const starts = snaps(g, from, modes, startAnywhere ? undefined : avoid), as = starts.filter(s => s !== null)
    if (!as.length) return no('start-off-network')
    const ends = snaps(g, to, modes, avoid), bs = ends.filter(s => s !== null)
    if (!bs.length) return no('end-off-network')

    const n = g.nodes.length
    const dist = new Float64Array(n).fill(Infinity)
    const prev = new Int32Array(n).fill(-1)
    const heap = new Heap()
    /** true seconds from departure at each node */
    const clock = new Float64Array(n)
    /** Walks that are no edge: to the first node and from the last. */
    const onSnow = (long: number) => { const w = onFoot(long); return {time: w.time, cost: mode === 'fastest' && !opts.lessWalking ? w.quick : w.cost} }
    /** What an edge counts between two fractions of its length. */
    const cost = (ei: number, f0: number, f1: number, startOffset: number) => {
        const e = g.edges[ei], share = f1 - f0
        return steepCost(e, mode, f0, f1) + (opts.weight ? Math.max(1, opts.weight(ei)) : 1)
            * (e.cost !== undefined ? (mode === 'fastest' && !opts.lessWalking?.(ei) ? e.quick! : e.cost) * share
                : opts.factor && e.kind === SKI ? e.time * share * Math.max(1, opts.factor(ei, later + startOffset))
                    : e.down ? e.time * share + DOWN_COST_S : e.time * share)
    }
    const open = (ei: number) => (climb || g.edges[ei].up === undefined) && allowed(g, ei, mode, noLifts, avoid)

    // Several ways in and out: a point snapped onto a descent may start by riding it to its end (or be
    // reached from its start), and a node close by may serve as well; the cheapest total wins.
    interface Seed {node: number; cost: number; time: number; piece: Piece | null; walk?: [number, number][]}
    const sources = new Map<number, Seed>()
    const targets = new Map<number, Seed>()
    const offer = (m: Map<number, Seed>, s: Seed) => {
        const old = m.get(s.node)
        if (!old || s.cost < old.cost) m.set(s.node, s)
    }
    const part = (edge: number, f0: number, f1: number) => ({cost: cost(edge, f0, f1, 0), time: g.edges[edge].time * (f1 - f0), piece: {edge, f0, f1}})
    for (const a of as) if ('edge' in a) {
        const e = g.edges[a.edge]
        offer(sources, {node: e.to, ...part(a.edge, a.frac, 1)})
        if (e.back !== undefined && open(e.back)) offer(sources, {node: e.from, ...part(e.back, 1 - a.frac, 1)})
    }
    for (const b of bs) if ('edge' in b) {
        const e = g.edges[b.edge]
        offer(targets, {node: e.from, ...part(b.edge, 0, b.frac)})
        if (e.back !== undefined && open(e.back)) offer(targets, {node: e.to, ...part(e.back, 0, 1 - b.frac)})
    }
    // a nearby station is reached on foot, and that walk is charged
    const reach = (at: Snap | null, n: {node: number; dist: number} | null) => n && (far || n.dist <= ACROSS_M || !at || !('edge' in at)) ? n : null
    for (const [i, m] of modes.entries()) {
        const near = reach(starts[i], nearestUsable(g, from, m, noLifts, true, avoid))
        if (near) offer(sources, {node: near.node, ...onSnow(near.dist), piece: null,
            walk: [[from[1], from[0]], g.nodes[near.node]]})
        const nearEnd = reach(ends[i], nearestUsable(g, to, m, noLifts, false, avoid))
        if (nearEnd) offer(targets, {node: nearEnd.node, ...onSnow(nearEnd.dist), piece: null,
            walk: [g.nodes[nearEnd.node], [to[1], to[0]]]})
    }

    // both on one edge: just the stretch between them, on foot when the destination is above
    let direct: Piece | null = null, directCost = Infinity
    for (const a of as) for (const b of bs) if ('edge' in a && 'edge' in b && a.edge === b.edge) {
        const back = g.edges[a.edge].back
        const piece = a.frac <= b.frac ? {edge: a.edge, f0: a.frac, f1: b.frac}
            : back !== undefined && open(back) ? {edge: back, f0: 1 - a.frac, f1: 1 - b.frac} : null
        const c = piece ? cost(piece.edge, piece.f0, piece.f1, 0) : Infinity
        if (c < directCost) { direct = piece; directCost = c }
    }

    let viaCost = Infinity, target = -1
    if (sources.size && targets.size) {
        for (const s of sources.values()) { dist[s.node] = s.cost; clock[s.node] = s.time; heap.push(s.cost, s.node) }
        while (heap.size) {
            const [d, u] = heap.pop()
            if (d > dist[u]) continue
            if (d >= viaCost) break
            const t = targets.get(u)
            if (t) {
                const last = t.piece ? cost(t.piece.edge, t.piece.f0, t.piece.f1, clock[u]) : t.cost
                if (d + last < viaCost) { viaCost = d + last; target = u }
            }
            for (let k = g.outStart[u]; k < g.outStart[u + 1]; k++) {
                const ei = g.out[k]
                if (!open(ei)) continue
                const e = g.edges[ei]
                const nd = d + cost(ei, 0, 1, clock[u])
                if (nd < dist[e.to]) { const at = clock[u] + e.time; dist[e.to] = nd; clock[e.to] = at; prev[e.to] = ei; heap.push(nd, e.to) }
            }
        }
    }

    const pieces: Piece[] = []
    let walkIn: [number, number][] | undefined, walkOut: [number, number][] | undefined
    if (directCost <= viaCost && direct) {
        pieces.push(direct)
    } else if (viaCost < Infinity) {
        const mid: Piece[] = []
        let u = target
        while (prev[u] >= 0) { mid.push({edge: prev[u], f0: 0, f1: 1}); u = g.edges[prev[u]].from }
        const src = sources.get(u)!, dst = targets.get(target)!
        const first = src.piece, last = dst.piece
        walkIn = src.walk; walkOut = dst.walk
        if (first) pieces.push(first)
        pieces.push(...mid.reverse())
        if (last) pieces.push(last)
    } else {
        return no('no-route')
    }

    const steps: Step[] = []
    /** per ski step: its pieces' (grade, metres), to merge into one typical grade */
    const parts = new Map<Step, [number, number][]>()
    let t = 0, lifts = 0
    /** Walks that follow each other are one. */
    const walkOn = (coords: [number, number][], time: number): boolean => {
        const last = steps[steps.length - 1]
        if (last?.kind !== 'walk') return false
        last.time += time
        for (const c of coords.slice(1)) last.coords.push(c)
        t += time
        return true
    }
    const walk = (coords: [number, number][]) => {
        const long = metres(coords[0], coords[1]), time = long / WALK_MPS
        if (walkOn(coords, time)) return
        if (long < SHORT_WALK_M) { t += time; return }
        steps.push({kind: 'walk', name: null, time, grade: null, coords, startOffset: t, est: false, run: -1, runGrade: null})
        t += time
    }
    if (walkIn) walk(walkIn)
    for (const p of pieces) {
        const e = g.edges[p.edge]
        const time = e.time * (p.f1 - p.f0)
        if (e.kind !== SKI && e.kind !== LIFT && time === 0) { continue }
        const kind = e.kind === LIFT ? 'lift' : e.kind === SKI ? 'ski' : 'walk'
        if (kind === 'lift') lifts++
        const coords = cut(g, p.edge, p.f0, p.f1)
        if (kind === 'walk' && walkOn(coords, time)) continue
        const last = steps[steps.length - 1], steep = kind === 'ski' ? steepBetween(e, p.f0, p.f1) : undefined
        if (kind === 'ski' && e.run >= 0 && last && last.kind === 'ski' && last.run === e.run) {
            last.time += time
            last.est = last.est || e.est
            if (steep !== undefined) last.steep = Math.max(steep, last.steep ?? 0)
            for (const c of coords.slice(1)) last.coords.push(c)
            if (e.grade !== null) parts.get(last)!.push([e.grade, e.len * (p.f1 - p.f0) || 1e-6])
            t += time
            continue
        }
        const step: Step = {kind, name: kind === 'walk' ? null : e.name, time,
            grade: kind === 'ski' ? e.grade : null, coords, startOffset: t, est: kind === 'ski' && e.est,
            run: e.run, runGrade: e.run >= 0 ? g.runs[e.run]?.grade ?? null : null, ...(e.down ? {down: true} : {}), ...(steep !== undefined ? {steep} : {})}
        steps.push(step)
        if (kind === 'ski') parts.set(step, e.grade !== null ? [[e.grade, e.len * (p.f1 - p.f0) || 1e-6]] : [])
        t += time
    }
    if (walkOut) walk(walkOut)
    let steepest: number | null = null, steepestEst = false
    for (const [step, ps] of parts) {
        if (ps.length > 0) step.grade = percentile80(ps)
        const most = Math.max(step.grade ?? -1, step.steep ?? -1)
        if (most >= 0 && (steepest === null || most > steepest)) { steepest = most; steepestEst = step.est }
    }
    const used = new Map<number, number>()
    for (const p of pieces) used.set(p.edge, (used.get(p.edge) ?? 0) + g.edges[p.edge].time * (p.f1 - p.f0))
    return {result: {ok: true, steps, total: t, lifts, steepest, steepestEst}, used}
}

/** Seconds from a place to every node (Infinity: no way there); null when the place is off the network. */
export function timesFrom(g: RouteGraph, from: LatLon, mode: Mode, noLifts = false): Float64Array | null {
    const modes = FROM_MODE[mode]
    const as = snaps(g, from, modes)
    const near = modes.map(m => nearestUsable(g, from, m, noLifts, true))
    if (![...as, ...near].some(s => s !== null)) return null
    const dist = new Float64Array(g.nodes.length).fill(Infinity)
    const clock = new Float64Array(g.nodes.length).fill(Infinity)
    const heap = new Heap()
    const reach = (node: number, d: number, at: number) => { if (d < dist[node]) { dist[node] = d; clock[node] = at; heap.push(d, node) } }
    const counts = mode === 'fastest' ? 'quick' as const : 'cost' as const
    const walkTo = (node: number, long: number) => { const w = onFoot(long); reach(node, w[counts], w.time) }
    for (const a of as) {
        if (a && 'edge' in a) { const e = g.edges[a.edge], t = e.time * (1 - a.frac); reach(e.to, t + steepCost(e, mode, a.frac), t) }
        if (a && 'node' in a) walkTo(a.node, a.dist)
    }
    for (const n of near) if (n) walkTo(n.node, n.dist)
    while (heap.size) {
        const [d, u] = heap.pop()
        if (d > dist[u]) continue
        for (let k = g.outStart[u]; k < g.outStart[u + 1]; k++) {
            const e = g.edges[g.out[k]]
            if (e.up === undefined && allowed(g, g.out[k], mode, noLifts)) reach(e.to, d + (e[counts] ?? e.time + (e.down ? DOWN_COST_S : 0)) + steepCost(e, mode), clock[u] + e.time)
        }
    }
    return clock
}

/** When each lift step is boarded, for a departure time. */
export function boardings(r: RouteResult & {ok: true}, depart: Date): {step: number; at: Date}[] {
    const out: {step: number; at: Date}[] = []
    r.steps.forEach((s, step) => {
        if (s.kind === 'lift') out.push({step, at: new Date(depart.getTime() + s.startOffset * 1000)})
    })
    return out
}

/** Indices of the steps whose lift is boarded after closing time ("HH:MM", local, on the boarding day). */
export function liftsCloseFlag(r: RouteResult & {ok: true}, depart: Date, close: string): number[] {
    const [h, m] = close.split(':').map(Number)
    return boardings(r, depart)
        .filter(({at}) => at.getTime() > new Date(at.getFullYear(), at.getMonth(), at.getDate(), h, m).getTime())
        .map(x => x.step)
}
