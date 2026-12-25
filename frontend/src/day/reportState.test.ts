import {describe, expect, it} from 'vitest'
import {afterAdminAction, afterReport, descentTarget, hiddenFile, isVisitorTrack, REASONS, segmentTracks, trackFiles, trackOf} from './reportState'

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
    expect(afterReport({ok: true, data: undefined})).toEqual({done: true, queued: false, problem: null, clearToken: false})
    expect(afterReport({ok: true, data: {queued: true}}).queued).toBe(true)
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

describe('tracks', () => {
  const st = (id: number, file: string, date: string | null = null) => ({id, file, date, len: 0, drop: 0, avg: 0, max: 0})
  it('names the track a descent belongs to', () => {
    expect(trackOf('day-abc_1-x-3.gpx')).toBe('day-abc_1-x')
    expect(trackOf('Mátra 5.gpx')).toBe('Mátra 5')
    expect(trackOf('2019_02_25_09_15_38.gpx')).toBe('2019_02_25_09_15_38')
    expect(isVisitorTrack('day-abc')).toBe(true)
    expect(isVisitorTrack('Mátra 5')).toBe(false)
  })
  it('lists the hidden-set names of every part of a visitor track', () => {
    const all = [st(1, 'day-u1-0.gpx'), st(2, 'day-u1-1.gpx'), st(3, 'day-u10-0.gpx'), st(4, 'a.gpx')]
    expect(trackFiles('day-u1', all)).toEqual(['day-u1-0', 'day-u1-1'])
    expect(trackFiles('a', all)).toEqual([])
  })
  it('groups a segment\'s descents into tracks, newest first, archive dates kept', () => {
    const all = new Map([[1, st(1, 'b.gpx', '2019-02-25')], [2, st(2, 'b.gpx', '2019-02-25')],
                         [3, st(3, 'a.gpx', '2024-03-03')], [4, st(4, 'day-u1-0.gpx')]])
    expect(segmentTracks([1, 2, 3, 4, 99], all)).toEqual([
      {track: 'a', date: '2024-03-03', descents: 1, ids: [3]},
      {track: 'b', date: '2019-02-25', descents: 2, ids: [1, 2]},
      {track: 'day-u1', date: null, descents: 1, ids: [4]},
    ])
  })
  it('reports tracks with the descent reasons', () => {
    expect(REASONS.track).toEqual(REASONS.descent)
  })
})
