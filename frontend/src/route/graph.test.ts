import {describe, expect, it} from 'vitest'
import {boardings, liftsCloseFlag, parseRoutes, route, snap, nearestName, loadRoutes, timesFrom, GRADE_LIMIT} from './graph'
import type {LatLon, RouteResult} from './graph'

const M_PER_DEG = 111195
const COS = Math.cos(47 * Math.PI / 180)
/** Metres east/north of (47, 12) as [lon, lat]. */
const pt = (x: number, y: number): [number, number] => [12 + x / (M_PER_DEG * COS), 47 + y / M_PER_DEG]
const ll = (x: number, y: number): LatLon => [47 + y / M_PER_DEG, 12 + x / (M_PER_DEG * COS)]

const LIFT = 0, SKI = 1, WALK = 2
type E = [number, number, number, number, number | null, number | null, number, string | null, number, (number | null)?]

function build(nodes: [number, number][], edges: E[], geoms: [number, number][][]) {
    return parseRoutes({format: 1, nodes: nodes.map(([x, y]) => pt(x, y)), ids: nodes.map((_, i) => `N${i}`),
        edges, geoms: geoms.map(g => g.map(([x, y]) => pt(x, y)))})
}

// A(0,0) B(0,1000) C(1000,1000) D(500,1500) G(500,500) F(0,2000)
const A = 0, B = 1, C = 2, D = 3, G = 4, F = 5
const line = (a: [number, number], b: [number, number]) => [a, b]
const NODES: [number, number][] = [[0, 0], [0, 1000], [1000, 1000], [500, 1500], [500, 500], [0, 2000]]
const geomLift = line(NODES[A], NODES[B])
const geomBC = line(NODES[B], NODES[C])
const g = build(NODES, [
    [A, B, LIFT, 600, null, null, 0, 'Lift', 0],
    [B, C, SKI, 300, 20, 12, 5, 'Blue', 1],
    [B, C, SKI, 120, 55, 30, 5, 'Black', 1],
    [B, D, SKI, 100, null, null, 2, null, 2],
    [D, C, SKI, 100, null, null, 2, null, 3],
    [B, G, SKI, 150, 35, 20, 3, 'Red', 4],
    [G, C, SKI, 50, 20, 10, 3, null, 5],
    [B, F, SKI, 200, 55, 30, 3, 'Black2', 6],
    [A, B, WALK, 2000, null, null, 0, null, -1],
], [geomLift, geomBC, line(NODES[B], NODES[D]), line(NODES[D], NODES[C]), line(NODES[B], NODES[G]),
    line(NODES[G], NODES[C]), line(NODES[B], NODES[F])])
// the black edge above shares geometry 1 with the blue one, which is fine for the router

const ok = (r: RouteResult) => { if (!r.ok) throw new Error(r.reason); return r }
const kinds = (r: RouteResult) => ok(r).steps.map(s => s.kind + ':' + (s.name ?? ''))

describe('typical grade', () => {
    // B to C twice: a quick run with one steep pitch (max 45, typically 22), a slow even blue
    const t = build(NODES, [
        [B, C, SKI, 100, 45, 15, 5, 'Pitch', 1, 22],
        [B, C, SKI, 400, 20, 12, 5, 'Even', 1, 18],
        [B, D, SKI, 100, 30, 15, 5, 'Steep', 2, 41],
        [D, C, SKI, 100, 10, 5, 5, null, 3, null],
    ], [geomLift, geomBC, line(NODES[B], NODES[D]), line(NODES[D], NODES[C])])

    it('blue and red judge a run by its typical grade, not its steepest pitch', () => {
        const r = ok(route(t, ll(0, 1000), ll(1000, 1000), 'blue'))
        expect(kinds(r)).toEqual(['ski:Pitch'])
        expect(r.steps[0].grade).toBe(22)
        expect(r.steepest).toBe(22)
    })
    it('a run steep for most of its length stays out of red', () => {
        expect(route(t, ll(0, 1000), ll(500, 1500), 'red')).toEqual({ok: false, reason: 'no-route'})
    })
    it('a run with no typical grade falls back to its max', () => {
        expect(ok(route(t, ll(500, 1500), ll(1000, 1000), 'blue')).steps[0].grade).toBe(10)
    })
})

