import {describe, expect, it} from 'vitest'
import {CleanError, cleanDay, dist, liftLike, seasonOf, _pieceParts, type Pt, type ResortList, type Seg} from './clean'
import {inCell} from './slopes'

interface Fixture { segments: Seg[]; resorts?: ResortList; slopes?: string; expect: {error: string | null; parts?: number; drops?: number[]; lengths?: number[]; dropped_jumps?: number; far_from_door?: number; plain?: {parts: number; drops: number[]}} }

// The same files tests/test_day_clean.py runs: both languages must agree on them.
const modules = import.meta.glob('../../../tests/fixtures/day/*.json', {eager: true, import: 'default'}) as Record<string, Fixture>
const FIX: Record<string, Fixture> = Object.fromEntries(
  Object.entries(modules).map(([path, fx]) => [path.replace(/^.*\/(\w+)\.json$/, '$1'), fx]))
const NAMES = Object.keys(FIX).sort()

const load = (name: string) => FIX[name]
const slopesOf = (name: string) => {
  const hex = load(name).slopes
  if (!hex) return undefined
  const cell = Uint8Array.from(hex.match(/../g)!, b => parseInt(b, 16))
  return (p: Pt) => inCell(cell, p[0], p[1])
}
const segs = (name: string): Seg[] => load(name).segments.map(s => s.map(p => [...p] as Pt))
function codeOf(fn: () => unknown): string | null {
  try { fn() } catch (e) { return (e as CleanError).code }
  return null
}

it('has the whole fixture set', () => {
  for (const n of ['one_run', 'lift_and_runs', 'car_road', 'gps_jump', 'gap_split', 'flat_walk', 'two_days',
    'loop_to_base', 'loop_glitch_start', 'loop_glitch_end', 'resort_base', 'hole_in_recording', 'door_in_resort',
    'rise_in_run', 'long_climb', 'magic_carpet', 'drag_lift', 'run_out', 'open_ends', 'open_start', 'slow_recording', 'uneven_recording']) expect(NAMES).toContain(n)
})

