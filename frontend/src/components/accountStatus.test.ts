import {describe, expect, it} from 'vitest'
import type {Limits} from '../day/client'
import {limitState, loaded, siteState, type Loaded} from './accountStatus'

const ready = <T,>(data: T): Loaded<T> => ({state: 'ready', data})
const NOW = new Date(2026, 11, 29, 12)
const ago = (h: number) => new Date(NOW.getTime() - h * 3600_000).toISOString()

describe('what the server said about a part', () => {
  it('tells a server from before it from one that did not answer', () => {
    expect(loaded({ok: true, data: {n: 1}}, d => d.n)).toEqual(ready(1))
    expect(loaded({ok: false, status: 404}, d => d)).toEqual({state: 'absent'})
    expect(loaded({ok: false, status: 'offline'}, d => d)).toEqual({state: 'failed'})
    expect(loaded({ok: true, data: null}, () => undefined)).toEqual({state: 'failed'})
  })
})

describe('the fullest limit', () => {
  const of = (used: number, network = 0, max: number | null = 100): Limits => ({resets: 0, account: [{what: 'days', used, max}, {what: 'reports', used: 0, max: 20}], network: [{what: 'days', used: network, max: 150}]})
  it('is near from 80% and full at the limit, the network\'s too', () => {
    expect([of(79), of(80), of(100), of(0, 120), of(80, 150)].map(limitState)).toEqual(['fine', 'near', 'full', 'near', 'full'])
  })
  it('has nothing to say where there is no limit', () => expect(limitState(of(5000, 0, null))).toBe('fine'))
})

describe('how the site does', () => {
  const good = {build: ready({state: 'done' as const, started: null, finished: ago(2)}), backup: ready({set_up: true, copies: [ago(30), ago(6)]}), room: ready({count: 400, max: 20000}), paused: false, now: NOW}
  it('is fine only when all three say so', () => {
    expect(siteState(good)).toBe('fine')
    for (const part of ['build', 'backup', 'room'] as const) for (const state of ['loading', 'failed', 'absent'] as const) expect(siteState({...good, [part]: {state}}), `${part} ${state}`).toBeNull()
    expect(siteState({...good, backup: ready({set_up: false, copies: []})})).toBeNull()
    expect(siteState({...good, backup: ready({set_up: true, copies: []})})).toBeNull()
  })
  it('counts a failed update, a late backup and little room, also when another part did not answer', () => {
    const failed = ready({state: 'failed' as const, started: null, finished: ago(2)}), late = ready({set_up: true, copies: [ago(74)]}), low = ready({count: 16000, max: 20000})
    expect(siteState({...good, build: failed})).toEqual({problems: 1})
    expect(siteState({...good, build: failed, backup: late, room: low})).toEqual({problems: 3})
    expect(siteState({...good, build: failed, backup: {state: 'failed'}})).toEqual({problems: 1})
  })
  it('says that updates are paused, unless something is wrong', () => {
    expect(siteState({...good, paused: true})).toBe('paused')
    expect(siteState({...good, paused: true, room: ready({count: 20000, max: 20000})})).toEqual({problems: 1})
  })
})
