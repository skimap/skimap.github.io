import {describe, expect, it} from 'vitest'
import {areaFileUrl, areasAt, areasMeeting, hasRoutes, mergeGraphs, parseIndex} from './areaRoutes'
import {parseRoutes, route} from './graph'
import type {LatLon} from './graph'
import {TILES_BASE, type Manifest} from '../map/manifest'
import {FULL} from '../map/manifest.test'

const INDEX_JSON = {format: 1, areas: [
    ['big', 10, 46, 12, 48, 'aaaa'],
    ['small', 10.5, 46.5, 10.7, 46.7, 'bbbb'],
    ['far', 5, 44, 5.2, 44.2, 'cccc'],
]}

describe('parseIndex', () => {
    it('reads the boxes and hashes', () => {
        const idx = parseIndex(INDEX_JSON)
        expect(idx.areas).toHaveLength(3)
        expect(idx.areas[1]).toEqual({id: 'small', west: 10.5, south: 46.5, east: 10.7, north: 46.7, hash: 'bbbb'})
    })
    it('rejects another format or a malformed file', () => {
        expect(() => parseIndex({format: 2, areas: []})).toThrow()
        expect(() => parseIndex({format: 1})).toThrow()
        expect(() => parseIndex(null)).toThrow()
    })
})

describe('areasAt', () => {
    const idx = parseIndex(INDEX_JSON)
    it('finds the box around a point', () => {
        expect(areasAt(idx, [44.1, 5.1]).map(a => a.id)).toEqual(['far'])
    })
    it('pads the boxes by 500 m', () => {
        // 0.003 degrees of latitude is 333 m: inside the padding; 0.01 is 1.1 km: outside
        expect(areasAt(idx, [44.203, 5.1]).map(a => a.id)).toEqual(['far'])
        expect(areasAt(idx, [44.21, 5.1])).toEqual([])
    })
    it('lists the smallest box first when boxes are nested', () => {
        expect(areasAt(idx, [46.6, 10.6]).map(a => a.id)).toEqual(['small', 'big'])
    })
    it('is empty outside every box', () => {
        expect(areasAt(idx, [0, 0])).toEqual([])
    })
})

describe('areaFileUrl and hasRoutes', () => {
    const m: Manifest = {...FULL, routeseu: 'v/1/routes-eu.json'}
    it('builds the area file path under the tiles base', () => {
        expect(areaFileUrl(m, 'abcd')).toBe(`${TILES_BASE}/routes/eu/abcd.json`)
    })
    it('offers routes with routes.json, the area index, or both', () => {
        expect(hasRoutes(FULL)).toBe(false)
        expect(hasRoutes({...FULL, routes: 'v/1/routes.json'})).toBe(true)
        expect(hasRoutes(m)).toBe(true)
    })
})

const M_PER_DEG = 111195
// A little two-lift network around [lat0, lon0]: lift A->B, ski B->C, ski B->A (back down)
function part(lat0: number, lon0: number, label: string) {
    const pt = (x: number, y: number): [number, number] => [lon0 + x / (M_PER_DEG * Math.cos(lat0 * Math.PI / 180)), lat0 + y / M_PER_DEG]
    const nodes = [pt(0, 0), pt(0, 1000), pt(1000, 1000)]
    return {
        format: 2, nodes, ids: ['a', 'b', 'c'],
        runs: [[label + ' lift', null], [label + ' run', 20]],
        // [from, to, kind, time, max, est, run, geom]
        edges: [[0, 1, 0, 600, null, 0, 0, 0], [1, 2, 1, 200, 20, 1, 1, 1], [1, 0, 1, 150, 20, 1, 1, 2]],
        geoms: [[nodes[0], nodes[1]], [nodes[1], nodes[2]], [nodes[1], nodes[0]]],
    }
}
const ll = (lat0: number, lon0: number, x: number, y: number): LatLon =>
    [lat0 + y / M_PER_DEG, lon0 + x / (M_PER_DEG * Math.cos(lat0 * Math.PI / 180))]

describe('mergeGraphs', () => {
    const a = parseRoutes(part(46, 10, 'A'))
    const b = parseRoutes(part(45, 6, 'B'))
    const merged = mergeGraphs([a, b])

    it('offsets nodes, edges, geometries and runs', () => {
        expect(merged.nodes).toHaveLength(6)
        expect(merged.edges).toHaveLength(a.edges.length + b.edges.length)
        expect(merged.geoms).toHaveLength(6)
        expect(merged.cum).toHaveLength(6)
        expect(merged.runs).toHaveLength(4)
        expect(merged.ids).toHaveLength(6)
        const second = a.edges.length, e = merged.edges[second]
        expect([e.from, e.to, e.geom, e.run]).toEqual([3, 4, 3, 2])
        expect(merged.edges[second + 1].name).toBe('B run')
        expect(merged.edges[second + 1].run).toBe(3)
        // a slope and the walk up it keep pointing at each other
        merged.edges.forEach((x, i) => { if (x.back !== undefined) expect(merged.edges[x.back].up).toBe(i) })
        expect(merged.edges[second + 1].back).toBeGreaterThan(second)
        expect(merged.outStart.length).toBe(7)
        // every node's out edges leave that node
        for (let n = 0; n < 6; n++) for (let k = merged.outStart[n]; k < merged.outStart[n + 1]; k++) expect(merged.edges[merged.out[k]].from).toBe(n)
    })
    it('keeps edges without a run or geometry at -1', () => {
        const w = parseRoutes({...part(46, 10, 'A'), edges: [[0, 1, 2, 100, null, 0, -1, -1]]})
        const m = mergeGraphs([w, parseRoutes(part(45, 6, 'B'))])
        expect([m.edges[0].run, m.edges[0].geom]).toEqual([-1, -1])
    })
    it('finds in each part the same route as the part alone', () => {
        for (const [lat0, lon0, single] of [[46, 10, a], [45, 6, b]] as const) {
            const from = ll(lat0, lon0, 0, 0), to = ll(lat0, lon0, 1000, 1000)
            const alone = route(single, from, to, 'fastest')
            const both = route(merged, from, to, 'fastest')
            expect(alone.ok && both.ok).toBe(true)
            if (alone.ok && both.ok) {
                expect(both.total).toBe(alone.total)
                expect(both.steps.map(s => [s.kind, s.name])).toEqual(alone.steps.map(s => [s.kind, s.name]))
            }
        }
    })
    it('never connects the two parts', () => {
        const r = route(merged, ll(46, 10, 0, 0), ll(45, 6, 1000, 1000), 'fastest')
        expect(r.ok).toBe(false)
    })
    it('returns a single graph unchanged and an empty one for none', () => {
        expect(mergeGraphs([a])).toBe(a)
        expect(mergeGraphs([]).nodes).toEqual([])
    })
})

describe('areasMeeting', () => {
    const idx = parseIndex(INDEX_JSON)
    it('lists the areas whose boxes meet an extent [west, south, east, north]', () => {
        expect(areasMeeting(idx, [10.6, 46.6, 10.9, 46.9]).map(a => a.id).sort()).toEqual(['big', 'small'])
        expect(areasMeeting(idx, [4.9, 43.9, 5.05, 44.05]).map(a => a.id)).toEqual(['far'])
        expect(areasMeeting(idx, [20, 40, 21, 41])).toEqual([])
    })
    it('counts boxes that only touch the extent', () => {
        expect(areasMeeting(idx, [12, 47, 13, 49]).map(a => a.id)).toEqual(['big'])
    })
})
