import {describe, expect, it} from 'vitest'
import {afterBatchUpload, batchCounts, checkFile, firstDate, readDay, MAX_BATCH, nextToSend, retryItem, type BatchItem} from './batch'
import type {Seg} from './clean'
import type {DayResult, UploadOk} from './client'
import {MAX_BYTES, type XmlNode} from './gpx'
import fixture from '../../../tests/fixtures/day/one_run.json'
import baseFixture from '../../../tests/fixtures/day/resort_base.json'

const item = (key: string, status: BatchItem['status'], extra: Partial<BatchItem> = {}): BatchItem =>
  ({key, name: key + '.gpx', file: status === 'ready' ? new File(['x'], key + '.gpx') : null, status, code: null, summary: null, parts: null, tries: 0, ...extra})
const ok = (parts: number): DayResult<UploadOk> => ({ok: true, data: {id: 'u', parts, season: '2025-26'}})
const fail = (status: number | 'offline', code?: string): DayResult<UploadOk> => ({ok: false, status, code})
const statuses = (items: BatchItem[]) => items.map(i => i.status)

// A fake XML document built from a fixture's segments, as gpx.test.ts does (no DOM in vitest).
const node = (name: string, attrs: Record<string, string>, children: XmlNode[] = [], text = ''): XmlNode =>
  ({name, attr: n => attrs[n] ?? null, children, text})
function fakeDoc(segs: Seg[]): XmlNode {
  const trksegs = segs.map(s => node('trkseg', {}, s.map(([lat, lon, ele, t]) =>
    node('trkpt', {lat: String(lat), lon: String(lon)}, [node('ele', {}, [], String(ele)),
      node('time', {}, [], new Date((Date.UTC(2026, 1, 1, 10) / 1000 + t) * 1000).toISOString())]))))
  return node('gpx', {}, [node('trk', {}, trksegs)])
}
const good = () => fakeDoc((fixture as unknown as {segments: Seg[]}).segments)
const parser = (text: string) => text.startsWith('<gpx') ? good() : null

describe('MAX_BATCH', () => { it('is 100', () => expect(MAX_BATCH).toBe(100)) })

