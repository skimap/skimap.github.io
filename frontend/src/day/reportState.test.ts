import {describe, expect, it} from 'vitest'
import {afterAdminAction, afterReport, descentTarget, hiddenFile, REASONS} from './reportState'

describe('descentTarget', () => {
  it('takes the part id out of a day file', () => {
    expect(descentTarget('day-abc-1.gpx')).toBe('abc-1')
    expect(hiddenFile('abc-1')).toBe('day-abc-1')
  })
  it('is null for an archive file or anything else', () => {
    expect(descentTarget('kaprun-2024.gpx')).toBeNull()
    expect(descentTarget('day-abc-1')).toBeNull()
    expect(descentTarget('day-.gpx')).toBeNull()
  })
})

describe('REASONS', () => {
  it('match the server', () => {
    expect(REASONS.descent).toEqual(['not_skiing', 'gps_error', 'wrong_place', 'duplicate'])
    expect(REASONS.segment).toEqual(['wrong_steepness', 'not_a_run', 'other'])
  })
})

describe('afterReport', () => {
  it('is done on success', () => {
    expect(afterReport({ok: true, data: undefined})).toEqual({done: true, problem: null, clearToken: false})
  })
  it('maps each failure to a plain problem', () => {
    const f = (status: number | 'offline', code?: string) => afterReport({ok: false, status, code})
    expect(f(409, 'already_reported')).toMatchObject({done: false, problem: 'already_reported'})
    expect(f(409, 'not_reportable')).toMatchObject({problem: 'not_reportable'})
    expect(f(429, 'report_limit')).toMatchObject({problem: 'report_limit'})
    expect(f(401)).toEqual({done: false, problem: 'sign_in', clearToken: true})
    expect(f('offline')).toMatchObject({problem: 'offline', clearToken: false})
    expect(f(500)).toMatchObject({problem: 'failed'})
    expect(f(400, 'bad_reason')).toMatchObject({problem: 'failed'})
  })
})

describe('afterAdminAction', () => {
  it('refreshes after success and after a 404 (already gone)', () => {
    expect(afterAdminAction({ok: true, data: undefined})).toEqual({problem: null, clearToken: false, refresh: true})
    expect(afterAdminAction({ok: false, status: 404})).toMatchObject({problem: null, refresh: true})
  })
  it('keeps the list on a failure and clears the token on 401', () => {
    expect(afterAdminAction({ok: false, status: 'offline'})).toEqual({problem: 'action', clearToken: false, refresh: false})
    expect(afterAdminAction({ok: false, status: 401})).toEqual({problem: 'sign_in', clearToken: true, refresh: false})
  })
})
