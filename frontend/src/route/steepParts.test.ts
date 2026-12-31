import {describe, expect, it} from 'vitest'
import {parseRoutes, planned, route, timesFrom, tooSteep, type RouteResult} from './graph'
import {ll, pt} from './testNet'
import {asWay, otherWays, trip} from './ways'

const LIFT = 0, SKI = 1
type P = [number, number]
type Edge = [from: number, to: number, kind: number, time: number, grade: number | null, steep?: [grade: number, from: number]]
/** Nodes in metres; every edge is a straight line with a run of its own, R0, R1... */
function net(nodes: P[], edges: Edge[]) {
    return parseRoutes({
        format: 2, nodes: nodes.map(n => pt(...n)), ids: [], lines: [], runs: edges.map((_, i) => [`R${i}`, 1]),
        edges: edges.map(([a, b, kind, time, grade, steep], i) => [a, b, kind, time, grade, 0, i, i, [], ...(steep ? [0, ...steep] : [])]),
        geoms: edges.map(([a, b]) => [pt(...nodes[a]), pt(...nodes[b])]),
    })
}
const ok = (r: RouteResult) => { if (!r.ok) throw new Error(r.reason); return r }
const names = (r: RouteResult) => ok(r).steps.map(s => s.name)

// From the top to the valley: R0 is short and has 100 m at 48 %, R1 and R2 go around it.
const TOP = ll(0, 1000), VALLEY = ll(0, 0)
const around = (steep: [number, number] | undefined, detour = 300) => net([[0, 1000], [0, 0], [-900, 500]],
    [[0, 1, SKI, 200, 33, steep], [0, 2, SKI, detour, 20, [22, 0]], [2, 1, SKI, detour, 20, [22, 0]]])

describe('a part of a slope over the limit', () => {
    it('is gone around when another way exists, with the true times', () => {
        const r = ok(route(around([48, 300]), TOP, VALLEY, 'red'))
        expect(names(r)).toEqual(['R1', 'R2'])
        expect(r.total).toBe(600)
        expect(r.steepest).toBe(22)
    })
    it('is taken when no other way exists, and the answer says how steep it is', () => {
        const g = net([[0, 1000], [0, 0]], [[0, 1, SKI, 200, 33, [48, 300]]])
        const r = ok(route(g, TOP, VALLEY, 'red'))
        expect(r.steps[0]).toMatchObject({name: 'R0', grade: 33, steep: 48})
        expect(r.steepest).toBe(48)
        expect(r.total).toBe(200)
    })
    it('is no reason for a long way round when it is hardly over', () => {
        expect(names(route(around([41, 300], 900), TOP, VALLEY, 'red'))).toEqual(['R0'])
        expect(names(route(around([48, 300], 700), TOP, VALLEY, 'red'))).toEqual(['R1', 'R2'])
    })
    it('changes nothing within the limit, or for the quickest way', () => {
        expect(names(route(around([40, 300]), TOP, VALLEY, 'red'))).toEqual(['R0'])
        const quick = ok(route(around([48, 300]), TOP, VALLEY, 'fastest'))
        expect(names(quick)).toEqual(['R0'])
        expect(quick.steepest).toBe(48)
    })
    it('counts only for who skis it: not from below it, nor to above it', () => {
        const g = around([48, 300])
        const below = ok(route(g, ll(0, 550), VALLEY, 'red')), above = ok(route(g, TOP, ll(0, 750), 'red'))
        for (const r of [below, above]) {
            expect(names(r)).toEqual(['R0'])
            expect(r.steps[0].steep).toBeUndefined()
            expect(r.steepest).toBe(33)
        }
        expect(ok(route(g, ll(0, 680), VALLEY, 'red')).steepest).toBe(48)
    })
    it('files from before it work as they did', () => {
        const r = ok(route(around(undefined), TOP, VALLEY, 'red'))
        expect(names(r)).toEqual(['R0'])
        expect(r.steepest).toBe(33)
    })
    it('the times to every place follow the same way', () => {
        expect(timesFrom(around([48, 300]), TOP, 'red')![1]).toBe(600)
        expect(timesFrom(around([48, 300]), TOP, 'fastest')![1]).toBe(200)
    })
    it('a way with stops keeps the number', () => {
        const g = net([[0, 1000], [0, 0], [0, -1000]], [[0, 1, SKI, 200, 33, [48, 300]], [1, 2, SKI, 200, 20, [21, 0]]])
        const r = trip(g, TOP, ll(0, -1000), 'red', {stops: [VALLEY]}).result
        expect(ok(r).steepest).toBe(48)
        expect(ok(r).steps.map(s => s.steep)).toEqual([48, 21])
    })
    it('a point in the middle of a slope does not hide the part behind it', () => {
        const g = net([[0, 1000], [0, 0]], [[0, 1, SKI, 200, 33, [48, 300]]])
        for (const y of [800, 500]) expect(ok(trip(g, TOP, VALLEY, 'red', {stops: [ll(0, y)], through: true}).result).steps.map(s => s.steep)).toEqual([48])
    })
    it('one run in several pieces has the steepest of them', () => {
        const j = {format: 2, nodes: [pt(0, 1000), pt(0, 500), pt(0, 0)], ids: [], runs: [['A', 1]], geoms: [[pt(0, 1000), pt(0, 500)], [pt(0, 500), pt(0, 0)]],
            edges: [[0, 1, SKI, 100, 30, 0, 0, 0, [], 0, 45, 100], [1, 2, SKI, 100, 30, 0, 0, 1, [], 0, 38, 0]]}
        expect(ok(route(parseRoutes(j), TOP, VALLEY, 'red')).steps).toMatchObject([{name: 'A', steep: 45}])
    })
})

describe('another way over the limit', () => {
    // R0 has the part over the limit; R1 with R2, and R3 with R4, keep to it
    const g = net([[0, 1000], [0, 0], [-900, 500], [900, 500]], [[0, 1, SKI, 200, 33, [42, 300]],
        [0, 2, SKI, 250, 20], [2, 1, SKI, 250, 20], [0, 3, SKI, 260, 20], [3, 1, SKI, 260, 20], [1, 0, LIFT, 600, null]])
    it('is not offered beside one that keeps to it', () => {
        const first = asWay(planned(g, TOP, VALLEY, 'red'))!
        expect(names(first.result)).toEqual(['R1', 'R2'])
        const more = [...otherWays(g, TOP, VALLEY, 'red', {}, [first])].filter(w => w !== null)
        expect(more.map(w => names(w.result))).toEqual([['R3', 'R4']])
    })
})

describe('tooSteep', () => {
    it('is the steepest 100 m over the limit of the choice', () => {
        expect(tooSteep({steep: 48}, 'red')).toBe(true)
        expect(tooSteep({steep: 40}, 'red')).toBe(false)
        expect(tooSteep({steep: 40}, 'blue')).toBe(true)
        expect(tooSteep({steep: 48}, 'fastest')).toBe(false)
        expect(tooSteep({}, 'blue')).toBe(false)
    })
})