describe('route modes', () => {
    it('fastest takes the black when it is quicker', () => {
        const r = ok(route(g, ll(0, 1000), ll(1000, 1000), 'fastest'))
        expect(r.total).toBe(120)
        expect(kinds(r)).toEqual(['ski:Black'])
        expect(r.steepest).toBe(55)
    })
    it('blue avoids the black and the unknown', () => {
        const r = ok(route(g, ll(0, 1000), ll(1000, 1000), 'blue'))
        expect(kinds(r)).toEqual(['ski:Blue'])
        expect(r.total).toBe(300)
    })
    it('red allows red, not black', () => {
        const r = ok(route(g, ll(0, 1000), ll(1000, 1000), 'red'))
        expect(r.total).toBe(200)
        expect(kinds(r)).toEqual(['ski:Red', 'ski:'])
        expect(r.steepest).toBe(35)
    })
    it('no route in blue reports no-route', () => {
        expect(route(g, ll(0, 1000), ll(0, 2000), 'blue')).toEqual({ok: false, reason: 'no-route'})
        expect(route(g, ll(0, 1000), ll(0, 2000), 'fastest').ok).toBe(true)
    })
    it('noLifts never uses a lift', () => {
        const fast = ok(route(g, ll(0, 0), ll(0, 1000), 'fastest'))
        expect(fast.lifts).toBe(1)
        expect(fast.total).toBe(600)
        const r = ok(route(g, ll(0, 0), ll(0, 1000), 'fastest', {noLifts: true}))
        expect(r.lifts).toBe(0)
        expect(r.total).toBe(2000)
        expect(r.steps.map(s => s.kind)).toEqual(['walk'])
    })
    it('noLifts keeps the grade limit: blue never takes the only liftless way when it is black', () => {
        // B to F is a single black descent and there is no lift: fastest and noLifts finds it, blue and noLifts must not
        expect(kinds(route(g, ll(0, 1000), ll(0, 2000), 'fastest', {noLifts: true}))).toEqual(['ski:Black2'])
        expect(route(g, ll(0, 1000), ll(0, 2000), 'blue', {noLifts: true})).toEqual({ok: false, reason: 'no-route'})
        expect(route(g, ll(0, 1000), ll(0, 2000), 'red', {noLifts: true})).toEqual({ok: false, reason: 'no-route'})
    })
    it('noLifts with blue still finds the blue way', () => {
        const r = ok(route(g, ll(0, 1000), ll(1000, 1000), 'blue', {noLifts: true}))
        expect(kinds(r)).toEqual(['ski:Blue'])
    })
    it('exports the site grade limits', () => {
        expect(GRADE_LIMIT).toEqual({blue: 25, red: 40})
    })
})

describe('snapping', () => {
    const nodes: [number, number][] = [[0, 0], [1000, 0], [500, 230]]
    const s = build(nodes, [
        [0, 1, SKI, 300, 20, 10, 4, 'Run', 0],
        [1, 2, WALK, 100, null, null, 0, null, -1],
    ], [line(nodes[0], nodes[1])])

    it('snap prefers a point on an edge 30 m away over a node 200 m away', () => {
        const r = snap(s, ll(500, 30))
        expect(r && 'edge' in r).toBe(true)
        if (r && 'edge' in r) {
            expect(r.edge).toBe(0)
            expect(r.frac).toBeCloseTo(0.5, 2)
            expect(r.dist).toBeCloseTo(30, 0)
        }
    })
    it('takes the node when it is closer, or the point is on it', () => {
        expect(snap(s, ll(500, 215))).toMatchObject({node: 2})
        expect(snap(s, ll(0, 0))).toMatchObject({node: 0, dist: 0})
    })
    it('takes a node within 300 m but not an edge beyond 100 m', () => {
        expect(snap(s, ll(500, 120))).toMatchObject({node: 2})
        expect(snap(s, ll(-290, 0))).toMatchObject({node: 0})
        expect(snap(s, ll(-310, 0))).toBeNull()
        expect(snap(s, ll(500, -150))).toBeNull()
    })
    it('start 2 km away is start-off-network', () => {
        expect(route(s, ll(500, 2000), ll(1000, 0), 'fastest')).toEqual({ok: false, reason: 'start-off-network'})
        expect(route(s, ll(0, 0), ll(500, 2000), 'fastest')).toEqual({ok: false, reason: 'end-off-network'})
    })
    it('a start partway down an edge uses the rest of it pro rata', () => {
        const r = ok(route(s, ll(500, 0), ll(1000, 0), 'fastest'))
        expect(r.total).toBeCloseTo(150, 0)
        expect(r.steps).toHaveLength(1)
        expect(r.steps[0].coords).toHaveLength(2)
        expect(r.steps[0].coords[0][0]).toBeCloseTo(pt(500, 0)[0], 5)
        expect(r.steps[0].coords[1]).toEqual(pt(1000, 0))
    })
    it('a destination partway down an edge uses the part up to the point', () => {
        const r = ok(route(s, ll(0, 0), ll(250, 0), 'fastest'))
        expect(r.total).toBeCloseTo(75, 0)
        expect(r.steps[0].coords[0]).toEqual(pt(0, 0))
        expect(r.steps[0].coords[1][0]).toBeCloseTo(pt(250, 0)[0], 5)
    })
    it('both on the same edge go down it, never back up', () => {
        expect(ok(route(s, ll(250, 0), ll(750, 0), 'fastest')).total).toBeCloseTo(150, 0)
        expect(route(s, ll(750, 0), ll(250, 0), 'fastest')).toEqual({ok: false, reason: 'no-route'})
    })
    it('a partial edge too steep for the mode is not used', () => {
        const black = build(nodes, [[0, 1, SKI, 300, 50, 30, 4, 'Run', 0]], [line(nodes[0], nodes[1])])
        expect(route(black, ll(500, 0), ll(1000, 0), 'red')).toEqual({ok: false, reason: 'no-route'})
    })
})

