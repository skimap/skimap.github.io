import {describe, expect, it} from 'vitest'
import {edgesNear, planned, route} from './graph'
import {g, ll} from './testNet'
import {asWay, avoidedAt, backTo, closedBy, closedEdges, groomed, moving, otherWays, trip, wayKey, worthShowing, type Way} from './ways'

const top = ll(0, 3000), valley = ll(0, 0)
const way = (p: ReturnType<typeof trip>): Way => { const w = asWay(p); if (!w) throw new Error('no way'); return w }
const names = (w: Way) => w.result.steps.map(s => s.name ?? s.kind)
const all = (...a: Parameters<typeof otherWays>) => [...otherWays(...a)].filter(w => w !== null)

describe('closed edges and weights in the search', () => {
    it('keeps off a closed edge', () => {
        expect(names(way(planned(g, top, valley, 'fastest', {avoid: new Set([1])})))).toEqual(['West'])
    })
    it('lets somebody who stands on a closed slope ski it to its end', () => {
        const w = way(planned(g, ll(0, 2000), valley, 'fastest', {avoid: new Set([0])}))
        expect(names(w)).toEqual(['Mid'])
        expect(w.result.total).toBeCloseTo(400, 0)
    })
    it('has no way to a place on a closed slope', () => {
        expect(planned(g, top, ll(0, 700), 'fastest', {avoid: new Set([1])}).result.ok).toBe(false)
    })
    it('tells the true times of a way that a weight has chosen, and where they are spent', () => {
        const w = way(planned(g, top, valley, 'fastest', {weight: e => e < 2 ? 2 : 1}))
        expect(names(w)).toEqual(['West'])
        expect(w.result.total).toBeCloseTo(660)
        expect([...w.used]).toEqual([[2, 330], [3, 330]])
    })
    it('says the same as route()', () => {
        expect(planned(g, top, valley, 'blue').result).toEqual(route(g, top, valley, 'blue'))
    })
})

describe('edgesNear', () => {
    it('finds lifts and slopes around a place, the nearest first', () => {
        expect(edgesNear(g, ll(0, 700), 50).map(n => n.edge)).toEqual([1, 7])
        expect(edgesNear(g, ll(700, 3500), 50)).toEqual([])
    })
})

describe('avoided places', () => {
    it('a tap means the nearest lift or slope, or nothing', () => {
        expect(avoidedAt(g, ll(1, 1200))).toEqual({at: ll(1, 1200), kind: 'slope'})
        expect(avoidedAt(g, ll(30, 1500))?.kind).toBe('lift')
        expect(avoidedAt(g, ll(700, 3500))).toBeNull()
    })
    it('a slope closes the stretch, not the lift beside it nor the rest of the slope', () => {
        expect(closedBy(g, {at: ll(0, 700), kind: 'slope'})).toEqual([1])
    })
    it('a lift closes the lift, not the slope under it', () => {
        expect(closedBy(g, {at: ll(5, 700), kind: 'lift'})).toEqual([7])
    })
    it('a slope chosen by its name closes all of it', () => {
        expect(closedBy(g, {at: ll(0, 700), kind: 'run'})).toEqual([0, 1])
    })
    it('closes nothing where nothing is', () => {
        expect(closedEdges(g, [{at: ll(700, 3500), kind: 'slope'}, {at: ll(700, 3500), kind: 'lift'}]).size).toBe(0)
    })
})

