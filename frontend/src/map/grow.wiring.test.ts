// The ski day and the planned route draw themselves: what they hand to growLines, and what the map shows meanwhile.
import {beforeEach, describe, expect, it, vi} from 'vitest'
import type {GrowOptions} from './growLine'
import {CASING_LAYER, LAYER, showPreview, SOURCE} from '../day/preview'
import {setPins, setRoute} from './routeLayer'
import type {RouteResult} from '../route/graph'

const h = vi.hoisted(() => ({can: true, runs: [] as {o: unknown; stop: ReturnType<typeof import('vitest')['vi']['fn']>}[]}))
vi.mock('./growLine', async original => ({
    ...await original<typeof import('./growLine')>(),
    canGrow: () => h.can,
    growLines: (_: unknown, o: unknown) => { const stop = vi.fn(); h.runs.push({o, stop}); return stop },
}))
const run = (i = -1) => h.runs[i < 0 ? h.runs.length + i : i] as {o: GrowOptions; stop: ReturnType<typeof vi.fn>}

function fakeMap() {
    const sources = new Map<string, {data: unknown; setData: (d: unknown) => void}>()
    const layers = new Map<string, Record<string, unknown>>()
    return {
        sources, layers, opacity: (id: string) => layers.get(id)?.['line-opacity'] ?? 1,
        getSource: (id: string) => sources.get(id), getLayer: (id: string) => layers.get(id),
        addSource: (id: string, s: {data: unknown}) => { const e = {data: s.data, setData: (d: unknown) => { e.data = d }}; sources.set(id, e) },
        addLayer: (l: {id: string; paint: Record<string, unknown>}) => layers.set(l.id, {...l.paint}),
        removeLayer: (id: string) => layers.delete(id), removeSource: (id: string) => sources.delete(id),
        setPaintProperty: (id: string, k: string, v: unknown) => { layers.get(id)![k] = v },
        isSourceLoaded: () => true, on: vi.fn(), off: vi.fn(), fitBounds: vi.fn(), getBearing: () => 0,
    }
}
beforeEach(() => { h.can = true; h.runs.length = 0; vi.stubGlobal('window', {innerHeight: 800}) })

describe('a shown ski day', () => {
    const parts = [{points: [[47.2, 12.7, 2000, 0], [47.19, 12.71, 1900, 0]]}, {points: [[47.2, 12.7, 2000, 9], [47.18, 12.72, 1800, 9]]}] as never
    it('grows run after run, from the top, and then the map shows it', () => {
        const m = fakeMap()
        showPreview(m as never, parts)
        const lines = run().o.lines
        expect(lines[0].coords[0]).toEqual([12.7, 47.2])
        expect(lines[lines.length - 1].coords.slice(-1)).toEqual([[12.72, 47.18]])
        expect([run().o.width, run().o.casing]).toEqual([4, 8])
        expect([m.opacity(LAYER), m.opacity(CASING_LAYER)]).toEqual([0, 0])
        run().o.done()
        expect([m.opacity(LAYER), m.opacity(CASING_LAYER)]).toEqual([1, 1])
    })
    it('grows in the steepness colours the map then shows', () => {
        const m = fakeMap()
        // 1112 m of 10 % and then 1112 m of 45 %, in steps of 111 m
        const points = Array.from({length: 21}, (_, i) => [47 - i / 1000, 13, 2000 - (i <= 10 ? i * 13 : 130 + (i - 10) * 50), i * 20])
        showPreview(m as never, [{points}] as never)
        const {features} = m.sources.get(SOURCE)!.data as {features: {properties: {color: string}; geometry: {coordinates: unknown}}[]}
        expect(features.map(f => f.properties.color)).toEqual(['#2f86e0', '#4b4b4b'])
        expect(run().o.lines.map(l => [l.color, l.coords])).toEqual(features.map(f => [f.properties.color, f.geometry.coordinates]))
        expect(m.layers.get(LAYER)!['line-color']).toEqual(['get', 'color'])
    })
    it('takes no longer than 2.6 seconds, however many runs it has', () => {
        showPreview(fakeMap() as never, Array.from({length: 40}, () => (parts as unknown[])[0]) as never)
        expect(run().o.ms).toBe(2600)
    })
    it('is gone at once when it is closed while it grows', () => {
        const m = fakeMap()
        showPreview(m as never, parts)()
        expect(run().stop).toHaveBeenCalled()
        expect(m.layers.size).toBe(0)
    })
    it('is whole at once for people who asked for less motion', () => {
        h.can = false
        const m = fakeMap()
        showPreview(m as never, parts)
        expect(h.runs).toHaveLength(0)
        expect(m.opacity(LAYER)).toBe(1)
    })
})