describe('mode-aware snapping', () => {
    // a black run 5 m above the point and a blue run 20 m below it, both going east
    const n: [number, number][] = [[0, 5], [1000, 5], [0, -20], [1000, -20]]
    const m = build(n, [
        [0, 1, SKI, 200, 55, 30, 4, 'Black', 0],
        [2, 3, SKI, 300, 20, 10, 4, 'Blue', 1],
    ], [line(n[0], n[1]), line(n[2], n[3])])
    it('skips edges too steep for the mode', () => {
        expect(snap(m, ll(500, 0))).toMatchObject({edge: 0})
        expect(snap(m, ll(500, 0), 'fastest')).toMatchObject({edge: 0})
        expect(snap(m, ll(500, 0), 'blue')).toMatchObject({edge: 1})
        expect(snap(m, ll(500, 0), 'red')).toMatchObject({edge: 1})
    })
    it('routes from beside a black run in blue mode', () => {
        const r = ok(route(m, ll(500, 0), ll(1000, -20), 'blue'))
        expect(r.total).toBeCloseTo(150, 0)
        expect(r.steps[0].name).toBe('Blue')
        expect(ok(route(m, ll(500, 0), ll(1000, 5), 'fastest')).steps[0].name).toBe('Black')
    })
})

describe('points near a station and a passing descent', () => {
    // station S at the origin; a fast run S->T east; a descent W->V passes 10 m north of the point, going west
    const n: [number, number][] = [[0, 0], [1000, 0], [500, 25], [-500, 25]]
    const m = build(n, [
        [0, 1, SKI, 100, 20, 10, 4, 'Fast', 0],
        [2, 3, SKI, 400, 20, 10, 4, 'Wrong way', 1],
    ], [line(n[0], n[1]), line(n[2], n[3])])
    it('a start 15 m from the station beside a passing descent still takes the fast run', () => {
        expect(snap(m, ll(0, 15))).toMatchObject({edge: 1})
        const r = ok(route(m, ll(0, 15), ll(1000, 0), 'fastest'))
        // 15 m on foot to the station at 1 m/s, then the run
        expect(r.total).toBeCloseTo(115, 0)
        // counted, but too short for a step of its own
        expect(r.steps.map(s => s.name)).toEqual(['Fast'])
        expect(r.steps[0].startOffset).toBeCloseTo(15, 0)
    })
    it('walking to a far station is not free: 250 m costs 250 s', () => {
        const r = ok(route(m, ll(0, 250), ll(1000, 0), 'fastest'))
        expect(r.total).toBeCloseTo(350, 0)
        expect(r.steps[0]).toMatchObject({kind: 'walk', startOffset: 0})
        expect(r.steps[0].time).toBeCloseTo(250, 0)
    })
    it('a destination 15 m from the station beside a passing descent is reached by the fast run', () => {
        const m2 = build([[-1000, 0], [0, 0], [500, 25], [-500, 25]], [
            [0, 1, SKI, 100, 20, 10, 4, 'Fast', 0],
            [2, 3, SKI, 400, 20, 10, 4, 'Wrong way', 1],
        ], [line([-1000, 0], [0, 0]), line([500, 25], [-500, 25])])
        const r = ok(route(m2, ll(-1000, 0), ll(0, 15), 'fastest'))
        expect(r.total).toBeCloseTo(115, 0)
        expect(r.steps.map(s => s.name)).toEqual(['Fast'])
    })
    it('the nearest node must be usable in the mode', () => {
        // the only run out of the station is black: in blue mode the station is no source
        const b = build(n, [[0, 1, SKI, 100, 50, 30, 4, 'Black', 0], [2, 3, SKI, 400, 20, 10, 4, 'Blue', 1]],
            [line(n[0], n[1]), line(n[2], n[3])])
        expect(route(b, ll(0, 15), ll(1000, 0), 'blue')).toEqual({ok: false, reason: 'no-route'})
    })
})

