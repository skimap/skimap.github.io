import {beforeEach, describe, expect, it} from 'vitest'
import type {Pt, Seg} from './clean'
import {_forgetSlopes, loadSlopes} from './slopes'
import fx from '../../../tests/fixtures/day/open_ends.json'

beforeEach(_forgetSlopes)

const segments = (fx as unknown as {segments: Seg[]}).segments
const base = segments[0][0]
const cell = Uint8Array.from((fx as unknown as {slopes: string}).slopes.match(/../g)!, b => parseInt(b, 16))

function host(files: Map<string, Uint8Array>) {
  const asked: string[] = []
  const get = (async (url: string) => {
    asked.push(url)
    const file = files.get(url)
    return {ok: !!file, status: file ? 200 : 404, arrayBuffer: async () => file!.slice().buffer}
  }) as unknown as typeof fetch
  return {asked, get}
}

describe('loadSlopes', () => {
  it('answers for the cells of the day and loads each once', async () => {
    const {asked, get} = host(new Map([['day-slopes/47_12.bin', cell]]))
    const onSlope = await loadSlopes(segments, get, 'day-slopes/')
    expect(onSlope!(base)).toBe(true)
    expect(onSlope!([base[0] + 0.001, base[1], 0, 0])).toBe(false)
    expect(onSlope!([10, 10, 0, 0])).toBe(false)
    await loadSlopes(segments, get, 'day-slopes/')
    expect(asked).toEqual(['day-slopes/47_12.bin'])
  })

  it('takes a cell without a file for a place without lifts', async () => {
    const far: Pt = [-10.5, 10.5, 0, 0]
    const {asked, get} = host(new Map())
    expect((await loadSlopes([[far]], get, 'x/'))!(far)).toBe(false)
    expect(asked).toEqual(['x/-11_10.bin'])
  })

  it('gives null on a failure and tries again next time', async () => {
    expect(await loadSlopes(segments, (async () => ({ok: false, status: 500})) as unknown as typeof fetch, 'x/')).toBeNull()
    expect((await loadSlopes(segments, host(new Map([['x/47_12.bin', cell]])).get, 'x/'))!(base)).toBe(true)
  })
})
