import {describe, expect, it} from 'vitest'
import {parseRoutes, planned, route, timesFrom, type RouteResult} from './graph'
import {ll, pt} from './testNet'
import {asWay, backTo, otherWays, trip, walked, wayKey, type Way} from './ways'

const LIFT = 0, SKI = 1, WALK = 2
type E = [number, number, number, number, number | null, number, number, number]
type P = [number, number]
/** nodes in metres; every edge but a walk is a straight line and has a run of its own. */
function net(nodes: P[], edges: [number, number, number, number, (number | null)?][], z?: (number | null)[]) {
    const geoms: [number, number][][] = [], rows: E[] = []
    for (const [a, b, kind, time, grade = null] of edges) {
        rows.push([a, b, kind, time, grade, 0, kind === WALK ? -1 : geoms.length, kind === WALK ? -1 : geoms.length])
        if (kind !== WALK) geoms.push([pt(...nodes[a]), pt(...nodes[b])])
    }
    return parseRoutes({format: 2, nodes: nodes.map(n => pt(...n)), ids: [], runs: geoms.map((_, i) => [`R${i}`, 0]), edges: rows, geoms, ...(z ? {z} : {})})
}
const ok = (r: RouteResult) => { if (!r.ok) throw new Error(r.reason); return r }
const kinds = (r: RouteResult) => ok(r).steps.map(s => s.kind)
const both = (a: number, b: number, m: number): [number, number, number, number][] => [[a, b, WALK, m], [b, a, WALK, m]]

describe('skiing comes before walking', () => {
    // from A over the snow to B (120 m), or down to V and up with the lift
    const g = net([[0, 1000], [120, 1000], [0, 0], [120, -800]], [[0, 2, SKI, 200, 20], [2, 1, LIFT, 500], [1, 3, SKI, 300, 20], ...both(0, 1, 120)])
    it('a slope and a lift are taken where a walk would be quicker', () => {
        const r = ok(route(g, ll(0, 1000), ll(120, -800), 'fastest'))
        expect(kinds(r)).toEqual(['ski', 'lift', 'ski'])
        expect(r.total).toBe(1000)
    })
    it('where nothing else leads there it is a walk, with its true time', () => {
        const r = ok(route(g, ll(0, 1000), ll(120, -800), 'fastest', {noLifts: true}))
        expect(r.steps.map(s => [s.kind, Math.round(s.time)])).toEqual([['walk', 120], ['ski', 300]])
        expect(r.total).toBe(420)
    })
    it('a few steps to the lift are no detour', () => {
        const h = net([[0, 0], [40, 0], [40, 1000], [0, -900]], [[0, 3, SKI, 200, 20], [3, 1, LIFT, 900], [1, 2, LIFT, 400], ...both(0, 1, 40)])
        expect(kinds(route(h, ll(0, 0), ll(40, 1000), 'fastest'))).toEqual(['walk', 'lift'])
    })
})

describe('walking up', () => {
    const nodes: P[] = [[0, 0], [100, 0], [0, -100], [500, -900]]
    const edges: [number, number, number, number, number?][] = [[1, 3, SKI, 300, 20], [2, 3, SKI, 300, 20], ...both(0, 1, 100), ...both(0, 2, 100)]
    it('the walk that does not climb is taken', () => {
        const to = (z: number[]) => ok(route(net(nodes, edges, z), ll(0, 0), ll(500, -900), 'fastest')).steps[0].coords[1]
        expect(to([1000, 1020, 1000, 900])).toEqual(pt(0, -100))
        expect(to([1000, 1000, 1020, 900])).toEqual(pt(100, 0))
    })
    it('takes longer: six seconds for every metre', () => {
        const g = net(nodes.slice(0, 2), both(0, 1, 100), [1000, 1010])
        expect([g.edges[0].time, g.edges[1].time]).toEqual([160, 100])
        expect(g.edges[0].cost!).toBeGreaterThan(g.edges[1].cost!)
    })
    it('a height that is not known counts as flat', () => {
        expect(net(nodes.slice(0, 2), both(0, 1, 100), [null, 1010]).edges[0].time).toBe(100)
    })
})