describe('steps', () => {
    it('start offsets accumulate and zero-time walks are left out', () => {
        const n: [number, number][] = [[0, 0], [0, 10], [0, 1000], [1000, 1000]]
        const t = build(n, [
            [0, 1, WALK, 0, null, null, 0, null, -1],
            [1, 2, LIFT, 500, null, null, 0, 'L', 0],
            [2, 3, SKI, 200, 10, 5, 2, 'R', 1],
        ], [line(n[1], n[2]), line(n[2], n[3])])
        const r = ok(route(t, ll(0, 0), ll(1000, 1000), 'fastest'))
        expect(r.steps.map(s => [s.kind, s.startOffset, s.time])).toEqual([['lift', 0, 500], ['ski', 500, 200]])
        expect(r.total).toBe(700)
        expect(r.lifts).toBe(1)
    })
})

describe('boardings and the closing flag', () => {
    const n: [number, number][] = [[0, 0], [0, 1000], [1000, 1000], [1000, 2000]]
    const t = build(n, [
        [0, 1, SKI, 1200, 10, 5, 2, 'R', 0],
        [1, 2, LIFT, 300, null, null, 0, 'L1', 1],
        [2, 3, LIFT, 300, null, null, 0, 'L2', 2],
    ], [line(n[0], n[1]), line(n[1], n[2]), line(n[2], n[3])])
    const r = ok(route(t, ll(0, 0), ll(1000, 2000), 'fastest'))
    const depart = new Date(2026, 11, 7, 15, 30)
    it('lists the lift boarding times', () => {
        const b = boardings(r, depart)
        expect(b.map(x => x.step)).toEqual([1, 2])
        expect(b[0].at).toEqual(new Date(2026, 11, 7, 15, 50))
        expect(b[1].at).toEqual(new Date(2026, 11, 7, 15, 55))
    })
    it('flags lifts boarded after closing', () => {
        expect(liftsCloseFlag(r, depart, '15:45')).toEqual([1, 2])
        expect(liftsCloseFlag(r, depart, '15:52')).toEqual([2])
        expect(liftsCloseFlag(r, depart, '16:00')).toEqual([])
    })
})

type E2 = [number, number, number, number, number | null, number, number, number]
/** A format-2 graph: nodes along the x axis, 1000 m apart, one geometry per edge. */
function build2(runs: [string | null, number | null][], edges: E2[], nodes: [number, number][]) {
    const geoms = edges.map(e => [nodes[e[0]], nodes[e[1]]].map(([x, y]) => pt(x, y)))
    return parseRoutes({format: 2, nodes: nodes.map(([x, y]) => pt(x, y)), runs,
        edges: edges.map((e, i) => [...e.slice(0, 7), i]), geoms})
}
const N2: [number, number][] = [[0, 0], [1000, 0], [2000, 0], [3000, 0]]

