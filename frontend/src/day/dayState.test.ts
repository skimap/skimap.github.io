import {describe, expect, it} from 'vitest'
import type {CleanResult} from './clean'
import {CleanError} from './clean'
import {GpxError} from './gpx'
import {REJECT_CODES, afterAccountDelete, afterDelete, afterHide, afterUpload, afterRead, closeAction, createGuard, createLife, rejectCode, type DayView} from './dayState'
import {summarize} from './summary'
import {STRINGS} from '../i18n'

const result: CleanResult = {season: '2025-26', droppedJumps: 0, leftOut: [], parts: [{points: [[47.2, 12.7, 2000, 0], [47.19, 12.7, 1900, 0]], drop: 120, length: 900}]}
const preview = (o: object = {}): Extract<DayView, {kind: 'preview'}> =>
  ({kind: 'preview', file: {} as File, result, summary: summarize(result, null), sending: true, unconfirmed: false, serverError: false, day: '2025-02-13', detected: '2025-02-14', ...o})

describe('afterRead', () => {
  it('turns a GpxError or CleanError into its reject, anything else into the generic error', () => {
    expect(afterRead({err: new GpxError('doctype')})).toEqual({kind: 'rejected', code: 'doctype'})
    expect(afterRead({err: new CleanError('no_skiing')})).toEqual({kind: 'rejected', code: 'no_skiing'})
    expect(afterRead({err: new RangeError('huge')})).toEqual({kind: 'error'})
  })
})

describe('afterUpload', () => {
  it('ok: done, list refreshed', () => {
    expect(afterUpload(preview(), {ok: true, data: {id: 'a', parts: 1, season: 's'}})).toMatchObject({view: {kind: 'done', parts: 1}, refresh: true})
  })
  it('says when a corrected date was not taken: a day server from before the dates ignores it', () => {
    const done = (o: object, date?: string) => afterUpload(preview(o), {ok: true, data: {id: 'a', parts: 1, season: 's', date}}).view
    expect(done({})).toMatchObject({kind: 'done', dateLost: true})
    expect(done({}, '2025-02-13')).toMatchObject({dateLost: false})
    expect(done({day: '2025-02-14'})).toMatchObject({dateLost: false})
  })
  it('offline: keeps the preview, says unconfirmed, refreshes the list, no sign-in', () => {
    const o = afterUpload(preview(), {ok: false, status: 'offline'})
    expect(o.view).toMatchObject({kind: 'preview', sending: false, unconfirmed: true, serverError: false})
    expect(o.refresh).toBe(true)
  })
  it('keeps a corrected date when the upload has to be tried again', () => {
    expect(afterUpload(preview(), {ok: false, status: 'offline'}).view).toMatchObject({day: '2025-02-13', detected: '2025-02-14'})
  })
  it('an unknown-code server failure keeps the preview and shows the server line', () => {
    for (const r of [{ok: false as const, status: 500}, {ok: false as const, status: 502, code: 'weird'}]) {
      const o = afterUpload(preview(), r)
      expect(o.view).toMatchObject({kind: 'preview', sending: false, unconfirmed: false, serverError: true})
      expect(o.refresh).toBe(false)
    }
  })
  it('known codes reject; 429 is the upload limit', () => {
    expect(afterUpload(preview(), {ok: false, status: 413, code: 'too_large'}).view).toEqual({kind: 'rejected', code: 'too_large'})
    expect(afterUpload(preview(), {ok: false, status: 429}).view).toEqual({kind: 'rejected', code: 'upload_limit'})
  })
  it('401 clears the token, asks to sign in and keeps the preview', () => {
    const o = afterUpload(preview(), {ok: false, status: 401, code: 'sign_in'})
    expect(o).toMatchObject({clearToken: true, needSignIn: true, view: {kind: 'preview', sending: false}})
  })
})

describe('afterDelete / afterAccountDelete', () => {
  it('a failed delete leaves the list alone and sets an action error', () => {
    for (const status of ['offline' as const, 500]) {
      expect(afterDelete({ok: false, status})).toEqual({actionError: 'delete', clearToken: false, refresh: false})
    }
  })
  it('a delete that worked, or found nothing, refreshes', () => {
    expect(afterDelete({ok: true, data: undefined})).toEqual({actionError: null, clearToken: false, refresh: true})
    expect(afterDelete({ok: false, status: 404})).toEqual({actionError: null, clearToken: false, refresh: true})
  })
  it('401 clears the token and shows the sign-in hint', () => {
    expect(afterDelete({ok: false, status: 401})).toEqual({actionError: 'sign_in', clearToken: true, refresh: false})
    expect(afterAccountDelete({ok: false, status: 401})).toEqual({actionError: 'sign_in', clearToken: true, refresh: false})
  })
  it('a failed account delete says it did not happen and keeps the token', () => {
    expect(afterAccountDelete({ok: false, status: 'offline'})).toEqual({actionError: 'account', clearToken: false, refresh: false})
    expect(afterAccountDelete({ok: true, data: undefined})).toEqual({actionError: null, clearToken: true, refresh: false})
  })
})