describe('walking along the slopes', () => {
    // S leads from the top T to M and on to V; L is a lift from beside M. The bend makes the way along the slope tell itself apart.
    const slope: P[] = [[0, 300], [80, 200], [0, 100]]
    const bent = (grade: number, z?: number[]) => parseRoutes({format: 2, nodes: [pt(0, 300), pt(0, 100), pt(0, 1300)], ids: [], runs: [['S', 0], ['L', null]],
        edges: [[0, 1, SKI, 60, grade, 0, 0, 0], [0, 2, LIFT, 400, null, 0, 1, 1]], geoms: [slope.map(p => pt(...p)), [pt(0, 300), pt(0, 1300)]], ...(z ? {z} : {})})
    it('goes up a short piece of a slope along its line', () => {
        const r = ok(route(bent(10, [1020, 1000, 1200]), ll(60, 175), ll(0, 1300), 'fastest'))
        expect(kinds(r)).toEqual(['walk', 'lift'])
        expect(r.steps[0].coords.length).toBe(3)
        expect(r.steps[0].coords[1]).toEqual(pt(80, 200))
    })
    it('straight over the snow only where a slope is too steep to walk up', () => {
        const r = ok(route(bent(30), ll(60, 175), ll(0, 1300), 'fastest'))
        expect(kinds(r)).toEqual(['walk', 'lift'])
        expect(r.steps[0].coords.length).toBe(2)
    })
    it('for 200 m at the most', () => {
        const g = net([[0, 1000], [0, 0], [0, 2000]], [[0, 1, SKI, 200, 10], [0, 2, LIFT, 500]])
        expect(kinds(route(g, ll(0, 810), ll(0, 2000), 'fastest'))).toEqual(['walk', 'lift'])
        expect(route(g, ll(0, 600), ll(0, 2000), 'fastest').ok).toBe(false)
    })
    it('from a place on a slope to one a little above it', () => {
        const r = ok(route(net([[0, 1000], [0, 0]], [[0, 1, SKI, 200, 10]]), ll(0, 500), ll(0, 550), 'fastest'))
        expect(kinds(r)).toEqual(['walk'])
        expect(r.steps[0].coords.map(c => c[1])).toEqual([expect.closeTo(ll(0, 500)[0], 6), expect.closeTo(ll(0, 550)[0], 6)])
        expect(r.total).toBeCloseTo(50 + 5 * 6, 0)
    })
    it('not up an avoided slope', () => {
        const g = net([[0, 1000], [0, 0]], [[0, 1, SKI, 200, 10]])
        expect(planned(g, ll(0, 0), ll(0, 100), 'fastest', {avoid: new Set([0])}).result.ok).toBe(false)
    })
    it('is no way to a meeting', () => {
        const g = net([[0, 150], [0, 0]], [[0, 1, SKI, 30, 10]])
        expect(timesFrom(g, ll(0, 0), 'fastest')![0]).toBeGreaterThanOrEqual(150)
    })
})

describe('"Fastest" is the quickest way', () => {
    // 100 m below the top T of S: up along S to K (160 s and 300 s), or down S, up the lift L and then K (180 + 400 + 300 s)
    const g = net([[0, 1000], [0, 0], [800, 0]], [[0, 1, SKI, 200, 10], [1, 0, LIFT, 400], [0, 2, SKI, 300, 20]])
    const from = ll(0, 900), to = ll(800, 0)
    const way = (p: ReturnType<typeof trip>): Way => { const w = asWay(p); if (!w) throw new Error('no way'); return w }
    const first = way(trip(g, from, to, 'fastest'))
    const beside = [...otherWays(g, from, to, 'fastest', {}, [first])].filter(w => w !== null)
    it('also when it walks more, and skiing comes first with the other two', () => {
        expect(kinds(first.result)).toEqual(['walk', 'ski'])
        expect(first.result.total).toBeCloseTo(460, 0)
        for (const mode of ['red', 'blue'] as const) expect(kinds(route(g, from, to, mode))).toEqual(['ski', 'lift', 'ski'])
    })
    it('has the way with less walking beside it, though that takes much longer', () => {
        expect(beside.map(w => kinds(w.result))).toEqual([['ski', 'lift', 'ski']])
        expect(beside[0].result.total).toBeCloseTo(880, 0)
    })
    it('keeps to either of them once it is chosen', () => {
        for (const w of [first, beside[0]]) expect(wayKey(backTo(g, from, to, 'fastest', {}, new Set(w.used.keys()), first))).toBe(wayKey(w))
    })
    it('has no other way beside it for a few steps less', () => {
        const near = ll(0, 980), w = way(trip(g, near, to, 'fastest'))
        expect(walked(w.result)).toBeLessThan(60)
        expect([...otherWays(g, near, to, 'fastest', {}, [w])].filter(x => x !== null)).toEqual([])
    })
    it('never takes longer than up to a colour', () => {
        // Straight over the snow (100 m) or a slope and a slow lift: the search for the quickest keeps off the snow, up to blue cannot.
        const h = net([[0, 0], [100, 0], [100, -900], [-500, -500]], [[0, 3, SKI, 100, 35], [3, 1, LIFT, 300], [1, 2, SKI, 200, 20], ...both(0, 1, 100)])
        const blue = ok(route(h, ll(0, 0), ll(100, -900), 'blue')), fastest = ok(route(h, ll(0, 0), ll(100, -900), 'fastest'))
        expect(kinds(blue)).toEqual(['walk', 'ski'])
        expect(fastest.total).toBeLessThanOrEqual(blue.total)
    })
})