describe('format 2 runs', () => {
    const rs: [string | null, number | null][] = [['Alpha', 0], [null, 1]]
    const m = build2(rs, [
        [0, 1, SKI, 100, 10, 0, 0, 0],
        [1, 2, SKI, 100, 12, 0, 0, 0],
        [2, 3, SKI, 100, 30, 0, 1, 0],
    ], N2)
    it('merges consecutive stretches of one run into a step', () => {
        const r = ok(route(m, ll(0, 0), ll(3000, 0), 'fastest'))
        expect(r.steps.map(s => s.name)).toEqual(['Alpha', null])
        expect(r.steps.map(s => s.run)).toEqual([0, 1])
        expect(r.steps.map(s => s.runGrade)).toEqual([0, 1])
        expect(r.steps[0].time).toBe(200)
        expect(r.steps[0].coords.length).toBe(3)
        expect(r.total).toBe(300)
    })
    const pct = (a: number, b: number) => {
        const p = build2([['R', 0]], [[0, 1, SKI, 10, 10, 0, 0, 0], [1, 2, SKI, 10, 30, 0, 0, 0]],
            [[0, 0], [a, 0], [a + b, 0]])
        return ok(route(p, ll(0, 0), ll(a + b, 0), 'fastest')).steps[0].grade
    }
    it('merged step grade is the 80th percentile by length', () => {
        expect(pct(900, 100)).toBe(10)
        expect(pct(700, 300)).toBe(30)
    })
    it('a merged step takes the grade of a later stretch when the first has none', () => {
        const p = build2([['R', 0]], [[0, 1, SKI, 10, null, 0, 0, 0], [1, 2, SKI, 10, 30, 0, 0, 0]],
            [[0, 0], [500, 0], [1500, 0]])
        const r = ok(route(p, ll(0, 0), ll(1500, 0), 'fastest'))
        expect(r.steps).toHaveLength(1)
        expect(r.steps[0].grade).toBe(30)
    })
    it('estimated stretches mark the step and the summary', () => {
        const e = build2([['R', 0], ['S', 0]], [[0, 1, SKI, 10, 10, 1, 0, 0], [1, 2, SKI, 10, 12, 0, 1, 0]], N2)
        const r = ok(route(e, ll(0, 0), ll(2000, 0), 'fastest'))
        expect(r.steps.map(s => s.est)).toEqual([true, false])
        expect(r.steepest).toBe(12)
        expect(r.steepestEst).toBe(false)
        const r2 = ok(route(e, ll(0, 0), ll(1000, 0), 'fastest'))
        expect(r2.steepestEst).toBe(true)
    })
    it('blue excludes an estimated stretch over 25', () => {
        const e = build2([['R', 0]], [[0, 1, SKI, 10, 30, 1, 0, 0]], N2)
        expect(route(e, ll(0, 0), ll(1000, 0), 'blue')).toEqual({ok: false, reason: 'no-route'})
        expect(route(e, ll(0, 0), ll(1000, 0), 'red').ok).toBe(true)
    })
    it('format 1 steps are not merged and carry no run', () => {
        const r = ok(route(g, ll(0, 1000), ll(1000, 1000), 'red'))
        expect(r.steps.map(s => [s.run, s.est, s.runGrade])).toEqual([[-1, false, null], [-1, false, null]])
        expect(r.steepestEst).toBe(false)
    })
})

describe('parseRoutes', () => {
    it('parses format 2 and rejects format 3', () => {
        const rg = parseRoutes({format: 2, nodes: [pt(0, 0), pt(0, 100)], runs: [['Lift', null]],
            edges: [[0, 1, LIFT, 60, null, 0, 0, 0]], geoms: [[pt(0, 0), pt(0, 100)]]})
        expect(rg.runs).toEqual([{label: 'Lift', grade: null}])
        expect(rg.edges[0]).toMatchObject({name: 'Lift', run: 0, est: false, grade: null})
        expect(rg.edges[0].len).toBeGreaterThan(90)
        expect(() => parseRoutes({format: 3, nodes: [], runs: [], edges: [], geoms: []})).toThrow('unsupported format')
    })
    it('rejects non-objects', () => {
        expect(() => parseRoutes(null)).toThrow()
    })
})

describe('loadRoutes', () => {
    const body = {format: 1, nodes: [pt(0, 0)], ids: ['N0'], edges: [], geoms: []}
    it('caches per url and forgets failures', async () => {
        let calls = 0
        const f = (async () => { calls++; return new Response(JSON.stringify(body)) }) as typeof fetch
        const a = await loadRoutes('https://x/a.json', f)
        const b = await loadRoutes('https://x/a.json', f)
        expect(a).toBe(b)
        expect(calls).toBe(1)
        const bad = (async () => new Response('', {status: 404})) as typeof fetch
        await expect(loadRoutes('https://x/b.json', bad)).rejects.toThrow()
        expect(await loadRoutes('https://x/b.json', f)).toBeTruthy()
    })
})