describe('trip', () => {
    it('without stops is the plain way', () => {
        expect(trip(g, top, valley, 'fastest')).toEqual(planned(g, top, valley, 'fastest'))
    })
    it('goes through the stops in their order and says when it is there', () => {
        const w = way(trip(g, top, valley, 'fastest', {stops: [ll(1500, 1500), ll(-1500, 1500)]}))
        expect(names(w)).toEqual(['East', 'East', 'Lift', 'West', 'West'])
        expect(w.result.stops).toEqual([{step: 1, at: 390}, {step: 4, at: 390 + 390 + 600 + 330}])
        expect(w.result.total).toBeCloseTo(390 + 390 + 600 + 660)
        expect(w.result.lifts).toBe(1)
        expect(w.result.steepest).toBe(50)
        let t = 0
        for (const s of w.result.steps) { expect(s.startOffset).toBeCloseTo(t); t += s.time }
    })
    it('stops in the middle of a slope and goes on from there', () => {
        const w = way(trip(g, top, valley, 'fastest', {stops: [ll(-750, 750)]}))
        expect(names(w)).toEqual(['West', 'West'])
        expect(w.result.total).toBeCloseTo(660, 0)
    })
    it('takes a stop at the start, and two at one place', () => {
        const w = way(trip(g, top, valley, 'fastest', {stops: [top, ll(0, 1500), ll(0, 1500)]}))
        expect(w.result.total).toBeCloseTo(600, 0)
        expect(w.result.stops!.map(s => s.step)).toEqual([0, 1, 1])
    })
    it('says which leg has no way', () => {
        expect(trip(g, top, valley, 'fastest', {stops: [ll(-1500, 1500), ll(9000, 9000)]}).result).toEqual({ok: false, reason: 'end-off-network', leg: 1})
        expect(trip(g, top, valley, 'fastest', {stops: [ll(300, 4000)]}).result).toEqual({ok: false, reason: 'no-route', leg: 1})
    })
    it('keeps to the colour, without lifts and off closed stretches on every leg', () => {
        expect(trip(g, top, valley, 'red', {stops: [ll(1500, 1500)]}).result.ok).toBe(false)
        expect(trip(g, top, valley, 'fastest', {stops: [ll(1500, 1500), ll(-1500, 1500)], noLifts: true}).result).toMatchObject({ok: false, leg: 1})
        expect(names(way(trip(g, top, top, 'fastest', {stops: [valley], avoid: new Set([0])})))).toEqual(['West', 'Lift'])
    })
    it('counts the sun of a later leg at the later time', () => {
        const seen: number[] = []
        trip(g, top, valley, 'fastest', {stops: [ll(-1500, 1500)], factor: (e, at) => { if (e === 3) seen.push(at); return 1 }})
        expect(Math.min(...seen)).toBeGreaterThanOrEqual(329)
    })
})

describe('breaks', () => {
    const stops = [ll(1500, 1500), ll(-1500, 1500)]
    it('move everything after their stop, and are no part of the time on the move', () => {
        const plain = way(trip(g, top, valley, 'fastest', {stops})).result, w = way(trip(g, top, valley, 'fastest', {stops, pauses: [45, 0]})).result
        expect(w.stops).toEqual([{step: 1, at: 390, pause: 2700}, {step: 4, at: 2700 + 390 + 390 + 600 + 330}])
        expect(w.steps.map((s, i) => Math.round(s.startOffset - plain.steps[i].startOffset))).toEqual([0, 2700, 2700, 2700, 2700])
        expect(w).toMatchObject({total: plain.total + 2700, pause: 2700})
        expect(moving(w)).toBeCloseTo(plain.total)
        expect(moving(plain)).toBe(plain.total)
    })
    it('leave no trace where there are none', () => {
        expect(trip(g, top, valley, 'fastest', {stops, pauses: [0, 0]})).toEqual(trip(g, top, valley, 'fastest', {stops}))
    })
    it('are over before the sun of the next leg counts', () => {
        const seen: number[] = []
        trip(g, top, valley, 'fastest', {stops: [ll(-1500, 1500)], pauses: [60], factor: (e, at) => { if (e === 3) seen.push(at); return 1 }})
        expect(Math.max(...seen)).toBeGreaterThanOrEqual(3600 + 329)
    })
    it('make no way "not much longer"', () => {
        const of = (edge: number, total: number, pause: number): Way => ({used: new Map([[edge, total]]),
            result: {ok: true, steps: [], total: total + pause, lifts: 0, steepest: null, steepestEst: false, ...(pause ? {pause} : {})}})
        for (const pause of [0, 5400]) {
            expect(worthShowing(of(1, 1200, pause), [of(0, 600, pause)])).toBe(false)
            expect(worthShowing(of(1, 800, pause), [of(0, 600, pause)])).toBe(true)
        }
    })
})

