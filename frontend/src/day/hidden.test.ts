import {afterEach, describe, expect, it, vi} from 'vitest'
import type {DescentStats} from '../map/descents'
import {cardHidden, hiddenDescentIds, hiddenKey, hiddenNames, hiddenSegmentIds, REFRESH_MS, watchHidden} from './hidden'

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

describe('hiddenSegmentIds', () => {
  const segments = {'20261222-0300-aaa': ['k-1', 'k-2'], '20261223-0300-bbb': ['k-9']}
  it('takes the ids of the map version shown, never those of another', () => {
    expect(hiddenSegmentIds(segments, '20261222-0300-aaa')).toEqual(['k-1', 'k-2'])
    expect(hiddenSegmentIds(segments, '20261221-0300-ccc')).toEqual([])
  })
  it('gives none for an older server or a broken answer', () => {
    for (const bad of [undefined, null, 'x', 7, {v: 'k-1'}, {v: null}]) expect(hiddenSegmentIds(bad, 'v')).toEqual([])
    expect(hiddenSegmentIds({v: ['k-1', 3, null]}, 'v')).toEqual(['k-1'])
  })
})

describe('a hide on sections that later builds kept', () => {
  const [v0, v1, v2, v3, v4] = ['01', '02', '03', '04', '05'].map(d => `202612${d}-0300-abc`)
  const segments = {[v0]: ['k-0'], [v1]: ['k-1'], [v2]: ['k-2'], [v3]: ['k-3'], [v4]: ['k-4']}
  const path = `v/${v1}/segments.pmtiles`
  it('takes every version from the one that cut the sections up to the live one', () => {
    expect(hiddenSegmentIds(segments, v3, false, path).sort()).toEqual(['k-1', 'k-2', 'k-3'])
    expect(hiddenSegmentIds(segments, v1, false, path)).toEqual(['k-1'])
  })
  it('does not reach sections cut anew', () => {
    expect(hiddenSegmentIds(segments, v4, false, `v/${v4}/segments.pmtiles`)).toEqual(['k-4'])
  })
  it('takes the live version alone for an address of another form', () => {
    for (const other of [undefined, '', 'segments.pmtiles', `base/${v1}/segments.pmtiles`, `v/${v1}/surface.pmtiles`]) {
      expect(hiddenSegmentIds(segments, v3, false, other), String(other)).toEqual(['k-3'])
    }
  })
  it('gives none with foreign tiles on the map', () => {
    expect(hiddenSegmentIds(segments, v3, true, path)).toEqual([])
  })
})

describe('with tiles of another map version on the map', () => {
  it('gives no section ids, whatever the list says', () => {
    expect(hiddenSegmentIds({v: ['k-1']}, 'v', true)).toEqual([])
    expect(hiddenSegmentIds({v: ['k-1']}, 'v', false)).toEqual(['k-1'])
  })
})

describe('cardHidden', () => {
  it('closes the open card of a hidden id, and no other', () => {
    expect(cardHidden('k-1', ['k-1'])).toBe(true)
    expect(cardHidden('k-2', ['k-1'])).toBe(false)
    expect(cardHidden(null, ['k-1'])).toBe(false)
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
    const stop = watch(list => got.push(list.items))
    await vi.advanceTimersByTimeAsync(0)
    expect(f).toHaveBeenCalledTimes(1)
    expect(f.mock.calls[0][0]).toBe('https://day.example/day/hidden?v=2')
    expect(got).toEqual([['day-abc-1']])
    await vi.advanceTimersByTimeAsync(REFRESH_MS)
    expect(f).toHaveBeenCalledTimes(2)
    stop()
    await vi.advanceTimersByTimeAsync(REFRESH_MS)
    expect(f).toHaveBeenCalledTimes(2)
  })
  it('hands on the segments beside the files, and none when the answer has none', async () => {
    const answers = [{files: [], segments: {v1: ['k-1']}}, {files: []}]
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(answers.shift()), {status: 200})))
    const got: unknown[] = []
    for (let i = 0; i < 2; i++) {
      const stop = watchHidden((_files, segments) => got.push(segments), true)
      await new Promise(r => setTimeout(r, 0))
      stop()
    }
    expect(got).toEqual([{v1: ['k-1']}, undefined])
  })
  it('keeps the old list when the server fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', {status: 500})))
    const got: string[][] = []
    const stop = watchHidden(l => got.push(l.items), true)
    await new Promise(r => setTimeout(r, 0))
    stop()
    expect(got).toEqual([])
  })
})

describe('the hashed list', () => {
  const stats = [{file: 'day-abc-1.gpx'}, {file: 'Mátra 5.gpx'}] as Parameters<typeof hiddenNames>[1]
  it('uses the same key as the server (day/store.py)', async () => {
    expect(await hiddenKey('Mátra 5')).toBe('dbb216c04131de10')
  })
  it('finds the names on the map that the keys stand for', async () => {
    expect(await hiddenNames({hashed: true, items: ['dbb216c04131de10', 'ffffffffffffffff']}, stats)).toEqual(['Mátra 5'])
  })
  it('takes plain names from an older server as they are', async () => {
    expect(await hiddenNames({hashed: false, items: ['day-abc-1']}, stats)).toEqual(['day-abc-1'])
  })
  it('hands on the keys when the answer has them', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({keys: ['aa'], files: ['old']}), {status: 200})))
    const got: unknown[] = []
    const stop = watchHidden(l => got.push(l), true)
    await new Promise(r => setTimeout(r, 0))
    stop()
    expect(got).toEqual([{hashed: true, items: ['aa']}])
  })
})