// Opt-in timing against a real routes.json: ROUTES_JSON=/path/routes.json npx vitest run src/route
// node:fs is imported by a variable name because the project has no node typings.
const NODE_FS = 'node:fs'
const REAL = (globalThis as {process?: {env: Record<string, string | undefined>}}).process?.env.ROUTES_JSON

/** Node indices of the largest strongly connected component (iterative Kosaraju). */
function largestScc(rg: ReturnType<typeof parseRoutes>): number[] {
    const n = rg.nodes.length
    const order: number[] = []
    const seen = new Uint8Array(n)
    for (let s = 0; s < n; s++) {
        if (seen[s]) continue
        const stack: [number, number][] = [[s, rg.outStart[s]]]
        seen[s] = 1
        while (stack.length) {
            const top = stack[stack.length - 1]
            if (top[1] < rg.outStart[top[0] + 1]) {
                const v = rg.edges[rg.out[top[1]++]].to
                if (!seen[v]) { seen[v] = 1; stack.push([v, rg.outStart[v]]) }
            } else { order.push(top[0]); stack.pop() }
        }
    }
    const rev: number[][] = Array.from({length: n}, () => [])
    for (const e of rg.edges) rev[e.to].push(e.from)
    const comp = new Int32Array(n).fill(-1)
    let best: number[] = []
    for (let i = n - 1; i >= 0; i--) {
        if (comp[order[i]] >= 0) continue
        const members: number[] = [], stack = [order[i]]
        comp[order[i]] = i
        while (stack.length) {
            const u = stack.pop()!
            members.push(u)
            for (const v of rev[u]) if (comp[v] < 0) { comp[v] = i; stack.push(v) }
        }
        if (members.length > best.length) best = members
    }
    return best
}

describe.skipIf(!REAL)('real routes.json timing (ROUTES_JSON)', () => {
    it('routes between nodes of the largest connected component in under 50 ms each', async () => {
        const fs = await import(/* @vite-ignore */ NODE_FS)
        const rg = parseRoutes(JSON.parse(fs.readFileSync(REAL, 'utf8')))
        const scc = largestScc(rg)
        expect(scc.length).toBeGreaterThan(1)
        const pick = (i: number): LatLon => { const [lon, lat] = rg.nodes[scc[i % scc.length]]; return [lat, lon] }
        const times: number[] = []
        let found = 0
        for (let i = 0; i < 20; i++) {
            const t0 = performance.now()
            const r = route(rg, pick(i * 7919 + 1), pick(i * 104729 + 3), 'fastest')
            times.push(performance.now() - t0)
            if (r.ok) found++
        }
        console.log(`real graph: component ${scc.length} nodes, ${times.length} routes (${found} found), avg ${(times.reduce((x, y) => x + y, 0) / times.length).toFixed(1)} ms, max ${Math.max(...times).toFixed(1)} ms`)
        expect(found).toBeGreaterThan(10)
        expect(Math.max(...times)).toBeLessThan(50)
    })
})

describe('nearestName', () => {
    const two = (names: [string | null, string | null]) => parseRoutes({format: 2,
        nodes: [pt(0, 0), pt(1000, 0), pt(1000, 1000)], ids: ['a', 'b', 'c'],
        runs: [[names[0], 10], [names[1], null]],
        edges: [[0, 1, SKI, 100, 10, 0, 0, 0], [1, 2, LIFT, 100, null, 0, 1, 1]],
        geoms: [[pt(0, 0), pt(1000, 0)], [pt(1000, 0), pt(1000, 1000)]]})
    it('names the run within range and not one further away', () => {
        const n = two(['Hang', 'Gondel'])
        expect(nearestName(n, ll(500, 30))).toBe('Hang')
        expect(nearestName(n, ll(500, 60))).toBeNull()
    })
    it('counts lifts', () => {
        expect(nearestName(two(['Hang', 'Gondel']), ll(1020, 500))).toBe('Gondel')
    })
    it('skips an unnamed edge for the next named one in range', () => {
        expect(nearestName(two([null, 'Gondel']), ll(990, 20))).toBe('Gondel')
        expect(nearestName(two([null, 'Gondel']), ll(500, 10))).toBeNull()
    })
})

