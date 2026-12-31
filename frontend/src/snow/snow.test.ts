// @vitest-environment jsdom
import {beforeEach, expect, it, vi} from 'vitest'
import {flushSnow, keepAnswer, metres, myAnswer, pointAt, sectionPlace, snowAhead, snowAt, snowHours, type SnowPlace} from './snow'

vi.hoisted(() => vi.stubEnv('VITE_DAY_URL', 'https://day.example'))
let run = 0
const place = (over: Partial<SnowPlace> = {}): SnowPlace => ({at: [47.20001, 12.70004], run: `r${run}`, aspect: 180, slope: 31.6, ...over})
const CARD = {point: 1, people: null, last: null}
const HOUR = 3600_000
let asked: {url: string; body?: Record<string, unknown>}[] = []
const server = (answer: () => {status: number; data?: unknown} | 'offline') => vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
  asked.push({url, body: init.body ? JSON.parse(init.body as string) as Record<string, unknown> : undefined})
  const a = answer()
  if (a === 'offline') throw new TypeError('no signal')
  return new Response(a.status === 204 ? null : JSON.stringify(a.data ?? {}), {status: a.status})
}))
beforeEach(() => { localStorage.clear(); asked = []; run++ })

it('asks once in five minutes, and shows the last card for three hours without signal', async () => {
  server(() => ({status: 200, data: CARD}))
  expect(await snowAt(place(), 0)).toEqual(CARD)
  expect(asked[0].url).toBe(`https://day.example/day/snow?lat=47.2000&lon=12.7000&run=r${run}&aspect=180&slope=32`)
  await snowAt(place(), 4 * 60_000)
  expect(asked).toHaveLength(1)
  server(() => 'offline')
  expect(await snowAt(place(), HOUR)).toEqual(CARD)
  expect(await snowAt(place(), 4 * HOUR)).toBeNull()
  expect(await snowAt(place({run: 'new'}), 0)).toBeNull()
})
it('has nothing to say with an older server, without weather, or for an answer it does not know', async () => {
  for (const a of [{status: 404}, {status: 503}, {status: 200, data: {}}, {status: 200, data: {point: 7}}]) {
    server(() => a)
    expect(await snowAt(place(), 0)).toBeNull()
  }
})
it('asks once for all hours of the sun view, and finds the one that holds a moment', async () => {
  const at: [number, number] = [47 + run / 100, 12.7]
  server(() => ({status: 200, data: {start: 7200, points: [0, null, 3, 9]}}))
  const hours = await snowHours({at, aspect: 180, slope: 31.6}, 0)
  expect(asked[0].url).toBe(`https://day.example/day/snow?lat=${at[0].toFixed(4)}&lon=12.7000&run=sun&hours=1&aspect=180&slope=32`)
  expect([7199, 7200, 10799, 10800, 14400, 18000, 21600].map(s => pointAt(hours, s * 1000))).toEqual([null, 0, 0, null, 3, null, null])
  expect(await snowHours({at, aspect: 180, slope: 31.6}, HOUR / 4)).toBe(hours)
  expect(asked).toHaveLength(1)
  server(() => 'offline')
  expect(await snowHours({at, aspect: 180, slope: 31.6}, HOUR)).toBe(hours)
  expect(await snowHours({at, aspect: 180, slope: 31.6}, 4 * HOUR)).toBeNull()
  server(() => ({status: 200, data: CARD}))
  expect(await snowHours({at, aspect: null, slope: null}, 0)).toBeNull()
  expect(pointAt(null, 0)).toBeNull()
})
it('sends an answer that waited without signal, and says how long it did', async () => {
  const now = Date.now()
  keepAnswer(place(), 1, 'model', 0, now - 2 * HOUR)
  server(() => 'offline')
  expect((await flushSnow()).size).toBe(0)
  expect(myAnswer(`r${run}`)).toMatchObject({point: 0, sent: false})
  asked = []
  server(() => ({status: 200, data: CARD}))
  expect((await flushSnow()).get(`r${run}`)).toEqual(CARD)
  expect(asked[0].body).toMatchObject({lat: 47.2, lon: 12.7, run: `r${run}`, aspect: 180, slope: 32, shown: 1, by: 'model', point: 0})
  expect(Math.abs(asked[0].body!.ago as number - 7200)).toBeLessThan(5)
  expect(asked[0].body!.phone).toMatch(/^[0-9a-f]{32}$/)
  await flushSnow()
  expect(asked).toHaveLength(1)
})
it('keeps an answer that the server cannot take now, and drops one that it never will', async () => {
  for (const [status, sent] of [[503, false], [429, false], [410, true], [400, true]] as const) {
    localStorage.clear()
    keepAnswer(place(), 1, 'model', 0)
    server(() => ({status}))
    await flushSnow()
    expect(myAnswer(`r${run}`)?.sent).toBe(sent)
  }
})
it('forgets what waited for two days', () => {
  const now = Date.now()
  keepAnswer(place(), 1, 'model', 0, now - 49 * HOUR)
  keepAnswer(place({run: 'other'}), 1, 'model', 0, now)
  expect(JSON.parse(localStorage.getItem('skimap.snow')!)).toHaveLength(1)
})
it('a changed answer keeps its random text and what the card said at first; another slope or a later hour does not', () => {
  const now = Date.now()
  const first = keepAnswer(place(), 1, 'model', 0, now - HOUR)
  expect(keepAnswer(place(), 0, 'people', 3, now)).toMatchObject({shown: 1, by: 'model', point: 3, phone: first.phone})
  expect(JSON.parse(localStorage.getItem('skimap.snow')!)).toHaveLength(1)
  expect(keepAnswer(place({run: 'other'}), 1, 'model', 0, now).phone).not.toBe(first.phone)
  expect(keepAnswer(place(), 2, 'model', 2, now + 4 * HOUR)).toMatchObject({shown: 2, point: 2})
})
it('survives nonsense in the phone\'s store', () => {
  for (const junk of ['{', '5', '[null, 3, {"point": 9}]']) {
    localStorage.setItem('skimap.snow', junk)
    expect(myAnswer('a')).toBeNull()
  }
})
it('knows the slope of a section', () => {
  const s = {heading: -10, avg: -33.4, c: [12.7, 47.2] as [number, number]}
  expect(sectionPlace('sec', s, ['run1'], [47.21, 12.71])).toEqual({at: [47.21, 12.71], run: 'run1', aspect: 350, slope: 33.4})
  expect(sectionPlace('sec', {...s, avg: null, kind: 'link'}, [], null)).toEqual({at: [47.2, 12.7], run: 'sec', aspect: null, slope: null})
  expect(sectionPlace('sec', {...s, up: 12}, undefined, null).aspect).toBeNull()
  expect(metres([47.2, 12.7], [47.209, 12.7])).toBeCloseTo(1000, -1)
})

it('tells the server which area the map is on, roughly and once in half an hour', async () => {
  server(() => ({status: 204}))
  await snowAhead([46.5551, 11.8799], 0)
  await snowAhead([46.6, 11.93], 20 * 60_000)
  expect(asked.map(a => a.url)).toEqual(['https://day.example/day/snow/ahead?lat=46.6&lon=11.9'])
  await snowAhead([46.6, 11.93], 31 * 60_000)
  await snowAhead([46.7, 11.93], 31 * 60_000)
  expect(asked).toHaveLength(3)
})
it('tells it again when there was no signal', async () => {
  server(() => 'offline')
  await snowAhead([45, 7], 0)
  await snowAhead([45, 7], 1000)
  expect(asked).toHaveLength(2)
})
