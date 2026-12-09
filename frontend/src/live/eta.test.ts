import {describe, expect, it, vi} from 'vitest'
import {computeEta, metres, planner, type Planner} from './eta'
import type {RouteResult} from '../route/graph'

const OK = (total: number): RouteResult => ({ok: true, steps: [], total, lifts: 0, steepest: null, steepestEst: false})
const M = 1 / 111195
const meet = {lat: 47, lon: 12, mode: 'blue' as const, noLifts: true}
const now = 1_000_000
const fix = (dm = 1000, t = now) => ({at: [47 + dm * M, 12] as [number, number], t})

function fake(over: {route?: RouteResult; snap?: number | null} = {}) {
  const route = vi.fn(() => over.route ?? OK(540.4))
  const snapDist = vi.fn(() => (over.snap === undefined ? 10 : over.snap))
  return {route, snapDist} satisfies Planner
}
const eta = (p: Planner | null, o: Partial<Parameters<typeof computeEta>[0]> = {}) =>
  computeEta({meet, fix: fix(), now, planner: p, following: null, ...o})

describe('computeEta', () => {
  it('fix age boundary', () => {
    expect(eta(fake(), {fix: fix(1000, now - 60_000)})).toBe(540)
    expect(eta(fake(), {fix: fix(1000, now - 60_001)})).toBeNull()
  })
  it('no fix -> null', () => expect(eta(fake(), {fix: null})).toBeNull())
  it('arrived within 50 m even without planner', () => {
    expect(eta(null, {fix: fix(49)})).toBe(0)
    const p = fake()
    expect(eta(p, {fix: fix(51)})).toBe(540)
    expect(p.route).toHaveBeenCalled()
  })
  it('rounds total and passes meet args', () => {
    const p = fake()
    const f = fix()
    expect(eta(p, {fix: f})).toBe(540)
    expect(p.route).toHaveBeenCalledWith(f.at, [47, 12], 'blue', {noLifts: true})
  })
  it('no route / snap limits / no planner', () => {
    expect(eta(fake({route: {ok: false, reason: 'no-route'}}))).toBeNull()
    const far = fake({snap: 301})
    expect(eta(far)).toBeNull()
    expect(far.route).not.toHaveBeenCalled()
    expect(eta(fake({snap: 300}))).toBe(540)
    expect(eta(fake({snap: null}))).toBeNull()
    expect(eta(null)).toBeNull()
  })
  it('caps at 86 400 s', () => {
    expect(eta(fake({route: OK(90000)}))).toBeNull()
    expect(eta(fake({route: OK(86400)}))).toBe(86400)
  })
  it('uses follow progress when it ends at the meet', () => {
    const to: [number, number] = [47 + 20 * M, 12]
    const p = fake()
    expect(eta(p, {following: {to, timeLeft: 212.6, at: now - 5000}})).toBe(213)
    expect(p.route).not.toHaveBeenCalled()
    const q = fake()
    expect(eta(q, {following: {to, timeLeft: 212.6, at: now - 30000}})).toBe(540)
    expect(q.route).toHaveBeenCalled()
    const r = fake()
    expect(eta(r, {following: {to: [47 + 80 * M, 12], timeLeft: 212.6, at: now - 5000}})).toBe(540)
    expect(eta(fake(), {following: {to, timeLeft: 90000, at: now - 5000}})).toBeNull()
  })
  it('metres is haversine', () => {
    expect(metres([47, 12], [47 + 1000 * M, 12])).toBeCloseTo(1000, 0)
  })
  it('planner wraps route and snap', () => {
    const g = {nodes: [], edges: [], geoms: [], cum: []} as never
    const p = planner(g)
    expect(p.snapDist([47, 12], 'blue')).toBeNull()
  })
})