describe('lifts that also take skiers down', () => {
    // a gondola from the valley (0,0) to the top (0,2000), a black way down of 500 s, and a chair lift beside it
    const at: [number, number][] = [[0, 0], [0, 2000], [600, 0], [600, 2000]]
    const net = (edges: unknown[][]) => parseRoutes({format: 2, nodes: at.map(([x, y]) => pt(x, y)), ids: ['a', 'b', 'c', 'd'],
        runs: [['Gondola', null, 1], ['Chair', null], ['Black', 2]], edges,
        geoms: [line(at[0], at[1]), line(at[1], at[0]), line(at[2], at[3])].map(l => l.map(([x, y]) => pt(x, y)))})
    const GONDOLA = [0, 1, LIFT, 400, null, 0, 0, 0], CHAIR = [2, 3, LIFT, 400, null, 0, 1, 2], BLACK = [1, 0, SKI, 500, 60, 0, 2, 1]
    it('ride down where no slope of the chosen grade leads', () => {
        const g = net([GONDOLA, CHAIR, BLACK])
        const r = ok(route(g, ll(0, 2000), ll(0, 0), 'blue'))
        expect(r.steps.map(s => [s.kind, s.name, s.down])).toEqual([['lift', 'Gondola', true]])
        expect(r.total).toBeCloseTo(400)
        expect(r.steps[0].coords[0][1]).toBeGreaterThan(r.steps[0].coords[1][1])
    })
    it('are left aside while a slope leads there, though they are quicker', () => {
        expect(kinds(route(net([GONDOLA, CHAIR, BLACK]), ll(0, 2000), ll(0, 0), 'fastest'))).toEqual(['ski:Black'])
    })
    it('a chair lift does not, and nothing does without lifts', () => {
        expect(route(net([GONDOLA, CHAIR]), ll(600, 2000), ll(600, 0), 'fastest').ok).toBe(false)
        expect(route(net([GONDOLA, CHAIR]), ll(0, 2000), ll(0, 0), 'fastest', {noLifts: true}).ok).toBe(false)
    })
    it('count with their true time for a meeting', () => {
        expect(timesFrom(net([GONDOLA, CHAIR]), ll(0, 2000), 'fastest')![0]).toBeCloseTo(400)
    })
    it('the file itself is not changed by reading it', () => {
        const json = {format: 2, nodes: [pt(0, 0), pt(0, 9)], ids: [], runs: [['G', null, 1]], edges: [[0, 1, LIFT, 9, null, 0, 0, 0]], geoms: [[pt(0, 0), pt(0, 9)]]}
        expect(parseRoutes(json).edges).toHaveLength(2)
        expect(parseRoutes(json).geoms).toHaveLength(2)
    })
})

describe('the modes agree about where to start', () => {
    it('Fastest is never slower than Up to red', () => {
        // the start lies on a black slope that leads away; a red one 60 m further leads straight there
        const n: [number, number][] = [[0, 0], [0, -1000], [-60, 0], [-60, -400], [2000, -1000]]
        const w = build(n, [
            [0, 1, SKI, 100, 60, 60, 3, 'Black', 0],
            [2, 3, SKI, 60, 35, 35, 3, 'Red', 1],
            [1, 4, WALK, 1000, null, null, 0, null, -1],
            [4, 3, LIFT, 900, null, null, 0, 'Long lift', -1],
        ], [line(n[0], n[1]), line(n[2], n[3])])
        const red = ok(route(w, ll(0, -10), ll(-60, -400), 'red')), fast = ok(route(w, ll(0, -10), ll(-60, -400), 'fastest'))
        expect(kinds(red)).toEqual(['walk:', 'ski:Red'].slice(red.steps.length === 1 ? 1 : 0))
        expect(fast.total).toBeLessThanOrEqual(red.total)
    })
    it('walks that follow each other are one step, and a few metres are none', () => {
        const n: [number, number][] = [[0, 0], [0, 500], [100, 500], [100, 0]]
        const w = build(n, [
            [0, 1, WALK, 500, null, null, 0, null, -1], [1, 2, WALK, 100, null, null, 0, null, -1], [2, 3, SKI, 100, 20, 20, 3, 'Blue', 0],
        ], [line(n[2], n[3])])
        const r = ok(route(w, ll(-10, 0), ll(100, 0), 'fastest'))
        expect(r.steps.filter(s => s.kind === 'walk')).toHaveLength(1)
        expect(r.total).toBeGreaterThanOrEqual(700)
    })
})
