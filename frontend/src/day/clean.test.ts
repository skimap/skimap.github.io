import {describe, expect, it} from 'vitest'
import {CleanError, cleanDay, dist, seasonOf, _pieceParts, type Pt, type ResortList, type Seg} from './clean'

interface Fixture { segments: Seg[]; resorts?: ResortList; expect: {error: string | null; parts?: number; drops?: number[]; dropped_jumps?: number; plain?: {parts: number; drops: number[]}} }

// The same files tests/test_day_clean.py runs: both languages must agree on them.
const modules = import.meta.glob('../../../tests/fixtures/day/*.json', {eager: true, import: 'default'}) as Record<string, Fixture>
const FIX: Record<string, Fixture> = Object.fromEntries(
  Object.entries(modules).map(([path, fx]) => [path.replace(/^.*\/(\w+)\.json$/, '$1'), fx]))
const NAMES = Object.keys(FIX).sort()

const load = (name: string) => FIX[name]
const segs = (name: string): Seg[] => load(name).segments.map(s => s.map(p => [...p] as Pt))
function codeOf(fn: () => unknown): string | null {
  try { fn() } catch (e) { return (e as CleanError).code }
  return null
}

it('has the whole fixture set', () => {
  for (const n of ['one_run', 'lift_and_runs', 'car_road', 'gps_jump', 'gap_split', 'flat_walk', 'two_days',
    'loop_to_base', 'loop_glitch_start', 'loop_glitch_end', 'resort_base']) expect(NAMES).toContain(n)
})

describe.each(NAMES)('fixture %s', name => {
  it('gives the expected parts', () => {
    const want = load(name).expect
    let result
    try { result = cleanDay(segs(name), load(name).resorts) } catch (e) {
      expect((e as CleanError).code).toBe(want.error)
      return
    }
    expect(want.error).toBeNull()
    expect(result.parts).toHaveLength(want.parts!)
    result.parts.forEach((part, i) => expect(Math.abs(part.drop - want.drops![i])).toBeLessThanOrEqual(2))
    expect(result.season).toBe('2025-26')
    expect(result.droppedJumps).toBe(want.dropped_jumps ?? 0)
  })

  it('keeps nothing within 300 m of the day ends and times are whole seconds from 0', () => {
    if (load(name).expect.error || load(name).resorts) return
    const flat = segs(name).flat().sort((a, b) => a[3] - b[3])
    const first = flat[0]
    const last = flat[flat.length - 1]
    for (const part of cleanDay(segs(name), load(name).resorts).parts) {
      const ts = part.points.map(p => p[3])
      expect(ts[0]).toBe(0)
      expect(ts.every(Number.isInteger)).toBe(true)
      expect([...ts].sort((a, b) => a - b)).toEqual(ts)
      expect(Math.max(...ts)).toBeLessThan(20 * 3600)
      for (const p of part.points) {
        expect(dist(p, first)).toBeGreaterThanOrEqual(300)
        expect(dist(p, last)).toBeGreaterThanOrEqual(300)
      }
    }
  })
})

it('leaves the gps_jump glitch points out of the part', () => {
  const result = cleanDay(segs('gps_jump'))
  expect(result.droppedJumps).toBe(2)
  expect(result.leftOut).toContain('jumps')
  const clean = new Set(segs('one_run')[0].map(p => `${p[0]},${p[1]}`))
  expect(result.parts[0].points.every(p => clean.has(`${p[0]},${p[1]}`))).toBe(true)
})

it('leaves a car road out by the road rule', () => {
  const pts = segs('car_road')[0]
  const r = _pieceParts(pts.slice(5, -5))
  expect(r.parts).toEqual([])
  expect(r.road).toBe(true)
})

it('reports lifts, in the fixed order', () => {
  const {leftOut} = cleanDay(segs('lift_and_runs'))
  expect(leftOut).toContain('lifts')
  const order = ['lifts', 'road', 'flat', 'jumps']
  expect(leftOut).toEqual([...leftOut].sort((a, b) => order.indexOf(a) - order.indexOf(b)))
})

it('has no skiing in an empty day', () => {
  expect(codeOf(() => cleanDay([]))).toBe('no_skiing')
})

it('computes seasons on the 1 July boundary', () => {
  const t = (...a: [number, number, number, number, number, number]) => Date.UTC(a[0], a[1] - 1, a[2], a[3], a[4], a[5]) / 1000
  expect(seasonOf(t(2025, 6, 30, 23, 59, 0))).toBe('2024-25')
  expect(seasonOf(t(2025, 7, 1, 0, 0, 0))).toBe('2025-26')
  expect(seasonOf(t(2026, 2, 1, 10, 0, 0))).toBe('2025-26')
  expect(seasonOf(t(2099, 12, 31, 0, 0, 0))).toBe('2099-00')
})