describe('other ways', () => {
    const first = way(trip(g, top, valley, 'fastest'))
    it('finds ways that differ and are not much longer, three in all', () => {
        expect(all(g, top, valley, 'fastest', {}, [first]).map(names)).toEqual([['West'], ['East']])
    })
    it('keeps to the colour and off closed stretches', () => {
        expect(all(g, top, valley, 'red', {}, [first]).map(names)).toEqual([['West']])
        expect(all(g, top, valley, 'fastest', {avoid: new Set([2])}, [first]).map(names)).toEqual([['East']])
    })
    it('does not count a way that only leaves the chosen one for a moment', () => {
        const near = ll(0, 200)
        const w = way(trip(g, near, valley, 'fastest'))
        expect(all(g, near, valley, 'fastest', {}, [w])).toEqual([])
    })
    it('begins beside the ways it is given', () => {
        const west = way(planned(g, top, valley, 'fastest', {weight: e => e < 2 ? 9 : 1}))
        expect(all(g, top, valley, 'fastest', {}, [west, first]).map(names)).toEqual([['East']])
    })
    it('ends after a few tries', () => {
        expect([...otherWays(g, top, valley, 'blue', {}, [way(trip(g, top, valley, 'blue'))])].length).toBeLessThanOrEqual(6)
    })
})

describe('the chosen way while following', () => {
    const west = way(planned(g, top, valley, 'fastest', {weight: e => e < 2 ? 9 : 1}))
    const chosen = new Set(west.used.keys())
    it('stays the chosen one from the start on', () => {
        expect(wayKey(backTo(g, top, valley, 'fastest', {}, chosen, way(trip(g, top, valley, 'fastest'))))).toBe(wayKey(west))
        const slow = new Set([6]), quick = way(trip(g, top, valley, 'fastest'))
        expect(names(backTo(g, top, valley, 'fastest', {}, slow, quick))).toEqual(['Mid'])
        expect(names(backTo(g, top, valley, 'fastest', {}, slow, quick, true))).toEqual(['Slow'])
    })
    it('is given up when the skier has left it for good', () => {
        const at = ll(0, 1400)
        expect(names(backTo(g, at, valley, 'fastest', {}, chosen, way(trip(g, at, valley, 'fastest'))))).toEqual(['Mid'])
    })
})

describe('groomed', () => {
    const wild = {...g, edges: g.edges.map(e => e.run === 0 ? {...e, wild: true} : e)}
    it('is the same network where every slope is groomed', () => { expect(groomed(g)).toBe(g) })
    it('leaves the ungroomed routes out, and the walks up the others still know their slope', () => {
        const r = groomed(wild)
        expect(r.edges.some(e => e.wild)).toBe(false)
        for (const [i, e] of r.edges.entries()) if (e.back !== undefined) expect(r.edges[e.back].up).toBe(i)
        const names = (n: typeof g) => { const x = trip(n, ll(0, 3000), ll(0, 0), 'fastest').result; return x.ok ? x.steps.map(s => s.name) : null }
        expect(names(wild)).toEqual(['Mid'])
        expect(names(r)).toEqual(['West'])
    })
})

describe('points on the way', () => {
    it('split no slope, while a stop does', () => {
        const at = {stops: [ll(-750, 2250)]}
        const names = (o: object) => { const x = trip(g, ll(0, 3000), ll(0, 0), 'fastest', {...at, ...o}).result; return x.ok ? x.steps.map(s => s.name) : null }
        expect(names({})).toEqual(['West', 'West'])
        const x = trip(g, ll(0, 3000), ll(0, 0), 'fastest', {...at, through: true}).result
        expect(x.ok && [x.steps.map(s => [s.name, Math.round(s.time)]), x.stops?.length]).toEqual([[['West', 660]], 1])
        expect(x.ok && x.stops?.[0]).toMatchObject({step: 0, at: expect.closeTo(165, 3)})
        expect(x.ok && x.stops?.[0].along).toBeCloseTo(1061, -1)
    })
})
