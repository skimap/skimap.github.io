import {afterEach, describe, expect, it, vi} from 'vitest'
import {LIVE_URL, clearMeet, createGroup, leaveGroup, newId, parseMeet, postPosition, setMeet, type PostOk} from './client'

const me = {member: 'm'.repeat(22), name: 'Ági', lat: 47.1, lon: 19.2, acc: 8, eta: null as number | null}
const reply = (status: number, body: unknown = {}) =>
  Promise.resolve(new Response(JSON.stringify(body), {status}))

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); vi.restoreAllMocks() })

describe('postPosition', () => {
  it('returns members on 200', async () => {
    const members = [{id: 'a', name: 'A', lat: 1, lon: 2, acc: 3, age: 4, eta: null}]
    vi.stubGlobal('fetch', vi.fn(() => reply(200, {members: members.map(({eta: _e, ...m}) => m)})))
    expect(await postPosition('g'.repeat(22), me)).toEqual({members, meet: undefined})
  })
  it('reads eta and meet', async () => {
    const members = [{id: 'a', name: 'A', lat: 1, lon: 2, acc: 3, age: 4, eta: 360}]
    const meet = {lat: 47.2, lon: 12.7, label: 'Top', mode: 'blue', noLifts: true, by: 'a', age: 4}
    vi.stubGlobal('fetch', vi.fn(() => reply(200, {members, meet})))
    expect(await postPosition('g', me)).toEqual({members, meet})
  })
  it('meet null stays null, absent is undefined, malformed reads as null', async () => {
    vi.stubGlobal('fetch', vi.fn(() => reply(200, {members: [], meet: null})))
    expect(await postPosition('g', me)).toEqual({members: [], meet: null})
    vi.stubGlobal('fetch', vi.fn(() => reply(200, {members: []})))
    expect(await postPosition('g', me)).toEqual({members: [], meet: undefined})
    vi.stubGlobal('fetch', vi.fn(() => reply(200, {members: [], meet: {lat: 1, lon: 2, label: 'x', mode: 'green', noLifts: false, by: 'a', age: 0}})))
    expect(await postPosition('g', me)).toEqual({members: [], meet: null})
    expect(parseMeet(undefined)).toBeUndefined()
    expect(parseMeet('x')).toBeNull()
  })
  it('reads who takes which way, and leaves a malformed split out', async () => {
    const meet = {lat: 1, lon: 2, label: '', mode: 'red', noLifts: false, by: 'a', age: 0}
    const m = {id: 'a', name: 'A', lat: null, lon: null, acc: null, age: 1, eta: null}
    const read = async (body: object) => { vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body)))); return await postPosition('g', me) as PostOk }
    const r = await read({members: [{...m, way: 'hard', due: -3, there: false}, {...m, way: 'x', due: 1}], meet: {...meet, split: {id: 's', via: [[1, 2]]}}, split: true})
    expect(r.members).toEqual([{...m, way: 'hard', due: -3, there: false}, m])
    expect([r.split, r.meet?.split]).toEqual([true, {id: 's', via: [[1, 2]]}])
    for (const split of [{id: 1, via: [[1, 2]]}, {id: 's', via: []}, {id: 's', via: [[1]]}, 'x', null]) expect((await read({members: [], meet: {...meet, split}})).meet).toEqual(meet)
  })

  it('sends eta in the post body', async () => {
    const f = vi.fn((_u: string, _i: RequestInit) => reply(200, {members: []}))
    vi.stubGlobal('fetch', f)
    await postPosition('g', {...me, eta: 360})
    expect(JSON.parse(f.mock.calls[0][1].body as string).eta).toBe(360)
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

describe('setMeet / clearMeet', () => {
  const input = {lat: 47.2, lon: 12.7, label: 'Top', mode: 'blue' as const, noLifts: true}
  const meet = {...input, by: 'a', age: 0}
  it('PUTs the meet and returns the reply', async () => {
    const f = vi.fn((_u: string, _i: RequestInit) => reply(200, {members: [], meet}))
    vi.stubGlobal('fetch', f)
    expect(await setMeet('gg', 'mm', input)).toEqual({members: [], meet})
    expect(f.mock.calls[0][0]).toMatch(/\/g\/gg\/meet$/)
    expect(f.mock.calls[0][1].method).toBe('PUT')
    expect(JSON.parse(f.mock.calls[0][1].body as string)).toEqual({member: 'mm', ...input})
  })
  it.each([[403, 'not-member'], [429, 'busy'], [404, 'offline'], [500, 'offline']])('setMeet maps %i to %s', async (status, out) => {
    vi.stubGlobal('fetch', vi.fn(() => reply(status)))
    expect(await setMeet('g', 'm', input)).toBe(out)
  })
  it('setMeet maps a network error or a body without members to offline', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('x'))))
    expect(await setMeet('g', 'm', input)).toBe('offline')
    vi.stubGlobal('fetch', vi.fn(() => reply(200, {})))
    expect(await setMeet('g', 'm', input)).toBe('offline')
  })
  it('clearMeet DELETEs with the member in the query', async () => {
    const f = vi.fn((_u: string, _i: RequestInit) => Promise.resolve(new Response(null, {status: 204})))
    vi.stubGlobal('fetch', f)
    expect(await clearMeet('gg', 'mm')).toBe('ok')
    expect(f.mock.calls[0][0]).toMatch(/\/g\/gg\/meet\?member=mm$/)
    expect(f.mock.calls[0][1].method).toBe('DELETE')
  })
  it.each([[403, 'not-member'], [404, 'offline']])('clearMeet maps %i to %s', async (status, out) => {
    vi.stubGlobal('fetch', vi.fn(() => reply(status)))
    expect(await clearMeet('g', 'm')).toBe(out)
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
