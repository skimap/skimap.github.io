import {describe, expect, it} from 'vitest'
import type {RouteOk} from '../route/follow'
import {g, ll, net} from '../route/testNet'
import {planSplit, splitPlaces, type SplitOptions, type SplitPlace} from './split'

const top = ll(0, 3000), valley = ll(0, 0)
const all = (o: SplitOptions, on = g, from = top) => [...splitPlaces(on, from, o)].filter((p): p is SplitPlace => p !== null)
const names = (r: RouteOk) => r.steps.map(s => s.name ?? s.kind)
const min = (r: RouteOk) => Math.round(r.total / 60 * 10) / 10
// A short blue slope from the top to a drag lift that leads back up in two minutes.
const drag = net({nodes: [[600, 2500]], runs: [['Short', 0], ['Drag', 0]], edges: [[0, 6, 1, 60, 10, 0, 6, 9], [6, 0, 0, 120, null, 0, 7, 10]],
  geoms: [[[0, 3000], [600, 2500]], [[600, 2500], [0, 3000]]]})

describe('splitPlaces', () => {
  it('finds the bottom of a lift with a way of each kind, the easier group slower and the harder one faster than usual', () => {
    const [p, ...more] = all({limit: 'red'})
    expect(more).toEqual([])
    expect([p.lift, p.limit, names(p.easy), names(p.hard), min(p.easy), min(p.hard)]).toEqual(['Lift', 'red', ['Mid'], ['East'], 12, 10.4])
    expect(p.at[0]).toBeCloseTo(valley[0], 6)
    expect(p.via).toHaveLength(1)
  })
  it('keeps the easier way within blue', () => {
    const [p] = all({limit: 'blue'})
    expect([names(p.easy), names(p.hard)]).toEqual([['West'], ['Mid']])
  })
  it('leaves closed and ungroomed slopes out', () => {
    expect(all({limit: 'red', closed: new Set([4])})).toEqual([])
    expect(all({limit: 'red'}, {...g, edges: g.edges.map(e => e.run === 2 ? {...e, wild: true} : e)})).toEqual([])
  })
  it('leaves the bottom of a closed lift out', () => { expect(all({limit: 'red', closed: new Set([7])})).toEqual([]) })
  it('needs a steeper way of its own, not the same slope or one beside it', () => {
    expect(all({limit: 'red'}, {...g, edges: g.edges.map(e => e.run === 2 ? {...e, geom: e.geom - 4} : e)})).toEqual([])
  })
  it('gives nothing far from every slope', () => { expect(all({limit: 'red'}, g, ll(9000, 9000))).toEqual([]) })

  it('offers one more ride where the harder way would wait long', () => {
    const [p] = all({limit: 'blue', lifts: true}, drag)
    expect(names(p.hard)).toEqual(['Mid'])
    expect([p.lap?.lift, names(p.lap!.hard)]).toEqual(['Drag', ['Short', 'Drag', 'Mid']])
    expect(p.lap!.via).toHaveLength(3)
    expect(p.easy.total - p.lap!.hard.total).toBeLessThanOrEqual(180)
  })
  it('offers none after the lifts have stopped, nor where nobody waits long', () => {
    expect(all({limit: 'blue'}, drag)[0].lap).toBeNull()
    expect(all({limit: 'red', lifts: true}, drag)[0].lap).toBeNull()
  })
})

describe('planSplit', () => {
  const [p] = all({limit: 'red'})
  it('plans both ways from where the phone is, at its own speed', () => {
    const w = planSplit(g, top, p.at, 'red', p.via)
    expect([names(w.easy!), names(w.hard!), min(w.easy!), min(w.hard!)]).toEqual([['Mid'], ['East'], 10, 13])
  })
  it('leaves out the points that lie behind, with no lift back up to them', () => {
    const w = planSplit(g, ll(0, 1000), p.at, 'red', p.via)
    expect([w.via, names(w.hard!)]).toEqual([[], ['Mid']])
    expect(planSplit(g, top, p.at, 'red', p.via).via).toEqual(p.via)
  })
  it('leads there with a lift from the valley', () => { expect(planSplit(g, valley, p.at, 'red', p.via).via).toEqual(p.via) })
  it('says which way there is none for', () => {
    const w = planSplit(g, top, p.at, 'red', p.via, new Set([4, 5]))
    expect([w.easy !== null, w.hard]).toEqual([true, null])
  })
})
