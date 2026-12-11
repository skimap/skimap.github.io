import {describe, expect, it} from 'vitest'
import {createBatchRun} from './batchRun'
import type {BatchItem} from './batch'
import type {DayResult, UploadOk} from './client'
import {MAX_BATCH} from './batch'

const ok: DayResult<UploadOk> = {ok: true, data: {id: 'u', parts: 2, season: 's'}}
const fail = (status: number | 'offline', code?: string): DayResult<UploadOk> => ({ok: false, status, code})
const file = (name: string) => new File(['x'], name)
// A check that needs no DOM: names ending ".bad" are left out, the others are ready.
const check = async (f: File): Promise<BatchItem> => f.name.endsWith('.bad')
  ? {key: f.name, name: f.name, file: null, status: 'left_out', code: 'not_gpx', summary: null, parts: null, tries: 0}
  : {key: f.name, name: f.name, file: f, status: 'ready', code: null, summary: null, parts: null, tries: 0}
const statuses = (r: ReturnType<typeof createBatchRun>) => r.getSnapshot()?.items.map(i => i.status)

function setup(answers: DayResult<UploadOk>[]) {
  const sent: string[] = []
  const slept: number[] = []
  const cleared: number[] = []
  const run = createBatchRun({
    upload: async (f, token) => { sent.push(`${(f as File).name}:${token}`); return answers.shift() ?? ok },
    sleep: async s => { slept.push(s) },
    check,
    clearToken: () => { cleared.push(1) },
  })
  return {run, sent, slept, cleared}
}

describe('batchRun', () => {
  it('has no snapshot until a batch starts', () => {
    expect(setup([]).run.getSnapshot()).toBeNull()
  })

  it('sends one file at a time, in order, leaving out the unreadable one', async () => {
    const {run, sent} = setup([ok, fail(409, 'duplicate')])
    await run.start([file('a.gpx'), file('b.bad'), file('c.gpx')], {})
    expect(sent).toEqual([])
    expect(statuses(run)).toEqual(['ready', 'left_out', 'ready'])
    expect(run.getSnapshot()).toMatchObject({running: false, stop: null})
    await run.resume('T')
    expect(sent).toEqual(['a.gpx:T', 'c.gpx:T'])
    expect(statuses(run)).toEqual(['added', 'left_out', 'duplicate'])
    expect(run.getSnapshot()).toMatchObject({running: false, checking: false, stop: null, cut: false})
  })

  it('takes the first 100 files and says it cut', async () => {
    const {run, sent} = setup([])
    await run.start(Array.from({length: MAX_BATCH + 5}, (_, i) => file(`f${i}.gpx`)), {})
    await run.resume('T')
    expect(run.getSnapshot()?.items).toHaveLength(MAX_BATCH)
    expect(run.getSnapshot()?.cut).toBe(true)
    expect(sent).toHaveLength(MAX_BATCH)
  })

  it('waits 5 s on busy and sends the same file again, then gives up after three', async () => {
    const {run, sent, slept} = setup([fail(503, 'busy'), fail(503, 'busy'), fail(503, 'busy'), fail(503, 'busy')])
    await run.start([file('a.gpx')], {})
    await run.resume('T')
    expect(sent).toEqual(['a.gpx:T', 'a.gpx:T', 'a.gpx:T', 'a.gpx:T'])
    expect(slept).toEqual([5, 5, 5])
    expect(statuses(run)).toEqual(['failed'])
  })

  it('stops on the daily limit: every unsent file reads limit and nothing more is sent', async () => {
    const {run, sent} = setup([ok, fail(429)])
    await run.start([file('a.gpx'), file('b.gpx'), file('c.gpx')], {})
    await run.resume('T')
    expect(sent).toHaveLength(2)
    expect(statuses(run)).toEqual(['added', 'limit', 'limit'])
    expect(run.getSnapshot()?.stop).toBe('limit')
  })

  it('stops on sign-in with the token cleared, and resume carries on from the first unsent file', async () => {
    const {run, sent, cleared} = setup([ok, fail(401), ok, ok])
    await run.start([file('a.gpx'), file('b.gpx'), file('c.gpx')], {})
    await run.resume('T')
    expect(cleared).toHaveLength(1)
    expect(run.getSnapshot()).toMatchObject({running: false, stop: 'sign_in'})
    expect(statuses(run)).toEqual(['added', 'ready', 'ready'])
    await run.resume('T2')
    expect(sent).toEqual(['a.gpx:T', 'b.gpx:T', 'b.gpx:T2', 'c.gpx:T2'])
    expect(statuses(run)).toEqual(['added', 'added', 'added'])
    expect(run.getSnapshot()?.stop).toBeNull()
  })

  it('without a token it stops on sign-in before sending anything', async () => {
    const {run, sent} = setup([])
    await run.start([file('a.gpx')], {})
    await run.resume(null)
    expect(sent).toEqual([])
    expect(run.getSnapshot()?.stop).toBe('sign_in')
    await run.resume('T')
    expect(statuses(run)).toEqual(['added'])
  })

  it('retry sends a failed file again', async () => {
    const {run, sent} = setup([fail(500), ok])
    await run.start([file('a.gpx')], {})
    await run.resume('T')
    expect(statuses(run)).toEqual(['failed'])
    await run.retry(0, 'T')
    expect(sent).toHaveLength(2)
    expect(statuses(run)).toEqual(['added'])
  })

  it('a snapshot is the same object until something changes, and survives a re-subscribe', async () => {
    const {run} = setup([])
    await run.start([file('a.gpx')], {})
    await run.resume('T')
    const s = run.getSnapshot()
    expect(run.getSnapshot()).toBe(s)
    let calls = 0
    const off = run.subscribe(() => { calls++ })
    off()
    const off2 = run.subscribe(() => { calls++ })
    expect(run.getSnapshot()).toBe(s)
    expect(calls).toBe(0)
    off2()
  })

  it('tells subscribers on every change, and not after unsubscribe', async () => {
    const {run} = setup([])
    let calls = 0
    const off = run.subscribe(() => { calls++ })
    await run.start([file('a.gpx')], {})
    await run.resume('T')
    expect(calls).toBeGreaterThan(1)
    off()
    const before = calls
    run.clear()
    expect(calls).toBe(before)
  })

  it('no new batch while one runs; clear only when idle', async () => {
    let release: (r: DayResult<UploadOk>) => void = () => {}
    const run = createBatchRun({
      upload: () => new Promise(res => { release = res }), sleep: async () => {}, check, clearToken: () => {},
    })
    await run.start([file('a.gpx')], {})
    const first = run.resume('T')
    await new Promise(r => setTimeout(r, 0))
    expect(run.getSnapshot()?.running).toBe(true)
    expect(run.clear()).toBe(false)
    await run.start([file('z.gpx')], {}) // ignored
    expect(run.getSnapshot()?.items.map(i => i.name)).toEqual(['a.gpx'])
    release(ok)
    await first
    expect(run.clear()).toBe(true)
    expect(run.getSnapshot()).toBeNull()
  })
})
