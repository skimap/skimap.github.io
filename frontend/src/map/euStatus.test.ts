import {describe, expect, it} from 'vitest'
import {areaStates, loadEuStatus, type EuStatus} from './euStatus'

const status: EuStatus = {built: '2026-12-19T03:00:00Z', sun: {done: ['a', 'b'], failed: ['c']}, shade: ['a']}
const reply = (body: unknown, ok = true) => (async () => ({ok, status: ok ? 200 : 500, json: async () => body}) as Response) as typeof fetch

describe('areaStates', () => {
  it('says done for an area with sun and shading', () => expect(areaStates(status, 'a')).toEqual({sun: 'done', shade: 'done'}))
  it('says failed for an area in sun.failed only', () => expect(areaStates(status, 'c')).toEqual({sun: 'failed', shade: 'waiting'}))
  it('mixes done and waiting', () => expect(areaStates(status, 'b')).toEqual({sun: 'done', shade: 'waiting'}))
  it('says waiting for an area in neither list', () => expect(areaStates(status, 'z')).toEqual({sun: 'waiting', shade: 'waiting'}))
  it('is null with no status', () => expect(areaStates(null, 'a')).toBeNull())
})

describe('loadEuStatus', () => {
  it('reads the file', async () => expect(await loadEuStatus('u', reply(status))).toEqual(status))
  it('is null on an HTTP error', async () => expect(await loadEuStatus('u', reply(status, false))).toBeNull())
  it('is null on {} and on non-objects', async () => {
    for (const body of [{}, null, 'x', 3, [], {sun: {done: [], failed: []}}]) expect(await loadEuStatus('u', reply(body))).toBeNull()
  })
  it('is null when the fetch throws', async () => {
    expect(await loadEuStatus('u', (async () => { throw new Error('offline') }) as typeof fetch)).toBeNull()
  })
})
