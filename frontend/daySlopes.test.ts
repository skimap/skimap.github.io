import {readFileSync} from 'node:fs'
import {expect, it} from 'vitest'
import {SLOPES_FILE, slopeCells} from './daySlopes'
import type {Pt} from './src/day/clean'
import {loadSlopes} from './src/day/slopes'

it('makes files in which the app finds a real lift', async () => {
  const cells = slopeCells(readFileSync(SLOPES_FILE))
  expect(cells.size).toBeGreaterThan(1000)
  const get = (async (url: string) => {
    const file = cells.get(url)
    return {ok: !!file, status: file ? 200 : 404, arrayBuffer: async () => new Uint8Array(file!).buffer}
  }) as unknown as typeof fetch
  const [hochkar, castle]: Pt[] = [[47.72215, 14.91752, 0, 0], [47.4979, 19.0399, 0, 0]] // a chair lift; the funicular of Buda Castle
  const onSlope = await loadSlopes([[hochkar, castle]], get, 'day-slopes/')
  expect(onSlope!(hochkar)).toBe(true)
  expect(onSlope!(castle)).toBe(false)
})