describe('a planned route', () => {
    const step = (kind: 'lift' | 'ski' | 'walk', grade: number | null) =>
        ({kind, name: null, time: 60, grade, coords: [[12, 47], [12.001, 47.001]] as [number, number][], startOffset: 0, est: false, run: -1, runGrade: null})
    const route = (grade: number): RouteResult => ({ok: true, total: 1, lifts: 1, steepest: grade, steepestEst: false, steps: [step('walk', null), step('lift', null), step('ski', grade)]})
    const over: [number, number][] = [[12, 47], [12.001, 47.001]]
    const SKI = 'route-ski'
    it('grows when it is new, as the map draws it, with A and B on top', () => {
        const m = fakeMap()
        setRoute(m as never, route(20), over)
        const o = run().o
        expect(o.lines.map(l => [l.color, l.dash, !!l.round])).toEqual([['#6b7280', [0.6, 12], true], ['#141a26', [12, 7.2], false], ['#0d4fb0', undefined, false]])
        expect([o.width, o.casing, o.markers]).toEqual([6, 10, over])
        expect(m.opacity(SKI)).toBe(0)
        o.done()
        expect(m.opacity(SKI)).toBe(1)
    })
    it('carries on when the same route is drawn again meanwhile', () => {
        const m = fakeMap(), r = route(20)
        setRoute(m as never, r, over)
        setRoute(m as never, r)
        expect(run().stop).not.toHaveBeenCalled()
        expect(m.opacity(SKI)).toBe(0)
    })
    it('gives way to another route, which the old one fades under', () => {
        const m = fakeMap()
        setRoute(m as never, route(45), over)
        setRoute(m as never, route(20), over)
        expect(run(0).stop).toHaveBeenCalled()
        expect(run(1).o.before!.map(l => l.color)).toEqual(['#6b7280', '#141a26', '#141a26'])
    })
    it('is shown whole when nothing asks it to grow, as while following, and is cleared at once', () => {
        const m = fakeMap()
        setRoute(m as never, route(20), over)
        setRoute(m as never, route(30))
        expect(run().stop).toHaveBeenCalled()
        expect(m.opacity(SKI)).toBe(1)
        setRoute(m as never, null)
        expect((m.sources.get('route')!.data as {features: unknown[]}).features).toEqual([])
    })
    it('fades when it is cleared', () => {
        const m = fakeMap()
        setRoute(m as never, route(20))
        setRoute(m as never, null)
        expect([run().o.lines, run().o.before!.length, run().o.ms]).toEqual([[], 3, 350])
        h.can = false
        setRoute(m as never, route(20))
        setRoute(m as never, null)
        expect(h.runs).toHaveLength(1)
    })
    it('takes A and B along when it is cleared, and shows new ones at once', () => {
        vi.useFakeTimers()
        const m = fakeMap(), there = () => (m.sources.get('pins')!.data as {features: unknown[]}).features.length
        const pins = [{at: {lat: 47, lon: 12}, label: 'A'}, {at: {lat: 47.1, lon: 12}, label: 'B'}] as never
        const seen = () => m.layers.get('pins-circle')!['circle-opacity'] ?? 1
        setRoute(m as never, route(20), over)
        run().o.over!()
        setPins(m as never, pins)
        setRoute(m as never, null)
        setPins(m as never, [])
        expect(run().o.markers).toEqual(over)
        expect([there(), seen()]).toEqual([2, 0])
        vi.advanceTimersByTime(400)
        expect([there(), seen()]).toEqual([0, 1])
        setPins(m as never, pins)
        setPins(m as never, [])
        setPins(m as never, pins)
        vi.advanceTimersByTime(400)
        expect([there(), seen()]).toEqual([2, 1])
        vi.useRealTimers()
    })
    it('can be cleared while the drawn line still covers the real one', () => {
        const m = fakeMap()
        setRoute(m as never, route(20), over)
        run().o.done()
        setRoute(m as never, null)
        expect(run(0).stop).toHaveBeenCalled()
    })
    it('is whole at once for people who asked for less motion', () => {
        h.can = false
        const m = fakeMap()
        setRoute(m as never, route(20), over)
        expect(h.runs).toHaveLength(0)
        expect(m.opacity(SKI)).toBe(1)
    })
})

describe('the way not taken', () => {
    const way = (name: string): RouteResult => ({ok: true, total: 60, lifts: 0, steepest: 20, steepestEst: false,
        steps: [{kind: 'ski', name, time: 60, grade: 20, coords: [[12, 47], [12.01, 47.01]], startOffset: 0, est: false, run: -1, runGrade: null}]})
    const count = (m: ReturnType<typeof fakeMap>) => (m.sources.get('route-other')!.data as {features: unknown[]}).features.length
    it('lies under the route, and goes with it', () => {
        const m = fakeMap()
        setRoute(m as never, way('Sun'), undefined, [way('Shade')])
        expect(count(m)).toBe(1)
        expect([...m.layers.keys()].indexOf('route-other')).toBeLessThan([...m.layers.keys()].indexOf('route-casing'))
        setRoute(m as never, way('Sun'))
        expect(count(m)).toBe(0)
        expect(m.layers.get('route-other')!['line-opacity-transition']).toEqual({duration: 350, delay: 0})
        setRoute(m as never, way('Sun'), undefined, [way('Shade')])
        setRoute(m as never, null)
        expect(count(m)).toBe(0)
    })
})