describe.each(NAMES)('fixture %s', name => {
  it('gives the expected parts', () => {
    const want = load(name).expect
    let result
    try { result = cleanDay(segs(name), load(name).resorts, slopesOf(name)) } catch (e) {
      expect((e as CleanError).code).toBe(want.error)
      return
    }
    expect(want.error).toBeNull()
    expect(result.parts).toHaveLength(want.parts!)
    result.parts.forEach((part, i) => expect(Math.abs(part.drop - want.drops![i])).toBeLessThanOrEqual(2))
    want.lengths?.forEach((m, i) => expect(Math.abs(result.parts[i].length - m)).toBeLessThanOrEqual(60))
    expect(result.season).toBe('2025-26')
    expect(result.droppedJumps).toBe(want.dropped_jumps ?? 0)
    const door = segs(name)[0][0]
    if (want.far_from_door) expect(Math.min(...result.parts.flatMap(p => p.points.map(q => dist(q, door))))).toBeGreaterThanOrEqual(want.far_from_door - 10)
    for (const {points} of result.parts) points.slice(1).forEach((q, i) => expect(dist(points[i], q)).toBeLessThanOrEqual(250))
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

// The same legs make_fixtures.py track() walks, without its noise and bends: (length m, drop m, speed m/s).
function track(legs: [number, number, number][]): Seg {
  const perDeg = (6371000 * Math.PI) / 180
  const total = legs.reduce((n, l) => n + l[0], 0)
  const out: Seg = []
  let s = 0
  let t = Date.UTC(2026, 1, 1, 10) / 1000
  for (;;) {
    let from = 0
    let ele = 2200
    let k = 0
    while (k < legs.length - 1 && s >= from + legs[k][0]) {
      from += legs[k][0]
      ele -= legs[k][1]
      k++
    }
    const [length, drop, speed] = legs[k]
    out.push([47.2 + s / perDeg, 12.7, ele - drop * Math.min(1, (s - from) / length), t])
    if (s >= total) return out
    s += speed * 3
    t += 3
  }
}
const WALK: [number, number, number] = [300, 0, 1.3]

it('keeps a short rise in the run', () => {
  const {parts} = cleanDay(segs('rise_in_run'))
  expect(parts).toHaveLength(1)
  let low = Infinity
  let rise = 0
  for (const [, , ele] of parts[0].points) {
    low = Math.min(low, ele)
    rise = Math.max(rise, ele - low)
  }
  expect(rise).toBeGreaterThanOrEqual(12)
})

it('does not make a run of the noise on a lift', () => {
  const ride: [number, number, number][] = []
  for (let k = 0; k < 15; k++) ride.push([70, -(400 / 15 + 2), 4], [30, 2, 4])
  expect(codeOf(() => cleanDay([track([WALK, ...ride, WALK])]))).toBe('no_skiing')
})

it('sees a lift in a tow reached at speed', () => {
  // one point a second, on a straight line north: 100 m down at 12 m/s, 200 m and 18 m up at 2.5, down again
  const pts: Seg = []
  const cum: number[] = []
  let s = 0
  let ele = 2000
  let t = 0
  for (const [seconds, v, rise] of [[8, 12, -2.4], [80, 2.5, 0.225], [8, 12, -2.4]]) {
    for (let i = 0; i < seconds; i++) {
      pts.push([47.2 + s / 111194.93, 12.7, ele, t])
      cum.push(s)
      s += v
      ele += rise
      t += 1
    }
  }
  expect(liftLike(pts, cum, 3, pts.length - 4)).toBe(true) // from a point still on the slope to one on the next
  expect(liftLike(pts, cum, 0, 8)).toBe(false) // no climb at all
})

// One point a second on a straight line north, no noise; legs: [seconds, speed m/s, height step m].
function line(legs: [number, number, number][]): Seg {
  const pts: Seg = []
  let s = 0
  let ele = 2000
  for (const [seconds, v, step] of legs) {
    for (let i = 0; i < seconds; i++) {
      pts.push([47.2 + s / 111194.93, 12.7, ele, pts.length])
      s += v
      ele += step
    }
  }
  return pts
}

it('calls a fast run of single-point stretches a road', () => {
  // points 54 m apart at 27 m/s, 4 m down on every other step: no downhill stretch has any length
  const pts: Seg = Array.from({length: 40}, (_, i): Pt => [47.2 + (54 * i) / 111194.93, 12.7, 2000 - 4 * Math.floor(i / 2), 2 * i])
  const r = _pieceParts(pts)
  expect(r.parts).toEqual([])
  expect(r.road).toBe(true)
})

const SLOPE: [number, number, number] = [75, 12, -2.4]

it.each([[500, 1], [700, 2]])('splits on a flat over 600 m (%s m)', (flat, n) => {
  expect(_pieceParts(line([SLOPE, [Math.floor(flat / 6), 6, 0], SLOPE])).parts).toHaveLength(n)
})

it('stops a run-out where the next run starts', () => {
  // 570 m of flat in over 6 minutes: two runs, and the first one's run-out can reach the second
  const {parts} = _pieceParts(line([SLOPE, [375, 1.52, 0], SLOPE]))
  expect(parts).toHaveLength(2)
  expect(parts[0].length).toBeGreaterThan(1300) // it did run out over the flat
  expect(parts[0].points[parts[0].points.length - 1][0]).toBeLessThan(parts[1].points[0][0])
})

it('applies the road rule to the downhill stretches only', () => {
  const down: [number, number, number] = [500, 40, 28]
  const result = cleanDay([track([WALK, down, [400, 0, 28], down, WALK])])
  expect(result.parts).toHaveLength(1)
  expect(result.parts[0].drop / result.parts[0].length).toBeLessThan(0.06)
  expect(result.leftOut).not.toContain('road')
})

it.each([[1.0, 1], [0.25, 2]])('splits on a break over six minutes (%s m/s)', (speed, n) => {
  const slope: [number, number, number] = [900, 180, 12]
  expect(cleanDay([track([WALK, slope, [150, 0, speed], slope, WALK])]).parts).toHaveLength(n)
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

  it('cuts nothing at an end that is at a lift, and everything as before at the other end', () => {
    const day = segs('open_start')
    const {parts: [open]} = cleanDay(day, load('open_start').resorts, slopesOf('open_start'))
    const {parts: [cut]} = cleanDay(day, load('open_start').resorts)
    expect(open.points[0].slice(0, 2)).toEqual(day[0][0].slice(0, 2))
    const last = (part: {points: Pt[]}) => part.points[part.points.length - 1]
    expect(last(open).slice(0, 3)).toEqual(last(cut).slice(0, 3))
  })

  it('cuts an end as before when only one of its two points, raw and surviving, is at a lift', () => {
    const [seg] = segs('open_start')
    const glitch: Pt = [seg[0][0] + 0.018, seg[0][1], seg[0][2], seg[0][3] - 3]
    const resorts = load('open_start').resorts
    expect(cleanDay([[glitch, ...seg]], resorts, slopesOf('open_start')).parts).toEqual(cleanDay([seg], resorts).parts)
  })

  it('leaves an end at a lift whole when it is far from every resort centre', () => {
    const day = segs('open_ends')
    const whole = cleanDay(day, load('open_ends').resorts, slopesOf('open_ends')).parts
    expect(cleanDay(day, [['Elsewhere', 46.0, 10.0]], slopesOf('open_ends')).parts).toEqual(whole)
  })

  it('keeps the circle around a door outside every resort when the other end is at a lift', () => {
    const [seg] = segs('open_start')
    const {parts: [part]} = cleanDay([seg], [], slopesOf('open_start'))
    expect(part.points[0].slice(0, 2)).toEqual(seg[0].slice(0, 2))
    expect(Math.min(...part.points.map(p => dist(p, seg[seg.length - 1])))).toBeGreaterThanOrEqual(300)
  })

  it('still erases by radius an end that is outside every resort', () => {
    const got = cleanDay(segs('resort_base'), [['Elsewhere', 46.0, 10.0]])
    expect(got.parts).toEqual(cleanDay(segs('resort_base')).parts)
    expect(near(got)).toBe(0)
  })
})