describe('the day of a track', () => {
  it('is the first timestamp of the track itself, in UTC', async () => {
    expect((await checkFile(new File(['<gpx/>'], 'a.gpx'), {}, parser)).date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(firstDate([[[47, 12, 2000, Date.UTC(2026, 2, 5, 23, 59) / 1000], [47, 12, 1990, Date.UTC(2026, 2, 5, 10) / 1000]]])).toBe('2026-03-05')
  })
  it('is null when there is no timestamp', () => {
    expect(firstDate([])).toBeNull()
    expect(firstDate([[]])).toBeNull()
  })
})

describe('checkFile', () => {
  it('gives a ready item with a summary for a good day', async () => {
    const f = new File(['<gpx/>'], 'a.gpx')
    const it = await checkFile(f, {}, parser)
    expect(it.status).toBe('ready')
    expect(it.file).toBe(f)
    expect(it.name).toBe('a.gpx')
    expect(it.summary?.descents).toBeGreaterThan(0)
    expect(it.code).toBeNull()
  })
  it('leaves out a text that is not GPX', async () => {
    const it = await checkFile(new File(['hello'], 'n.gpx'), {}, parser)
    expect(it).toMatchObject({status: 'left_out', code: 'not_gpx', file: null})
  })
  it('leaves out bytes that are not UTF-8', async () => {
    const it = await checkFile(new File([new Uint8Array([0xff, 0xfe, 0xfd])], 'b.gpx'), {}, parser)
    expect(it).toMatchObject({status: 'left_out', code: 'not_gpx'})
  })
  it('leaves out a file over MAX_BYTES without reading it', async () => {
    const big = new File(['x'], 'big.gpx')
    Object.defineProperty(big, 'size', {value: MAX_BYTES + 1})
    expect(await checkFile(big, {}, parser)).toMatchObject({status: 'left_out', code: 'too_large', file: null})
  })
})

describe('nextToSend', () => {
  it('skips left-out items and finds the first ready one', () => {
    const items = [item('a', 'left_out', {code: 'not_gpx'}), item('b', 'added'), item('c', 'ready'), item('d', 'ready')]
    expect(nextToSend(items)).toBe(2)
  })
  it('is -1 when only left-out items remain', () => {
    expect(nextToSend([item('a', 'left_out'), item('b', 'left_out'), item('c', 'duplicate')])).toBe(-1)
  })
})

describe('afterBatchUpload', () => {
  const list = () => [item('a', 'ready'), item('b', 'ready'), item('c', 'left_out', {code: 'no_skiing'})]
  it('marks an ok item added, with its parts, and drops the file', () => {
    const o = afterBatchUpload(list(), 0, ok(3))
    expect(o.items[0]).toMatchObject({status: 'added', parts: 3, file: null})
    expect(o).toMatchObject({stop: null, retryInS: null})
  })
  it('does not change the list it was given', () => {
    const l = list()
    afterBatchUpload(l, 0, ok(3))
    expect(l[0].status).toBe('ready')
  })
  it('409 duplicate gives duplicate', () => {
    expect(afterBatchUpload(list(), 0, fail(409, 'duplicate')).items[0]).toMatchObject({status: 'duplicate', file: null})
  })
  it('429 marks this and every ready item limit, and stops', () => {
    const o = afterBatchUpload([item('z', 'added', {parts: 1}), ...list()], 1, fail(429, 'upload_limit'))
    expect(statuses(o.items)).toEqual(['added', 'limit', 'limit', 'left_out'])
    expect(o.stop).toBe('limit')
  })
  it('any 429 is the daily limit, whatever its code', () => {
    const o = afterBatchUpload(list(), 0, fail(429))
    expect(statuses(o.items)).toEqual(['limit', 'limit', 'left_out'])
    expect(o.stop).toBe('limit')
  })
  it('401 puts the item back to ready and asks to sign in; a later ok never touches an added item', () => {
    const l = [item('a', 'added', {parts: 2}), item('b', 'sending', {file: new File(['x'], 'b.gpx')}), item('c', 'ready')]
    const o = afterBatchUpload(l, 1, fail(401))
    expect(o.stop).toBe('sign_in')
    expect(statuses(o.items)).toEqual(['added', 'ready', 'ready'])
    expect(o.items[1].file).not.toBeNull()
    expect(nextToSend(o.items)).toBe(1)
    const o2 = afterBatchUpload(o.items, 1, ok(4))
    expect(o2.items[0]).toBe(o.items[0])
    expect(statuses(o2.items)).toEqual(['added', 'added', 'ready'])
    expect(nextToSend(o2.items)).toBe(2)
  })
  it('503 busy retries in 5 s up to three times, then fails', () => {
    let items = list()
    for (let n = 1; n <= 3; n++) {
      const o = afterBatchUpload(items, 0, fail(503, 'busy'))
      expect(o.items[0]).toMatchObject({status: 'ready', tries: n})
      expect(o.retryInS).toBe(5)
      expect(o.stop).toBeNull()
      items = o.items
    }
    const last = afterBatchUpload(items, 0, fail(503, 'busy'))
    expect(last.items[0]).toMatchObject({status: 'failed'})
    expect(last.retryInS).toBeNull()
  })
  it('offline or a 5xx that is not busy puts the item back to ready and stops, so Add can go on', () => {
    for (const r of [fail('offline'), fail(500), fail(502, 'oops'), fail(503)]) {
      const o = afterBatchUpload(list(), 0, r)
      expect(o.items[0].status).toBe('ready')
      expect(o.items[0].file).not.toBeNull()
      expect(o).toMatchObject({stop: 'offline', retryInS: null})
      expect(nextToSend(o.items)).toBe(0)
    }
  })
  it('a 4xx rejection is final for that file: failed, with its reason, no retry', () => {
    const o = afterBatchUpload(list(), 0, fail(413, 'too_large'))
    expect(o.items[0]).toMatchObject({status: 'failed', code: 'too_large', final: true})
    expect(o.stop).toBeNull()
    expect(afterBatchUpload(list(), 0, fail(400, 'bad'))).toMatchObject({stop: null})
    expect(afterBatchUpload(list(), 0, fail(400, 'bad')).items[0]).toMatchObject({status: 'failed', final: true})
    expect(retryItem(o.items, 0)[0].status).toBe('failed')
  })
  it('503 full stops the batch like the limit and marks every unsent file with the full reason', () => {
    const o = afterBatchUpload(list(), 0, fail(503, 'full'))
    expect(statuses(o.items)).toEqual(['limit', 'limit', 'left_out'])
    expect(o.items[1]).toMatchObject({code: 'full', file: null})
    expect(o.stop).toBe('full')
  })
})

describe('retryItem', () => {
  it('puts a failed item back to ready with tries 0, and leaves others alone', () => {
    const items = [item('a', 'failed', {tries: 3, file: new File(['x'], 'a.gpx')}), item('b', 'added')]
    const r = retryItem(items, 0)
    expect(r[0]).toMatchObject({status: 'ready', tries: 0})
    expect(retryItem(items, 1)[1].status).toBe('added')
  })
})

describe('batchCounts', () => {
  it('sums to the length', () => {
    const items = [item('a', 'added'), item('b', 'duplicate'), item('c', 'left_out'), item('d', 'failed'), item('e', 'limit'),
      item('f', 'ready'), item('g', 'sending'), item('h', 'added')]
    const c = batchCounts(items)
    // a sending item still counts as work to do, so ready
    expect(c).toEqual({added: 2, duplicate: 1, leftOut: 1, failed: 1, limit: 1, ready: 2})
    expect(Object.values(c).reduce((a, b) => a + b, 0)).toBe(items.length)
  })
})

describe('readDay: the resort centres of the server', () => {
  const fx = baseFixture as unknown as {segments: Seg[]; resorts: [string, number, number][]}
  const doc = fakeDoc(fx.segments)
  const parse = (text: string) => text.startsWith('<gpx') ? doc : null
  const start = fx.segments[0][0]
  const nearStart = (r: {ok: boolean; result?: {parts: {points: number[][]}[]}}) =>
    r.result!.parts.reduce((n, part) => n + part.points.filter(p => Math.abs(p[0] - start[0]) < 0.0015 && Math.abs(p[1] - start[1]) < 0.0015).length, 0)

  it('keeps the end of a day inside a resort that only the server list has', async () => {
    const f = new File(['<gpx/>'], 'a.gpx')
    // map_data.json knows one far-away area only; the server list has the resort the day ends in.
    const withServerList = await readDay(f, {Elsewhere: [46, 10]}, parse, fx.resorts)
    const withoutResort = await readDay(f, {Elsewhere: [46, 10]}, parse, [])
    expect(nearStart(withServerList as never)).toBeGreaterThan(0)
    expect(nearStart(withoutResort as never)).toBe(0)
  })

  it('names the day after a ski area nobody has recorded yet', async () => {
    const f = new File(['<gpx/>'], 'a.gpx')
    const at = (await readDay(f, {}, parse, [])) as {result: {parts: {points: number[][]}[]}}
    const [lat, lon] = at.result.parts[0].points[0]
    const named = async (areas: Record<string, [number, number]>) =>
      ((await readDay(f, areas, parse, [['Hochkar', lat + 0.01, lon]])) as {summary: {resort: string | null}}).summary.resort
    expect(await named({Elsewhere: [46, 10]})).toBe('Hochkar')
    expect(await named({'On the map': [lat, lon]})).toBe('On the map')
  })
})