it('keeps a loop to the base away from its start and end', () => {
  const flat = segs('loop_to_base').flat().sort((a, b) => a[3] - b[3])
  const result = cleanDay(segs('loop_to_base'))
  expect(result.parts).toHaveLength(2)
  expect(result.leftOut).toContain('lifts')
  for (const part of result.parts) for (const p of part.points) {
    expect(dist(p, flat[0])).toBeGreaterThanOrEqual(300)
    expect(dist(p, flat[flat.length - 1])).toBeGreaterThanOrEqual(300)
  }
})

it('counts the raw last point as a day end even when it is a glitch', () => {
  const seg = segs('one_run')[0]
  const end = seg[seg.length - 1]
  const glitch: Pt = [end[0] + 0.018, end[1], end[2], end[3] + 3]
  const result = cleanDay([[...seg, glitch]])
  expect(result.droppedJumps).toBe(1)
  expect(result.parts[0].points).toEqual(cleanDay([seg]).parts[0].points)
})

describe.each(['loop_glitch_start', 'loop_glitch_end'])('%s', name => {
  it('does not unprotect the real ends of the loop', () => {
    const base = segs('loop_to_base')[0]
    const result = cleanDay(segs(name))
    expect(result.parts).toHaveLength(2)
    for (const part of result.parts) for (const p of part.points) {
      expect(dist(p, base[0])).toBeGreaterThanOrEqual(300)
      expect(dist(p, base[base.length - 1])).toBeGreaterThanOrEqual(300)
    }
  })
})

const north = (p: Pt, d = 0.018): Pt => [Math.round((p[0] + d) * 1e6) / 1e6, p[1], p[2], p[3]]

it('drops a lone first glitch and a teleport right after it', () => {
  // raw: G (2 km north, first), p1, Q (2 km south of the track), p3, p4, p5 ...
  const seg = segs('one_run')[0]
  const g = north(seg[0])
  g[3] -= 3
  const q = north(seg[2], -0.018)
  const result = cleanDay([[g, seg[1], q, ...seg.slice(3)]])
  expect(result.droppedJumps).toBe(2)
  expect(result.leftOut).toContain('jumps')
  const got = new Set(result.parts.flatMap(part => part.points.map(p => `${p[0]},${p[1]}`)))
  expect(result.parts.every(part => part.points.every(p => p[0] > 47.15))).toBe(true)
  expect(got.has(`${q[0]},${q[1]}`)).toBe(false)
  expect(got.has(`${g[0]},${g[1]}`)).toBe(false)
})

it('drops a lone glitch after a split, wherever it is', () => {
  const seg = segs('one_run')[0]
  const mid = Math.floor(seg.length / 2)
  for (let k = mid; k < mid + 4; k++) seg[k] = north(seg[k])
  const glitches = new Set(seg.slice(mid, mid + 4).map(p => `${p[0]},${p[1]}`))
  const result = cleanDay([seg])
  expect(result.droppedJumps).toBe(4)
  expect(result.parts).toHaveLength(2)
  expect(result.parts.some(part => part.points.some(p => glitches.has(`${p[0]},${p[1]}`)))).toBe(false)
})

it('counts every piece for the day span, one-point ones too', () => {
  const seg = segs('one_run')[0]
  const e = seg[seg.length - 1]
  const far: Pt = [e[0], e[1], e[2], e[3] + 21 * 3600]
  expect(codeOf(() => cleanDay([seg, [far]]))).toBe('too_long')
  expect(seasonOf(seg[0][3])).toBe('2025-26')
})

describe('resort_base', () => {
  const base = () => segs('resort_base')[0][0]
  const near = (r: ReturnType<typeof cleanDay>) =>
    r.parts.reduce((n, part) => n + part.points.filter(p => dist(p, base()) < 300).length, 0)
  const length = (r: ReturnType<typeof cleanDay>) => r.parts.reduce((n, part) => n + part.length, 0)

  it('keeps the runs that pass the base of a day that starts and ends at a resort', () => {
    const resorts = load('resort_base').resorts!
    const plain = cleanDay(segs('resort_base'))
    const kept = cleanDay(segs('resort_base'), resorts)
    expect(near(plain)).toBe(0)
    expect(near(kept)).toBeGreaterThan(0)
    expect(plain.parts.map(p => Math.round(p.drop))).toEqual(load('resort_base').expect.plain!.drops)
    expect(length(kept)).toBeGreaterThan(length(plain) + 350)
    expect(cleanDay(segs('resort_base'), []).parts).toEqual(plain.parts)
  })

  it('still erases by radius an end that is outside every resort', () => {
    const got = cleanDay(segs('resort_base'), [['Elsewhere', 46.0, 10.0]])
    expect(got.parts).toEqual(cleanDay(segs('resort_base')).parts)
    expect(near(got)).toBe(0)
  })
})
