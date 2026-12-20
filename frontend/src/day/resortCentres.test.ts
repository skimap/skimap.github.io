import {beforeEach, describe, expect, it} from 'vitest'
import {_forgetResortCentres, loadResortCentres} from './resortCentres'

beforeEach(_forgetResortCentres)

const raw = (g: Record<string, unknown>) => Object.values(g)[0] as string
const copy = raw(import.meta.glob('../../public/day-resorts.json', {eager: true, query: '?raw', import: 'default'}))
const server = raw(import.meta.glob('../../../day/resorts.json', {eager: true, query: '?raw', import: 'default'}))

describe('day-resorts.json', () => {
  it('is the same list the server cleans with (day/resorts.json)', () => {
    expect(copy).toBe(server)
  })
})

describe('loadResortCentres', () => {
  const ok = (rows: unknown) => (async () => ({ok: true, json: async () => rows})) as unknown as typeof fetch
  it('reads rows as [name, lat, lon] and fetches once', async () => {
    let n = 0
    const f = (async () => { n++; return {ok: true, json: async () => [['A', 47, 12], ['B', '46.5', '11']]} }) as unknown as typeof fetch
    expect(await loadResortCentres(f, 'x')).toEqual([['A', 47, 12], ['B', 46.5, 11]])
    await loadResortCentres(f, 'x')
    expect(n).toBe(1)
  })
  it('gives an empty list on a failure and tries again next time', async () => {
    expect(await loadResortCentres((async () => ({ok: false, status: 500})) as unknown as typeof fetch, 'x')).toEqual([])
    expect(await loadResortCentres(ok([['A', 1, 2]]), 'x')).toEqual([['A', 1, 2]])
  })
})
