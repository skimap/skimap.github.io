import {afterEach, describe, expect, it, vi} from 'vitest'
import {LIVE_URL, createGroup, leaveGroup, newId, postPosition} from './client'

const me = {member: 'm'.repeat(22), name: 'Ági', lat: 47.1, lon: 19.2, acc: 8}
const reply = (status: number, body: unknown = {}) =>
  Promise.resolve(new Response(JSON.stringify(body), {status}))

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); vi.restoreAllMocks() })

describe('postPosition', () => {
  it('returns members on 200', async () => {
    const members = [{id: 'a', name: 'A', lat: 1, lon: 2, acc: 3, age: 4}]
    vi.stubGlobal('fetch', vi.fn(() => reply(200, {members})))
    expect(await postPosition('g'.repeat(22), me)).toEqual(members)
  })
  it.each([[404, 'ended'], [429, 'busy'], [409, 'full'], [503, 'full'], [500, 'offline']])(
    'maps %i to %s', async (status, out) => {
      vi.stubGlobal('fetch', vi.fn(() => reply(status)))
      expect(await postPosition('g', me)).toBe(out)
    })
  it('maps 400 to offline and warns once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.stubGlobal('fetch', vi.fn(() => reply(400)))
    expect(await postPosition('g', me)).toBe('offline')
    expect(await postPosition('g', me)).toBe('offline')
    expect(warn).toHaveBeenCalledTimes(1)
  })
  it('maps a network error to offline', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('x'))))
    expect(await postPosition('g', me)).toBe('offline')
  })
  it('maps a malformed 200 body to offline', async () => {
    vi.stubGlobal('fetch', vi.fn(() => reply(200, {nope: 1})))
    expect(await postPosition('g', me)).toBe('offline')
  })
  it('times out after 8 s', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', vi.fn((_u: string, init: RequestInit) => new Promise((_res, rej) => {
      init.signal!.addEventListener('abort', () => rej(new DOMException('a', 'AbortError')))
    })))
    const p = postPosition('g', me)
    await vi.advanceTimersByTimeAsync(8001)
    expect(await p).toBe('offline')
  })
})

describe('createGroup / leaveGroup', () => {
  it('returns the new group id', async () => {
    vi.stubGlobal('fetch', vi.fn(() => reply(201, {group: 'x'.repeat(22)})))
    expect(await createGroup()).toBe('x'.repeat(22))
  })
  it('maps failures', async () => {
    vi.stubGlobal('fetch', vi.fn(() => reply(429)))
    expect(await createGroup()).toBe('busy')
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('x'))))
    expect(await createGroup()).toBe('offline')
  })
  it('leave never throws', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('x'))))
    await expect(leaveGroup('g', 'm')).resolves.toBeUndefined()
  })
})

describe('newId / LIVE_URL', () => {
  it('is 22 url-safe characters and unique', () => {
    const a = newId(), b = newId()
    expect(a).toMatch(/^[A-Za-z0-9_-]{22}$/)
    expect(a).not.toBe(b)
  })
  it('has no trailing slash', () => { expect(LIVE_URL).not.toMatch(/\/$/) })
})
