import {afterEach, describe, expect, it, vi} from 'vitest'
import type {DescentStats} from '../map/descents'
import {hiddenDescentIds, REFRESH_MS, watchHidden} from './hidden'

const stat = (id: number, file: string): DescentStats => ({id, file, date: null, len: 1, drop: 1, avg: 1, max: 1})

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.useRealTimers(); vi.resetModules() })

describe('hiddenDescentIds', () => {
  const stats = [stat(1, 'a.gpx'), stat(2, 'day-abc-1.gpx'), stat(3, 'day-abc-2.gpx'), stat(4, 'day-abc-1.gpx.bak')]
  it('maps day-<upload>-<n> to the records of that file', () => {
    expect(hiddenDescentIds(['day-abc-1'], stats)).toEqual([2])
    expect(hiddenDescentIds(['day-abc-2', 'day-abc-1'], stats)).toEqual([2, 3])
  })
  it('ignores unknown files and an empty list', () => {
    expect(hiddenDescentIds(['day-zzz-1', 'a-1'], stats)).toEqual([])
    expect(hiddenDescentIds([], stats)).toEqual([])
  })
})

describe('with the day server off', () => {
  it('is disabled by default and watching never calls fetch', async () => {
    const f = vi.fn()
    vi.stubGlobal('fetch', f)
    const {dayEnabled} = await import('./client')
    const {watchHidden: watch} = await import('./hidden')
    expect(dayEnabled()).toBe(false)
    const stop = watch(() => { throw new Error('no files expected') })
    await new Promise(r => setTimeout(r, 0))
    stop()
    expect(f).not.toHaveBeenCalled()
  })
})

describe('with the day server on', () => {
  it('fetches /day/hidden now and every 10 minutes, and stops', async () => {
    vi.useFakeTimers()
    vi.stubEnv('VITE_DAY_URL', 'https://day.example/')
    const f = vi.fn(async (_url: string) => new Response(JSON.stringify({files: ['day-abc-1']}), {status: 200}))
    vi.stubGlobal('fetch', f)
    vi.resetModules()
    const {dayEnabled} = await import('./client')
    const {watchHidden: watch} = await import('./hidden')
    expect(dayEnabled()).toBe(true)
    const got: string[][] = []
    const stop = watch(files => got.push(files))
    await vi.advanceTimersByTimeAsync(0)
    expect(f).toHaveBeenCalledTimes(1)
    expect(f.mock.calls[0][0]).toBe('https://day.example/day/hidden')
    expect(got).toEqual([['day-abc-1']])
    await vi.advanceTimersByTimeAsync(REFRESH_MS)
    expect(f).toHaveBeenCalledTimes(2)
    stop()
    await vi.advanceTimersByTimeAsync(REFRESH_MS)
    expect(f).toHaveBeenCalledTimes(2)
  })
  it('keeps the old list when the server fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', {status: 500})))
    const got: string[][] = []
    const stop = watchHidden(f => got.push(f), true)
    await new Promise(r => setTimeout(r, 0))
    stop()
    expect(got).toEqual([])
  })
})
