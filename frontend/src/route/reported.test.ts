import {describe, expect, it} from 'vitest'
import {parseRoutes} from './graph'
import {pt} from './testNet'
import {mustBeOpen, reportedIn, reportedOn} from './reported'

const AT = '2026-12-08T13:40:00+01:00', EARLIER = '2026-12-08T09:30:00+01:00'
// A slope of two pieces (a, b), the lower one shared with slope c; a lift l; a slope nobody has an id for.
const g = parseRoutes({format: 2, nodes: [[0, 900], [0, 400], [0, 0], [500, 0]].map(([x, y]) => pt(x, y)), ids: [],
    runs: [['5', 1], ['L', null], ['X', 0]], lines: ['a', 'b', 'c', 'l'],
    edges: [[0, 1, 1, 60, 10, 0, 0, 0, [0]], [1, 2, 1, 60, 10, 0, 0, 1, [1, 2]], [2, 0, 0, 300, null, 0, 1, 2, [3]], [0, 3, 1, 90, 10, 0, 2, 3, []]],
    geoms: [[pt(0, 900), pt(0, 400)], [pt(0, 400), pt(0, 0)], [pt(0, 0), pt(0, 900)], [pt(0, 900), pt(500, 0)]]})
const closed = (...ids: string[]) => new Map(ids.map(i => [i, AT]))

describe('what is reported closed on the network', () => {
    it('is one thing for each lift and slope, with its closed pieces', () => {
        expect(reportedOn(g, closed('a', 'b', 'c', 'l'))).toEqual([
            {name: '5', lift: false, grade: 1, lines: ['a', 'b', 'c'], edges: [0, 1], at: AT}, {name: 'L', lift: true, grade: null, lines: ['l'], edges: [2], at: AT}])
    })
    it('a stretch that two slopes share is open while one of them is', () => {
        expect(reportedOn(g, closed('a', 'b')).map(r => r.edges)).toEqual([[0]])
    })
    it('has the time of the oldest report', () => {
        expect(reportedOn(g, new Map([['a', AT], ['b', EARLIER], ['c', AT]]))[0].at).toBe(EARLIER)
    })
    it('nothing without reports, and nothing in route files from before', () => {
        expect(reportedOn(g, new Map())).toEqual([])
        expect(reportedOn({...g, edges: g.edges.map(e => ({...e, lines: undefined}))}, closed('a', 'l'))).toEqual([])
    })
    it('a way has those it takes, in its order, also on foot', () => {
        const all = reportedOn(g, closed('a', 'l'))
        expect(reportedIn(g, [2, 0], all).map(r => r.name)).toEqual(['L', '5'])
        expect(reportedIn(g, [g.edges[0].back!], all).map(r => r.name)).toEqual(['5'])
        expect(reportedIn(g, [3], all)).toEqual([])
    })
})

// Two lifts from the valley V: Short to S, Long to L. 13 leads from S to J on 10, which comes from L and ends at K, where 11
// begins; 12 is a long way round from S. So the map has the lower half of 10, where the resort may well have 11.
const V = 0, S = 1, L = 2, J = 3, K = 4
const hill = (more: {[edge: number]: (number | null | number[])[]} = {}) => parseRoutes({format: 2, nodes: [[0, 0], [0, 1000], [300, 1500], [200, 800], [200, 400]].map(([x, y]) => pt(x, y)), ids: [],
    runs: [['Short', null], ['Long', null], ['13', 1], ['10', 1], ['11', 1], ['12', 1]], lines: ['short', 'long', '13', '10', '11', '12'],
    edges: [[V, S, 0, 300, null, 0, 0, 0, [0]], [V, L, 0, 400, null, 0, 1, 1, [1]], [S, J, 1, 60, 30, 0, 2, 2, [2]], [L, J, 1, 120, 30, 0, 3, 3, [3]],
        [J, K, 1, 60, 30, 0, 3, 4, [3]], [K, V, 1, 60, 30, 0, 4, 5, [4]], [S, V, 1, 300, 30, 0, 5, 6, [5]]].map((e, i) => more[i] ?? e),
    geoms: [[[0, 0], [0, 1000]], [[0, 0], [300, 1500]], [[0, 1000], [200, 800]], [[300, 1500], [200, 800]], [[200, 800], [200, 400]], [[200, 400], [0, 0]],
        [[0, 1000], [-900, 500], [0, 0]]].map(l => l.map(([x, y]) => pt(x, y)))})
const shutOn = (g: ReturnType<typeof hill>, ...ids: string[]) => new Set(reportedOn(g, closed(...ids)).flatMap(r => r.edges))
const found = (shut: string[], running: string[], g = hill()) => [...mustBeOpen(g, shutOn(g, ...shut), new Set(running))].sort(([a], [b]) => a - b)

describe('a lift that runs with no open way down', () => {
    it('the closed stretches of the way down with the least of them must be open', () => {
        expect(found(['long', '10', '12', '13'], ['short'])).toEqual([[2, 'Short'], [4, 'Short']])
    })
    it('nothing while one way down is open, or while the lift is not known to run', () => {
        expect(found(['long', '10', '13'], ['short'])).toEqual([])
        expect(found(['long', '10', '12', '13'], [])).toEqual([])
        expect(found(['short', 'long', '10', '12', '13'], ['short'])).toEqual([])
    })
    it('nothing where people go on with another lift, or ride down', () => {
        expect(found(['10', '12', '13'], ['short'], hill({1: [S, L, 0, 400, null, 0, 1, 1, [1]]}))).toEqual([])
        const g = parseRoutes({format: 2, nodes: [pt(0, 0), pt(0, 1000)], ids: [], runs: [['Gondola', null, 1], ['1', 1]], lines: ['g', '1'],
            edges: [[0, 1, 0, 300, null, 0, 0, 0, [0]], [1, 0, 1, 300, 30, 0, 1, 1, [1]]], geoms: [[pt(0, 0), pt(0, 1000)], [pt(0, 1000), pt(0, 0)]]})
        expect(mustBeOpen(g, shutOn(g, '1'), new Set(['g'])).size).toBe(0)
    })
})
