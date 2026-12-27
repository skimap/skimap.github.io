import {describe, expect, it} from 'vitest'
import {barInfo, onFix, startFollow, type Follow, type RouteOk} from './follow'
import type {Step} from './graph'
import {createPaceMeter} from './paceMeter'

const M = 111195
const step = (kind: Step['kind'], a: number, b: number, time: number): Step =>
  ({kind, name: null, time, grade: 20, coords: [[12, 47 + a / M], [12, 47 + b / M]], startOffset: 0, est: false, run: 0, runGrade: null})
const route = (...steps: Step[]): RouteOk => ({ok: true, steps, total: 0, lifts: 0, steepest: null, steepestEst: false})

/** Rides along the route: `at(t)` metres north after t seconds; the sums of what the meter saw. */
function ride(r: RouteOk, secs: number, at: (t: number) => number, o: {every?: number; east?: number; usual?: number} = {}) {
  const meter = createPaceMeter(), sum = {real: 0, planned: 0}
  let f: Follow = startFollow()
  for (let t = 0; t <= secs; t += o.every ?? 1) {
    const before = f
    f = onFix(r, f, {at: [47 + at(t) / M, 12 + (o.east ?? 0) / M], accuracy: 5, t: (t + 1) * 1000}, [48, 12])
    const got = meter.fix(r, before, f, o.usual ?? 1)
    if (got) { sum.real += got.real; sum.planned += got.planned }
  }
  return sum
}

describe('how today goes beside the plan', () => {
  const slope = route(step('ski', 0, 1000, 200)) // 5 m/s planned
  it('adds up the seconds taken and planned on a slope', () => {
    const s = ride(slope, 60, t => t * 10)
    expect(s.real).toBeCloseTo(60, 0)
    expect(s.planned).toBeCloseTo(120, 0)
  })
  it('takes today\'s share out of the plan again', () => {
    expect(ride(slope, 60, t => t * 10, {usual: 2}).planned).toBeCloseTo(60, 0)
  })
  it('counts a pause for a minute, with a position that trembles', () => {
    const s = ride(slope, 400, t => t < 50 ? t * 10 : t < 350 ? 500 + (t % 7) : 500 + (t - 350) * 10)
    expect(s.real).toBeGreaterThan(150)
    expect(s.real).toBeLessThan(175)
  })
  it.each([['on a lift', route(step('lift', 0, 1000, 200)), {}], ['off the route', slope, {east: 100}], ['with gaps in the position', slope, {every: 31}]])(
    'does not count %s', (_, r, o) => { expect(ride(r, 62, t => t * 10, o)).toEqual({real: 0, planned: 0}) })
  it('corrects the slopes in the time left, not the lifts', () => {
    const r = route(step('ski', 0, 1000, 200), step('lift', 1000, 2000, 300))
    expect(barInfo(r, startFollow(), 0).timeLeft).toBe(500)
    expect(barInfo(r, startFollow(), 0, 1.5).timeLeft).toBe(600)
  })
})
