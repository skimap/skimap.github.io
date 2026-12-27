import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import type {RouteGraph} from '../route/graph'

vi.stubEnv('VITE_DAY_URL', 'https://day.example/day')
const box = new Map<string, string>()
let pace: typeof import('./pace')
const answer = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), {status}))
const speed = (o = {}) => ({on: true, days: 3, needed: 2, waiting: false, factors: [0.5, 0.6, 0.8, 1.2], kmh: [20, 21, null, 9], ...o})
const saved = () => JSON.parse(box.get('skimap.pace') ?? 'null')
const NOON = new Date(2027, 0, 15, 12).getTime()

beforeEach(async () => {
  box.clear()
  box.set('skimap.day.token', 'tok')
  vi.stubGlobal('localStorage', {getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => box.set(k, v), removeItem: (k: string) => box.delete(k)})
  vi.resetModules()
  pace = await import('./pace')
})
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

const edge = (kind: number, time: number, grade: number | null) => ({from: 0, to: 1, kind, time, max: grade, avg: null, n: 0, name: null, geom: -1, grade, est: false, run: -1, len: 0})

describe('own speed', () => {
  it('changes the slopes by steepness, and no lift or walk', () => {
    const g = {nodes: [], edges: [edge(0, 100, null), edge(1, 100, null), edge(1, 100, 15), edge(1, 100, 39.9), edge(1, 100, 40), edge(2, 100, null)]} as unknown as RouteGraph
    const got = pace.paced(g, {factors: [0.5, 0.6, 0.8, 1.2], today: 1})
    expect(got.edges.map(e => e.time)).toEqual([100, 50, 60, 80, 120, 100])
    expect(pace.paced(g, {factors: [1, 1, 1, 1], today: 1.5}).edges[1].time).toBe(150)
    expect(g.edges[1].time).toBe(100)
    expect(pace.paced(g, null)).toBe(g)
  })
  it('takes four sane numbers only', () => {
    expect(pace.asFactors([1, 1, 1, 1])).toEqual([1, 1, 1, 1])
    for (const bad of [null, [1, 1, 1], [1, 1, 1, 0], [1, 1, 1, 'x'], [1, 1, 1, NaN], {length: 4}]) expect(pace.asFactors(bad)).toBeNull()
  })
  it('is kept on the phone, and stays when there is no answer', async () => {
    vi.stubGlobal('fetch', answer(speed()))
    await pace.refreshPace('tok')
    expect(saved()).toEqual([0.5, 0.6, 0.8, 1.2])
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline') }))
    await pace.refreshPace('tok', true)
    expect(saved()).toEqual([0.5, 0.6, 0.8, 1.2])
  })
  it('asks at most every ten minutes, unless told to', async () => {
    const f = answer(speed()); vi.stubGlobal('fetch', f)
    await pace.refreshPace('tok'); await pace.refreshPace('tok')
    expect(f).toHaveBeenCalledTimes(1)
    await pace.refreshPace('tok', true)
    expect(f).toHaveBeenCalledTimes(2)
  })
  it.each([['too few days', speed({factors: null, kmh: null}), 200], ['switched off elsewhere', speed({on: false}), 200], ['an older server', {error: 'not_found'}, 404]])(
    'goes back to everybody\'s times: %s', async (_, body, status) => {
      vi.stubGlobal('fetch', answer(speed())); await pace.refreshPace('tok')
      vi.stubGlobal('fetch', answer(body, status)); await pace.refreshPace('tok', true)
      expect(saved()).toBeNull()
    })
  it('ignores an answer that comes after signing out', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { box.delete('skimap.day.token'); return new Response(JSON.stringify(speed())) }))
    expect(await pace.refreshPace('tok')).toBeNull()
    expect(saved()).toBeNull()
  })
  it('switching off forgets it, today included', async () => {
    vi.stubGlobal('fetch', answer(speed())); await pace.refreshPace('tok')
    pace.noteToday(100, 50, NOON)
    vi.stubGlobal('fetch', answer(speed({on: false, factors: null, kmh: null})))
    await pace.setSpeedOn('tok', false)
    expect([box.has('skimap.pace'), box.has('skimap.pace.today')]).toEqual([false, false])
  })
  it('signing out leaves nothing', async () => {
    vi.stubGlobal('fetch', answer(speed())); await pace.refreshPace('tok')
    pace.noteToday(100, 50, NOON)
    pace.forgetPace()
    expect([...box.keys()]).toEqual(['skimap.day.token'])
  })
})

describe('today', () => {
  it('counts more the more was skied, within bounds, and starts again the next day', () => {
    expect(pace.todayFactor(NOON)).toBe(1)
    pace.noteToday(300, 200, NOON)
    expect(pace.todayFactor(NOON)).toBeCloseTo(900 / 800)
    pace.noteToday(1500, 1000, NOON)
    expect(pace.todayFactor(NOON)).toBeCloseTo(2400 / 1800)
    pace.noteToday(100000, 10, NOON)
    expect(pace.todayFactor(NOON)).toBe(2)
    expect(pace.todayFactor(NOON + 86_400_000)).toBe(1)
  })
  it('survives the app being opened again', async () => {
    pace.noteToday(300, 200, NOON)
    vi.resetModules()
    expect((await import('./pace')).todayFactor(NOON)).toBeCloseTo(900 / 800)
  })
})
