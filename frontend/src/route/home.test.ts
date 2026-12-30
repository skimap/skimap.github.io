import {describe, expect, it} from 'vitest'
import {mergeGraphs} from './areaRoutes'
import {parseRoutes, type LatLon, type RouteGraph} from './graph'
import {edgeKey, floor5, type HomePlan, type LastRide, lowestWithout, NOTHING_SPARE, spareFor, stateOf, timesHome, UNKNOWN_LAST, wayFrom} from './home'
import {ll, pt} from './testNet'

// Two valleys. A at the bottom left, lift Up to P, slope P-B down the other side; lift Back from B to Q, slope Q-A home. Slope Q-S leads to
// a hollow with the drag lift Out. Metres; heights in Z.
const A = 0, P = 1, B = 2, Q = 3, S = 4
const NODES: [number, number][] = [[0, 0], [2000, 0], [4000, 0], [2000, 1000], [2000, 3000]], Z = [1000, 2000, 1200, 2100, 1600]
const LINES = ['up0000000a', 'back00000b', 'out000000c', 'sloperight', 'slopehome0', 'slopehollo']
const RUNS = [['Up', 0], ['Back', 0], ['Out', 0], ['Right', 1], ['Home', 2], ['Hollow', 0]]
const EDGES = [
    [A, P, 0, 600, null, 0, 0, 0, [0]], [P, B, 1, 400, 30, 0, 3, 1, [3]], [B, Q, 0, 600, null, 0, 1, 2, [1]],
    [Q, A, 1, 800, 50, 0, 4, 3, [4]], [Q, S, 1, 200, 20, 0, 5, 4, [5]], [S, Q, 0, 300, null, 0, 2, 5, [2]],
]
const GEOMS = EDGES.map(e => [NODES[e[0] as number], NODES[e[1] as number]].map(([x, y]) => pt(x, y)))
const net = (more: object = {}): RouteGraph => parseRoutes({format: 2, nodes: NODES.map(([x, y]) => pt(x, y)), ids: [], runs: RUNS, edges: EDGES, geoms: GEOMS, lines: LINES, z: Z, ...more})
const g = net()
const hm = (h: number, m = 0) => h * 3600 + m * 60
const list = (o: Record<string, number>) => (lines: readonly string[] | undefined): LastRide => {
    const at = lines?.map(l => o[l]).find(x => x !== undefined)
    return at === undefined ? {at: UNKNOWN_LAST, known: 'guess'} : {at, known: 'list'}
}
const plan = (o: Partial<HomePlan> = {}): HomePlan => ({spare: spareFor(true), last: list({back00000b: hm(16, 30), up0000000a: hm(16)}), ...o})
const at = (i: number): LatLon => ll(...NODES[i])
const from = (p: LatLon, o: Partial<HomePlan> = {}, moving = false, home = at(A)) => { const h = timesHome(g, home, plan(o)); return h && wayFrom(g, h, p, moving) }

