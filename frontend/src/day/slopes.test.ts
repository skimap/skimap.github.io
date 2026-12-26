import {beforeEach, describe, expect, it} from 'vitest'
import type {Pt, Seg} from './clean'
import {_forgetSlopes, loadSlopes} from './slopes'
import fx from '../../../tests/fixtures/day/open_ends.json'

beforeEach(_forgetSlopes)

const segments = (fx as unknown as {segments: Seg[]}).segments
const base = segments[0][0]
const cell = Uint8Array.from((fx as unknown as {slopes: string}).slopes.match(/../g)!, b => parseInt(b, 16))
const head = new TextEncoder().encode(JSON.stringify({format: 1, cells: {'47_12': [3, cell.length]}}) + '\n')
const file = new Uint8Array([...head, 9, 9, 9, ...cell])

function host(ranges: boolean) {
  const asked: string[] = []
  const get = (async (_url: string, init: {headers: {Range: string}}) => {
    asked.push(init.headers.Range)
    const [from, to] = init.headers.Range.slice(6).split('-').map(Number)
    const body = ranges ? file.slice(from, to + 1) : file
    return {ok: true, status: ranges ? 206 : 200, arrayBuffer: async () => body.buffer}
  }) as unknown as typeof fetch
  return {asked, get}
}

describe('loadSlopes', () => {
  it.each([true, false])('answers for the cells of the day (ranges: %s) and loads each once', async ranges => {
    const {asked, get} = host(ranges)
    const onSlope = await loadSlopes(segments, get, 'x')
    expect(onSlope!(base)).toBe(true)
    expect(onSlope!([base[0] + 0.001, base[1], 0, 0])).toBe(false)
    expect(onSlope!([10, 10, 0, 0])).toBe(false)
    await loadSlopes(segments, get, 'x')
    expect(asked).toEqual(['bytes=0-65535', `bytes=${head.length + 3}-${head.length + 3 + cell.length - 1}`])
  })

  it('asks for no cell where there is no lift or slope', async () => {
    const {asked, get} = host(true)
    const far: Pt = [10.5, 10.5, 0, 0]
    expect((await loadSlopes([[far]], get, 'x'))!(far)).toBe(false)
    expect(asked).toHaveLength(1)
  })

  it('gives null on a failure and tries again next time', async () => {
    expect(await loadSlopes(segments, (async () => ({ok: false, status: 500})) as unknown as typeof fetch, 'x')).toBeNull()
    expect((await loadSlopes(segments, host(true).get, 'x'))!(base)).toBe(true)
  })
})
