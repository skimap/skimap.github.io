import {describe, expect, it} from 'vitest'
import {parseRoutes} from './graph'
import {pt} from './testNet'
import {reportedIn, reportedOn} from './reported'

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
