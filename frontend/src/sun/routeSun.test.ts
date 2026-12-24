import {describe, expect, it} from 'vitest'
import {parseRoutes, route, type LatLon, type RouteResult} from '../route/graph'
import type {Forecast} from './forecast'
import type {SunBlock} from './format'
import {DIRS} from './light'
import {litShare, MAX_EXTRA_S, sunField, sunRoute} from './routeSun'

const M_PER_DEG = 111195, COS = Math.cos(47 * Math.PI / 180)
const pt = (x: number, y: number): [number, number] => [12 + x / (M_PER_DEG * COS), 47 + y / M_PER_DEG]
const ll = (x: number, y: number): LatLon => [47 + y / M_PER_DEG, 12 + x / (M_PER_DEG * COS)]
const SKI = 1

// Top (0,0) to bottom (1000,-1000): straight down in the shade, or round by the east in the sun.
const TOP: [number, number] = [0, 0], EAST: [number, number] = [1400, -200], DOWN: [number, number] = [1000, -1000]
function graph(sunnyTime = 200, sunnyGrade = 20) {
    const nodes = [TOP, EAST, DOWN]
    return parseRoutes({format: 2, nodes: nodes.map(([x, y]) => pt(x, y)), ids: ['t', 'e', 'd'],
        runs: [['Shade', 0], ['Sun', 0]],
        edges: [[0, 2, SKI, 200, 20, 0, 0, 0], [0, 1, SKI, sunnyTime / 2, sunnyGrade, 0, 1, 1], [1, 2, SKI, sunnyTime / 2, sunnyGrade, 0, 1, 2]],
        geoms: [[TOP, DOWN], [TOP, EAST], [EAST, DOWN]].map(g => g.map(([x, y]) => pt(x, y)))})
}
/** Samples every 20 m along the lines; `lit`: the skyline is low (sun all day) or a wall. */
function block(lines: {from: [number, number]; to: [number, number]; lit: boolean}[]): SunBlock {
    const lon: number[] = [], lat: number[] = [], wall: boolean[] = []
    for (const l of lines) {
        const n = Math.ceil(Math.hypot(l.to[0] - l.from[0], l.to[1] - l.from[1]) / 20)
        for (let i = 0; i <= n; i++) {
            const p = pt(l.from[0] + (l.to[0] - l.from[0]) * i / n, l.from[1] + (l.to[1] - l.from[1]) * i / n)
            lon.push(p[0]); lat.push(p[1]); wall.push(!l.lit)
        }
    }
    const horizon = new Uint8Array(lon.length * DIRS)
    wall.forEach((w, i) => { if (w) horizon.fill(170, i * DIRS, (i + 1) * DIRS) })
    return {info: {name: 'T', lat: 47, lon: 12, elev: 1500, tz: 'Europe/Vienna', trees: false, bbox: [11.9, 46.9, 12.1, 47.1],
        spacing: 20, samples: lon.length, offset: 0, length: 1}, edges: [],
        lon: Float64Array.from(lon), lat: Float64Array.from(lat), aspect: new Uint8Array(lon.length), horizon}
}
const BOTH = block([{from: TOP, to: DOWN, lit: false}, {from: TOP, to: EAST, lit: true}, {from: EAST, to: DOWN, lit: true}])
const at = (hhmm: string) => new Date(`2027-01-15T${hhmm}:00+01:00`)
const clouds = (cloud: number): Forecast => ({fetchedAt: 0, hours: ['14', '15', '16'].flatMap(d =>
    Array.from({length: 24}, (_, h) => ({t: `2027-01-${d}T${String(h).padStart(2, '0')}:00`, temp: 0, cloud, snow: 0})))})
const names = (r: RouteResult) => r.ok ? r.steps.map(s => s.name) : r.reason
const plan = (g: ReturnType<typeof graph>, depart = at('11:00'), f: Forecast | null = null, b = BOTH, mode: 'fastest' | 'blue' = 'fastest') =>
    sunRoute(g, ll(...TOP), ll(...DOWN), mode, {}, sunField(b, f), depart)