describe('createGuard', () => {
  it('ignores a second call while the first is running, then allows again', async () => {
    const g = createGuard()
    let release!: () => void
    let ran = 0
    const first = g.run(() => { ran++; return new Promise<void>(r => { release = r }) })
    const second = g.run(async () => { ran++ })
    expect(await second).toBe(false)
    expect(ran).toBe(1)
    release(); expect(await first).toBe(true)
    expect(await g.run(async () => { ran++ })).toBe(true)
    expect(ran).toBe(2)
  })
  it('releases after a throw', async () => {
    const g = createGuard()
    await expect(g.run(async () => { throw new Error('x') })).rejects.toThrow()
    expect(await g.run(async () => {})).toBe(true)
  })
})

describe('createLife (the StrictMode mount, cleanup, mount pattern)', () => {
  it('delivers results after a remount', () => {
    const life = createLife()
    life.mount(); life.unmount(); life.mount()
    expect(life.alive()).toBe(true)
    life.unmount()
    expect(life.alive()).toBe(false)
  })
  it('a pick started before the cleanup is stale, one after the remount is not', () => {
    const life = createLife()
    life.mount()
    const old = life.begin()
    life.unmount(); life.mount()
    expect(life.current(old)).toBe(false)
    expect(life.current(life.begin())).toBe(true)
  })
})

describe('rejectCode', () => {
  it('maps the reader codes', () => {
    expect(rejectCode('too_many_points')).toBe('too_large')
    expect(rejectCode('nonsense')).toBeNull()
  })
})

describe('duplicate reject', () => {
  it('is a known code with copy in both languages', () => {
    expect(REJECT_CODES).toContain('duplicate')
    expect(rejectCode('duplicate')).toBe('duplicate')
    expect(STRINGS.en['day.reject.duplicate']).toBe('This ski day is already on the map.')
    expect(STRINGS.hu['day.reject.duplicate']).toBe('Ez a síelős nap már fent van a térképen.')
  })
})

describe('closeAction', () => {
  const prev = (o: Partial<Extract<DayView, {kind: 'preview'}>> = {}): DayView =>
    ({kind: 'preview', file: {} as File, result: {season: 's', droppedJumps: 0, leftOut: [], parts: []}, summary: {} as never, sending: false, unconfirmed: false, serverError: false, day: '2025-02-14', detected: '2025-02-14', ...o})
  const free = {batch: false, asking: false}
  it('asks before throwing a preview away', () => {
    expect(closeAction(prev(), free)).toBe('ask')
  })
  it('closes at once from every other view', () => {
    for (const v of [{kind: 'pick'}, {kind: 'checking'}, {kind: 'done', parts: 1}, {kind: 'rejected', code: 'not_gpx'}, {kind: 'error'}] as DayView[])
      expect(closeAction(v, free)).toBe('close')
  })
  it('closes while sending, and with a batch present', () => {
    expect(closeAction(prev({sending: true}), free)).toBe('close')
    expect(closeAction(prev(), {batch: true, asking: false})).toBe('close')
  })
  it('keeps the day whenever the question is already asked', () => {
    expect(closeAction(prev(), {batch: false, asking: true})).toBe('keep')
    expect(closeAction({kind: 'pick'}, {batch: false, asking: true})).toBe('keep')
  })
})

describe('afterHide', () => {
  it('refreshes the list when it went through', () => {
    expect(afterHide({ok: true, data: {ok: true}})).toEqual({actionError: null, clearToken: false, refresh: true})
  })
  it('a lost session asks to sign in; anything else says it did not happen', () => {
    expect(afterHide({ok: false, status: 401})).toEqual({actionError: 'sign_in', clearToken: true, refresh: false})
    expect(afterHide({ok: false, status: 'offline'})).toEqual({actionError: 'hide', clearToken: false, refresh: false})
    expect(afterHide({ok: false, status: 404})).toMatchObject({actionError: 'hide'})
  })
})
