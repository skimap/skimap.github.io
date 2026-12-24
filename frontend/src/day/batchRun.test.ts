import {describe, expect, it} from 'vitest'
import {createBatchRun, isSending, refreshAfter, shouldAutoResume, type BatchSnapshot} from './batchRun'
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

function setup(answers: DayResult<UploadOk>[], current: {token: string | null} = {token: 'T'}) {
  const sent: string[] = []
  const slept: number[] = []
  const cleared: number[] = []
  const memory = new Set<string>()
  const run = createBatchRun({
    getToken: () => current.token,
    remembered: {has: (a, f) => a !== null && memory.has(`${a}|${f.name}`), add: (a, f) => { memory.add(`${a}|${f.name}`) }},
    upload: async (f, token) => { sent.push(`${(f as File).name}:${token}`); return answers.shift() ?? ok },
    sleep: async s => { slept.push(s) },
    check,
    clearToken: () => { cleared.push(1) },
  })
  return {run, sent, slept, cleared, memory, current}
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
    const cur = {token: 'T' as string | null}
    const {run, sent, cleared} = setup([ok, fail(401), ok, ok], cur)
    await run.start([file('a.gpx'), file('b.gpx'), file('c.gpx')], {})
    await run.resume('T')
    expect(cleared).toHaveLength(1)
    expect(run.getSnapshot()).toMatchObject({running: false, stop: 'sign_in'})
    expect(statuses(run)).toEqual(['added', 'ready', 'ready'])
    cur.token = 'T2'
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
    const {run, sent} = setup([fail(503, 'busy'), fail(503, 'busy'), fail(503, 'busy'), fail(503, 'busy'), ok])
    await run.start([file('a.gpx')], {})
    await run.resume('T')
    expect(statuses(run)).toEqual(['failed'])
    await run.retry(0, 'T')
    expect(sent).toHaveLength(5)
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
      getToken: () => 'T', remembered: {has: () => false, add: () => {}},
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

describe('batchRun, the phone situations', () => {
  const three = () => [file('a.gpx'), file('b.gpx'), file('c.gpx')]

  it('offline stops the batch with the file back to ready; resume goes on from it', async () => {
    const {run, sent} = setup([ok, fail('offline'), ok, ok])
    await run.start(three(), {})
    await run.resume('T')
    expect(sent).toEqual(['a.gpx:T', 'b.gpx:T'])
    expect(statuses(run)).toEqual(['added', 'ready', 'ready'])
    expect(run.getSnapshot()).toMatchObject({running: false, stop: 'offline'})
    await run.resume('T')
    expect(statuses(run)).toEqual(['added', 'added', 'added'])
    expect(run.getSnapshot()?.stop).toBeNull()
  })

  it('a token change stops the batch before the next send; nothing goes out with the old token', async () => {
    const cur = {token: 'T' as string | null}
    const {run, sent} = setup([ok, ok, ok], cur)
    await run.start(three(), {})
    const answers = run.resume('T')
    cur.token = null // signed out while the first file is in flight
    await answers
    expect(sent).toEqual(['a.gpx:T'])
    expect(statuses(run)).toEqual(['added', 'ready', 'ready'])
    expect(run.getSnapshot()).toMatchObject({stop: 'sign_in', asked: false, running: false})
  })

  it('a 401 clears the token and counts as the batch asking for sign-in', async () => {
    const {run, cleared} = setup([fail(401)])
    await run.start([file('a.gpx')], {})
    await run.resume('T')
    expect(cleared).toHaveLength(1)
    expect(run.getSnapshot()).toMatchObject({stop: 'sign_in', asked: true})
  })

  it('a 401 for an old token does not clear a newer one', async () => {
    const cur = {token: 'T' as string | null}
    const {run, cleared} = setup([fail(401)], cur)
    await run.start([file('a.gpx')], {})
    const p = run.resume('T')
    cur.token = 'NEW'
    await p
    expect(cleared).toHaveLength(0)
    expect(run.getSnapshot()).toMatchObject({stop: 'sign_in', asked: false})
  })

  it('Add while signed out asks for sign-in; askSignIn marks a footer tap', async () => {
    const {run} = setup([])
    await run.start([file('a.gpx')], {})
    await run.resume(null)
    expect(run.getSnapshot()).toMatchObject({stop: 'sign_in', asked: true})
    const cur = {token: 'T' as string | null}
    const b = setup([ok, ok], cur)
    await b.run.start([file('a.gpx'), file('b.gpx')], {})
    const p = b.run.resume('T')
    cur.token = null
    await p
    expect(b.run.getSnapshot()).toMatchObject({stop: 'sign_in', asked: false})
    b.run.askSignIn()
    expect(b.run.getSnapshot()?.asked).toBe(true)
  })

  it('shouldAutoResume: only after a sign-in the batch asked for, with a token, while the sheet is open', () => {
    const snap = (o: Partial<BatchSnapshot>): BatchSnapshot => ({items: [], cut: false, checking: false, running: false, stop: 'sign_in', asked: true, ...o})
    expect(shouldAutoResume(snap({}), 'T', true)).toBe(true)
    expect(shouldAutoResume(snap({asked: false}), 'T', true)).toBe(false)
    expect(shouldAutoResume(snap({}), 'T', false)).toBe(false)
    expect(shouldAutoResume(snap({}), null, true)).toBe(false)
    expect(shouldAutoResume(snap({stop: 'offline'}), 'T', true)).toBe(false)
    expect(shouldAutoResume(null, 'T', true)).toBe(false)
  })

  it('files this account already added or found duplicate are listed as duplicates and never sent', async () => {
    const {run, sent, memory} = setup([ok, fail(409, 'duplicate')])
    await run.start([file('a.gpx'), file('b.gpx')], {}, 'acc')
    await run.resume('T')
    expect([...memory].sort()).toEqual(['acc|a.gpx', 'acc|b.gpx'])
    run.clear()
    await run.start([file('a.gpx'), file('b.gpx'), file('c.gpx')], {}, 'acc')
    expect(statuses(run)).toEqual(['duplicate', 'duplicate', 'ready'])
    await run.resume('T')
    expect(sent).toEqual(['a.gpx:T', 'b.gpx:T', 'c.gpx:T'])
    run.clear()
    await run.start([file('a.gpx')], {}, 'other')
    expect(statuses(run)).toEqual(['ready'])
  })

  it('a resume before the account is known again keeps remembering under the batch account', async () => {
    const {run, memory} = setup([ok, ok])
    await run.start([file('a.gpx'), file('b.gpx')], {}, 'acc')
    await run.resume('T', null)
    expect([...memory].sort()).toEqual(['acc|a.gpx', 'acc|b.gpx'])
  })

  it('a 400-type rejection is not remembered', async () => {
    const {run, memory} = setup([fail(413, 'too_large')])
    await run.start([file('a.gpx')], {}, 'acc')
    await run.resume('T')
    expect(memory.size).toBe(0)
  })

  it('isSending: only while files go out', () => {
    const base: BatchSnapshot = {items: [], cut: false, checking: false, running: true, stop: null, asked: false}
    expect(isSending(base)).toBe(true)
    expect(isSending({...base, checking: true})).toBe(false)
    expect(isSending({...base, running: false})).toBe(false)
    expect(isSending(null)).toBe(false)
  })

  it('refreshAfter: when a batch stops running with something added or a duplicate', () => {
    const it = (status: 'added' | 'ready' | 'duplicate') => ({key: status, name: status, file: null, status, code: null, summary: null, parts: null, tries: 0}) as BatchItem
    const snap = (running: boolean, ...items: BatchItem[]): BatchSnapshot => ({items, cut: false, checking: false, running, stop: null, asked: false})
    expect(refreshAfter(snap(true, it('added')), snap(false, it('added')))).toBe(true)
    expect(refreshAfter(snap(true, it('duplicate')), snap(false, it('duplicate')))).toBe(true)
    expect(refreshAfter(snap(true, it('ready')), snap(false, it('ready')))).toBe(false)
    expect(refreshAfter(snap(false, it('added')), snap(false, it('added')))).toBe(false)
    expect(refreshAfter(null, snap(false, it('added')))).toBe(false)
  })
})

describe('batchRun, the date of a day', () => {
  function dated(token: string | null = 'T') {
    const sent: string[] = []
    const run = createBatchRun({
      upload: async (f, _t, day) => { sent.push(`${(f as File).name}:${day}`); return ok }, sleep: async () => {}, clearToken: () => {},
      check: async f => ({...await check(f), date: '2025-02-14'}), getToken: () => token, remembered: {has: () => false, add: () => {}},
    })
    return {run, sent}
  }
  it('sends the date read from the file, or the one the person set', async () => {
    const {run, sent} = dated()
    await run.start([file('a.gpx'), file('b.gpx')], {})
    run.setDay(1, '2025-02-13')
    await run.resume('T')
    expect(sent).toEqual(['a.gpx:2025-02-14', 'b.gpx:2025-02-13'])
  })
  it('sends nothing while a date is not possible, and waits for a new Add', async () => {
    const {run, sent} = dated()
    await run.start([file('a.gpx'), file('b.gpx')], {})
    run.setDay(1, '')
    await run.resume('T')
    expect(sent).toEqual([])
    expect(run.getSnapshot()).toMatchObject({running: false, stop: null})
    run.setDay(1, '2025-02-13')
    expect(sent).toEqual([])
    await run.resume('T')
    expect(sent).toHaveLength(2)
  })
  it('the date of a row that is not waiting cannot change', async () => {
    const {run} = dated()
    await run.start([file('a.gpx')], {})
    await run.resume('T')
    run.setDay(0, '2025-02-13')
    expect(run.getSnapshot()?.items[0].day).toBeUndefined()
  })
  it('marks a day whose corrected date the server did not take', async () => {
    const {run} = dated()
    await run.start([file('a.gpx'), file('b.gpx')], {})
    run.setDay(1, '2025-02-13')
    await run.resume('T')
    expect(run.getSnapshot()?.items.map(i => !!i.dateLost)).toEqual([false, true])
  })
})