describe('route with a cost factor', () => {
    it('chooses by the factor and still tells the true times', () => {
        const r = route(graph(260), ll(...TOP), ll(...DOWN), 'fastest', {factor: e => e === 0 ? 3 : 1})
        expect(names(r)).toEqual(['Sun'])
        expect(r.ok && r.total).toBe(260)
    })
    it('never makes an edge cheaper than its time', () => {
        const r = route(graph(260), ll(...TOP), ll(...DOWN), 'fastest', {factor: e => e === 0 ? 1 : 0})
        expect(names(r)).toEqual(['Shade'])
    })
    it('tells the factor when the skier gets to the edge', () => {
        const seen = new Map<number, number>()
        route(graph(260), ll(...TOP), ll(...DOWN), 'fastest', {factor: (e, t) => { seen.set(e, t); return e === 0 ? 3 : 1 }})
        expect(seen.get(2)).toBe(130)
    })
})

describe('sunRoute', () => {
    it('takes the sunny way and says how much is in the sun and how much longer it takes', () => {
        const {result, sun} = plan(graph(260))
        expect(names(result)).toEqual(['Sun'])
        expect(sun).toMatchObject({kind: 'sunnier', extra: 60, day: null})
        expect(sun && 'share' in sun && sun.share).toBeCloseTo(1, 1)
        expect(sun?.kind === 'sunnier' && sun.plain).toBeCloseTo(0, 1)
        expect(sun?.kind === 'sunnier' && names(sun.instead)).toEqual(['Shade'])
    })
    it('keeps the plain way when the sunny one is more than ten minutes longer', () => {
        expect(MAX_EXTRA_S).toBe(600)
        const {result, sun} = plan(graph(200 + 601))
        expect(names(result)).toEqual(['Shade'])
        expect(sun).toMatchObject({kind: 'same', share: 0})
    })
    it('keeps the plain way when the gain is under ten points', () => {
        const nearly = block([{from: TOP, to: DOWN, lit: true}, {from: TOP, to: EAST, lit: true}, {from: EAST, to: DOWN, lit: true}])
        expect(plan(graph(260), at('11:00'), null, nearly).sun).toMatchObject({kind: 'same', share: 1})
    })
    it('never goes over the grade limit for the sun', () => {
        const {result, sun} = plan(graph(260, 35), at('11:00'), null, BOTH, 'blue')
        expect(names(result)).toEqual(['Shade'])
        expect(sun).toMatchObject({kind: 'same'})
    })
    it('does not count on the sun under thick cloud', () => {
        const {result, sun} = plan(graph(260), at('11:00'), clouds(95))
        expect(names(result)).toEqual(['Shade'])
        expect(sun).toEqual({kind: 'cloud', day: null})
        expect(plan(graph(260), at('11:00'), clouds(30)).sun).toMatchObject({kind: 'sunnier'})
    })
    it('says that it knows nothing where the sun data is of another place', () => {
        const far = block([{from: [0, 5000], to: [1000, 5000], lit: true}])
        const {result, sun} = plan(graph(260), at('11:00'), null, far)
        expect(names(result)).toEqual(['Shade'])
        expect(sun).toEqual({kind: 'unknown'})
    })
    it('chooses for ten in the morning when the sun is down: the next day in the evening, the same day at dawn', () => {
        const evening = plan(graph(260), at('20:00'))
        expect(names(evening.result)).toEqual(['Sun'])
        expect(evening.sun).toMatchObject({kind: 'sunnier', day: new Date('2027-01-16T10:00:00+01:00')})
        expect(plan(graph(260), at('05:00')).sun).toMatchObject({day: new Date('2027-01-15T10:00:00+01:00')})
    })
    it('has no answer without a route, nor on a way without a slope', () => {
        expect(sunRoute(graph(), ll(0, 0), ll(0, 90000), 'fastest', {}, sunField(BOTH, null), at('11:00')).sun).toBeNull()
        expect(sunRoute(graph(), ll(...TOP), ll(0, 40), 'fastest', {}, sunField(BOTH, null), at('11:00')).sun).toBeNull()
    })
})

