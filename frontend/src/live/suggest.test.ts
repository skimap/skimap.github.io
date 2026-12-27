import {describe, expect, it} from 'vitest'
import {paced} from '../day/pace'
import {parseRoutes} from '../route/graph'
import type {Member} from './client'
import {suggestMeet} from './suggest'

const M = 111195, COS = Math.cos(47 * Math.PI / 180)
const pt = (x: number, y: number) => [12 + x / (M * COS), 47 + y / M]
// The village V, the middle C, two summits A and B: lifts V-C, C-A, C-B, and slopes back down.
const XY = [[0, 0], [0, 1000], [-1000, 2000], [1000, 2000]]
const [V, C, A, B] = [0, 1, 2, 3], LIFT = 0, SKI = 1
const EDGES: [number, number, number, number, number][] = [ // from, to, kind, seconds, run
    [V, C, LIFT, 300, 0], [C, A, LIFT, 400, 1], [C, B, LIFT, 400, 2], [A, C, SKI, 120, 3], [B, C, SKI, 180, 3], [C, V, SKI, 200, 3]]
const graph = parseRoutes({format: 2, nodes: XY.map(([x, y]) => pt(x, y)), runs: [['Talbahn', null], ['Westbahn', null], ['Ostbahn', null], ['Tal', 0]],
    edges: EDGES.map(([f, t, k, s, r], i) => [f, t, k, s, k === SKI ? 20 : null, 0, r, i]), geoms: EDGES.map(([f, t]) => [pt(XY[f][0], XY[f][1]), pt(XY[t][0], XY[t][1])])})
const at = (id: string, node: number | null, age = 5): Member => {
    const p = node === null ? null : pt(XY[node][0], XY[node][1])
    return {id, name: id.toUpperCase(), lat: p && p[1], lon: p && p[0], acc: 5, age, eta: null}
}

describe('where to meet', () => {
    it('is the lift end that the last one reaches soonest', () => {
        const s = suggestMeet(graph, [at('a', A), at('b', B)])!
        expect([s.lift, s.end]).toEqual(['Talbahn', 'top'])
        expect(s.at[0]).toBeCloseTo(47 + 1000 / M, 5)
        expect(s.reach).toEqual([{id: 'b', name: 'B', seconds: 180}, {id: 'a', name: 'A', seconds: 120}])
        expect(s.without).toEqual([])
    })
    it('counts the lift rides of who is below', () => {
        // up from the village: 300 s to the middle; down from A: 120 s
        expect(suggestMeet(graph, [at('a', A), at('v', V)])).toMatchObject({lift: 'Talbahn', end: 'top'})
        expect(suggestMeet(graph, [at('a', A), at('v', V)])!.reach[0]).toMatchObject({id: 'v', seconds: 300})
    })
    it('counts this phone\'s person at their own speed, and the friends at everybody\'s', () => {
        const mine = {id: 'a', graph: paced(graph, {factors: [1, 2, 1, 1], today: 1})}
        expect(suggestMeet(graph, [at('a', A), at('b', B)], {mine})!.reach).toEqual([{id: 'a', name: 'A', seconds: 240}, {id: 'b', name: 'B', seconds: 180}])
    })
    it('takes no lift once they have stopped', () => {
        const s = suggestMeet(graph, [at('a', A), at('v', V)], {noLifts: true})!
        expect([s.lift, s.end, s.reach[0].seconds]).toEqual(['Talbahn', 'bottom', 320])
    })
    it('leaves out who cannot be seen, and says who', () => {
        const far: Member = {...at('far', A), lat: 40, lon: 3}
        const s = suggestMeet(graph, [at('a', A), at('b', B), at('c', null), at('old', V, 400), far])!
        expect(s.reach.map(r => r.id).sort()).toEqual(['a', 'b'])
        expect(s.without).toEqual(['C', 'OLD', 'FAR'])
    })
    it('ages a position by the time since the list came', () => {
        expect(suggestMeet(graph, [at('a', A), at('b', B, 200)], {elapsed: 150})).toBeNull()
    })
    it('is nothing for one person, or where no place is reached by both', () => {
        expect(suggestMeet(graph, [at('a', A)])).toBeNull()
        const apart = parseRoutes({format: 2, nodes: [pt(0, 0), pt(0, 1000), pt(5000, 0), pt(5000, 1000)], runs: [['L', null], ['R', null]],
            edges: [[0, 1, LIFT, 60, null, 0, 0, 0], [2, 3, LIFT, 60, null, 0, 1, 1]], geoms: [[pt(0, 0), pt(0, 1000)], [pt(5000, 0), pt(5000, 1000)]]})
        const p = (id: string, x: number): Member => ({id, name: id, lat: pt(x, 0)[1], lon: pt(x, 0)[0], acc: 5, age: 0, eta: null})
        expect(suggestMeet(apart, [p('a', 0), p('b', 5000)])).toBeNull()
    })
})