describe('the way home', () => {
    it('is there ten minutes before the last ride, with time for the queue', () => {
        const w = from(at(B))!
        expect(w.by).toBe(hm(16, 30) - 600 - 300)
        expect(w.lifts).toEqual([{name: 'Back', by: w.by, last: {at: hm(16, 30), known: 'list'}}])
        expect(w.secs).toBeCloseTo(1400, 0)
        expect(w.black).toBe(true)
        expect(w.steps.map(s => s.kind)).toEqual(['lift', 'ski'])
    })
    it('counts skiing longer: a quarter, or half where the own speed is not known', () => {
        expect(from(at(P))!.by).toBeCloseTo(from(at(B))!.by - 400 * 1.25, 3)
        expect(from(at(P), {spare: spareFor(false)})!.by).toBeCloseTo(from(at(B))!.by - 400 * 1.5, 3)
    })
    it('begins on the slope where they stand', () => {
        expect(from(ll(3000, 0))!.by).toBeCloseTo(from(at(B))!.by - 200 * 1.25, 0)
    })
    it('an unknown lift counts with 15:30', () => {
        const w = from(at(B), {last: list({})})!
        expect(w.by).toBe(hm(15, 15))
        expect(w.lifts[0].last.known).toBe('guess')
    })
    it('without a lift on the way there is nothing to miss', () => {
        const w = from(at(Q))!
        expect(w.lifts).toEqual([])
        expect(stateOf(w, () => 0, hm(17))).toBe('none')
    })
    it('somebody on a lift rides to its top first', () => {
        // over the first half of Up there is no slope
        expect(from(ll(1000, 0), {}, true)!.by).toBeCloseTo(from(at(P))!.by - 300, 0)
        expect(from(ll(1000, 0), {}, true)!.steps[0].kind).toBe('lift')
        expect(from(ll(1000, 0))).toBeNull()
    })
    it('a closed lift is no way', () => {
        expect(from(at(B), {shut: new Set([2])})).toBeNull()
    })
    it('home beside a slope is reached along it, also from above on the same slope', () => {
        const half = ll(1000, 500)
        const w = from(at(Q), {}, false, half)!
        expect(w.secs).toBeCloseTo(400, 0)
        expect(w.ends).toEqual(half)
        expect(from(ll(1500, 750), {}, false, half)!.secs).toBeCloseTo(200, 0)
        // from below it is up and round again
        expect(from(at(A), {}, false, half)!.lifts.map(l => l.name)).toEqual(['Up', 'Back'])
    })
    it('home can be a walk away from the last station, but not another valley', () => {
        const w = from(at(Q), {}, false, ll(-1200, 0))!
        expect(Math.round(w.walk / 10)).toBe(120)
        expect(w.ends[1]).toBeCloseTo(at(A)[1], 9)
        expect(timesHome(g, ll(-9000, 0), plan())).toBeNull()
    })
    it('nothing far from every slope', () => expect(from(ll(9000, 9000))).toBeNull())
    it('the same lift in two sections is one lift', () => {
        const two = net({nodes: [...NODES, [3000, 500]].map(([x, y]) => pt(x, y)), z: [...Z, 1600],
            edges: [...EDGES.filter(e => e[6] !== 1), [B, 5, 0, 300, null, 0, 1, 2, [1]], [5, Q, 0, 300, null, 0, 1, 2, [1]]]})
        expect(wayFrom(two, timesHome(two, at(A), plan())!, at(B))!.lifts.map(l => l.name)).toEqual(['Back'])
    })
    it('names its edges the same with other areas loaded beside', () => {
        const more = mergeGraphs([net(), g])
        expect(edgeKey(more, g.edges.length + 3)).toBe(edgeKey(g, 3))
        expect(more.z!.slice(-5)).toEqual(Z)
    })
})

describe('how late it is', () => {
    const w = from(at(B))!, hard = () => wayFrom(g, timesHome(g, at(A), plan({spare: NOTHING_SPARE}))!, at(B))!.by
    it.each([[hm(14), 'fine'], [hm(15, 45), 'soon'], [hm(16, 14, ), 'soon'], [hm(16, 15), 'now'], [hm(16, 30), 'now'], [hm(16, 31), 'late'], [hm(21), 'fine'], [hm(5), 'fine']] as const)('%i: %s', (now, is) => {
        expect(stateOf(w, hard, now)).toBe(is)
    })
    it('rounds to the careful side', () => expect(floor5(hm(15, 39))).toBe(hm(15, 35)))
})

describe('the lowest place without a lift', () => {
    it('from the pass down the right side', () => {
        expect(lowestWithout(g, at(P))).toEqual({at: [g.nodes[B][1], g.nodes[B][0]], secs: 400, name: 'Back', lift: true})
    })
    it('none lower than the valley', () => expect(lowestWithout(g, at(A))).toBeNull())
})