describe('litShare', () => {
    it('counts the metres it knows and gives null when it knows under half of them', () => {
        const r = route(graph(), ll(...TOP), ll(...DOWN), 'fastest')
        if (!r.ok) throw new Error(r.reason)
        const half: [number, number] = [500, -500], most: [number, number] = [700, -700], little: [number, number] = [300, -300]
        const f = (b: SunBlock) => litShare(r, sunField(b, null), at('11:00'))
        expect(f(block([{from: TOP, to: half, lit: true}, {from: half, to: DOWN, lit: false}]))).toBeCloseTo(0.5, 1)
        expect(f(block([{from: TOP, to: most, lit: true}]))).toBe(1)
        expect(f(block([{from: TOP, to: little, lit: true}]))).toBeNull()
    })
})

describe('what a sunnier way has to be worth', () => {
    const LIFT = 0, WALK = 2
    // the shady slope, or round: `by` leads to EAST, from there the sunny slope of `m` metres ends at the bottom
    const round = (by: number, bySeconds: number, from: [number, number]) => {
        const nodes = [TOP, from, DOWN]
        const g = parseRoutes({format: 2, nodes: nodes.map(([x, y]) => pt(x, y)), ids: ['t', 'e', 'd'], runs: [['Shade', 0], ['Sun', 0]],
            edges: [[0, 2, SKI, 200, 20, 0, 0, 0], [0, 1, by, bySeconds, null, 0, -1, 1], [1, 2, SKI, 60, 20, 0, 1, 2]],
            geoms: [[TOP, DOWN], [TOP, from], [from, DOWN]].map(l => l.map(([x, y]) => pt(x, y)))})
        return plan(g, at('11:00'), null, block([{from: TOP, to: DOWN, lit: false}, {from, to: DOWN, lit: true}]))
    }
    it('takes a lift to a long sunny slope', () => {
        expect(round(LIFT, 300, [1500, 0]).sun).toMatchObject({kind: 'sunnier'})
    })
    it('does not call a way sunny that mostly rides a lift instead of skiing', () => {
        expect(round(LIFT, 300, [1000, -500]).sun).toMatchObject({kind: 'same', share: 0})
    })
    it('does not send anybody walking for the sun', () => {
        expect(round(WALK, 180, [1500, 0]).sun).toMatchObject({kind: 'same', share: 0})
    })
    it('takes a nearly as sunny way that is much shorter', () => {
        const NEAR: [number, number] = [900, -200], FAR: [number, number] = [2000, -200]
        const lines: [number, number][][] = [[TOP, DOWN], [TOP, NEAR], [NEAR, DOWN], [TOP, FAR], [FAR, DOWN]]
        const g = parseRoutes({format: 2, nodes: [TOP, NEAR, FAR, DOWN].map(([x, y]) => pt(x, y)), ids: ['t', 'n', 'f', 'd'], runs: [['Shade', 0], ['Near', 0], ['Far', 0]],
            edges: [[0, 3, SKI, 500, 20, 0, 0, 0], [0, 1, SKI, 130, 20, 0, 1, 1], [1, 3, SKI, 430, 20, 0, 1, 2], [0, 2, SKI, 430, 20, 0, 2, 3], [2, 3, SKI, 430, 20, 0, 2, 4]],
            geoms: lines.map(l => l.map(([x, y]) => pt(x, y)))})
        const b = block([{from: TOP, to: DOWN, lit: false}, {from: TOP, to: NEAR, lit: true}, {from: NEAR, to: [990, -870], lit: true}, {from: [990, -870], to: DOWN, lit: false},
            {from: TOP, to: FAR, lit: true}, {from: FAR, to: DOWN, lit: true}])
        const {result, sun} = plan(g, at('11:00'), null, b)
        expect(names(result)).toEqual(['Near'])
        expect(sun).toMatchObject({kind: 'sunnier', extra: 60})
    })
})
