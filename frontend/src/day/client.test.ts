import {afterEach, describe, expect, it, vi} from 'vitest'

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.useRealTimers(); vi.resetModules() })

async function load(url = 'https://day.example///') {
  vi.stubEnv('VITE_DAY_URL', url)
  vi.resetModules()
  return import('./client')
}
const reply = (status: number, body?: unknown, headers: Record<string, string> = {}) =>
  new Response(body === undefined ? null : JSON.stringify(body), {status, headers})
const stub = (fn: (url: string, init: RequestInit) => Promise<Response>) => {
  const f = vi.fn(fn)
  vi.stubGlobal('fetch', f)
  return f
}

describe('dayEnabled', () => {
  it('is off when the address is empty and strips trailing slashes otherwise', async () => {
    expect((await load('')).dayEnabled()).toBe(false)
    const c = await load()
    expect(c.dayEnabled()).toBe(true)
    expect(c.DAY_URL).toBe('https://day.example')
  })
})

describe('the address with its /day suffix', () => {
  // The repository variable DAY_URL is "https://live.siterkep.hu/day" (tools/fetch_day.py adds /export to it), and the same
  // value is the build's VITE_DAY_URL: the calls must not become /day/day/...
  it('asks /day/hidden, not /day/day/hidden', async () => {
    const c = await load('https://live.siterkep.hu/day/')
    expect(c.DAY_URL).toBe('https://live.siterkep.hu')
    const f = stub(async () => reply(200, {files: []}))
    await c.hiddenFiles()
    expect(f.mock.calls[0][0]).toBe('https://live.siterkep.hu/day/hidden?v=2')
  })
  it('keeps an address that has no suffix, and a host that merely ends in day', async () => {
    expect((await load('https://day.example')).DAY_URL).toBe('https://day.example')
    expect((await load('https://sunday')).DAY_URL).toBe('https://sunday')
  })
})

describe('dayRequest', () => {
  it('returns the json of a 200', async () => {
    const c = await load()
    const f = stub(async () => reply(200, {files: ['a']}))
    expect(await c.dayRequest('/day/hidden')).toEqual({ok: true, data: {files: ['a']}})
    expect(f.mock.calls[0][0]).toBe('https://day.example/day/hidden')
  })
  it('maps 204 to ok without a body', async () => {
    const c = await load()
    stub(async () => reply(204))
    expect(await c.dayRequest('/day/logout', {method: 'POST'}, 't')).toEqual({ok: true, data: undefined})
  })
  it('sends the token as a bearer header', async () => {
    const c = await load()
    const f = stub(async () => reply(204))
    await c.dayRequest('/x', {}, 'tok')
    expect(new Headers(f.mock.calls[0][1].headers).get('Authorization')).toBe('Bearer tok')
  })
  it('carries the status and the error code of a failure', async () => {
    const c = await load()
    stub(async () => reply(422, {error: 'no_skiing'}))
    expect(await c.dayRequest('/x')).toEqual({ok: false, status: 422, code: 'no_skiing'})
    stub(async () => reply(429, {error: 'limit'}, {'Retry-After': '60'}))
    expect(await c.dayRequest('/x')).toEqual({ok: false, status: 429, code: 'limit'})
    stub(async () => reply(502))
    expect(await c.dayRequest('/x')).toEqual({ok: false, status: 502, code: undefined})
  })
  it('is offline when fetch fails, and never throws', async () => {
    const c = await load()
    stub(async () => { throw new TypeError('network') })
    expect(await c.dayRequest('/x')).toEqual({ok: false, status: 'offline'})
  })
  it('is offline when the body of a 200 is not json', async () => {
    const c = await load()
    stub(async () => new Response('<html>', {status: 200}))
    expect(await c.dayRequest('/x')).toEqual({ok: false, status: 'offline'})
  })
  it('gives up after 8 seconds', async () => {
    vi.useFakeTimers()
    const c = await load()
    stub((_u, init) => new Promise((_res, rej) => init.signal!.addEventListener('abort', () => rej(new DOMException('x', 'AbortError')))))
    const p = c.dayRequest('/x')
    await vi.advanceTimersByTimeAsync(8000)
    expect(await p).toEqual({ok: false, status: 'offline'})
  })
})

describe('timeouts', () => {
  const hang = (init: RequestInit) => new Promise<Response>((_res, rej) =>
    init.signal!.addEventListener('abort', () => rej(new DOMException('x', 'AbortError'))))
  it('lets an upload run for 90 s while a small call still gives up at 8 s', async () => {
    vi.useFakeTimers()
    const c = await load()
    const signals: AbortSignal[] = []
    stub((_u, init) => { signals.push(init.signal!); return hang(init) })
    const up = c.upload(new Blob(['<gpx/>']), 't')
    const small = c.myUploads('t')
    await vi.advanceTimersByTimeAsync(8000)
    expect(signals[0].aborted).toBe(false)
    expect(signals[1].aborted).toBe(true)
    expect(await small).toEqual({ok: false, status: 'offline'})
    await vi.advanceTimersByTimeAsync(81999)
    expect(signals[0].aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(await up).toEqual({ok: false, status: 'offline'})
  })
})

describe('the calls', () => {
  it('sends a track decision with the name in the body', async () => {
    const c = await load()
    const f = stub(async () => reply(204))
    await c.adminTrack('Mátra 5', 'hide', 't')
    expect(f.mock.calls[0][0]).toBe('https://day.example/day/admin/track')
    expect(f.mock.calls[0][1].method).toBe('POST')
    expect(JSON.parse(f.mock.calls[0][1].body as string)).toEqual({target: 'Mátra 5', action: 'hide'})
  })
  it('upload sends the date of the ski day in the address', async () => {
    const c = await load()
    const f = stub(async () => reply(201, {id: 'abc', parts: 2, season: '2024-25'}))
    await c.upload(new Blob(['<gpx/>']), 't', '2025-02-14')
    expect(f.mock.calls[0][0]).toBe('https://day.example/day/uploads?date=2025-02-14')
  })
  it('upload sends the raw gpx', async () => {
    const c = await load()
    const f = stub(async () => reply(201, {id: 'abc', parts: 2, season: '2025-26'}))
    const file = new Blob(['<gpx/>'])
    expect(await c.upload(file, 't')).toEqual({ok: true, data: {id: 'abc', parts: 2, season: '2025-26'}})
    const [url, init] = f.mock.calls[0]
    expect(url).toBe('https://day.example/day/uploads')
    expect(init.method).toBe('POST')
    expect(init.body).toBe(file)
    expect(new Headers(init.headers).get('Content-Type')).toBe('application/gpx+xml')
  })
  it('routes the rest', async () => {
    const c = await load()
    const f = stub(async () => reply(204))
    await c.myUploads('t')
    await c.deleteUpload('a b', 't')
    await c.uploadTrack('abc-1', 't')
    await c.report('descent', 'abc-1', 'gps_error', 't')
    await c.hiddenFiles()
    await c.admin('t')
    await c.adminAction('abc', 'restore', 't')
    await c.logout('t')
    await c.deleteAccount('t')
    const seen = f.mock.calls.map(([u, i]) => `${i.method ?? 'GET'} ${u.replace('https://day.example', '')}`)
    expect(seen).toEqual(['GET /day/uploads', 'DELETE /day/uploads/a%20b', 'GET /day/uploads/abc-1', 'POST /day/reports', 'GET /day/hidden?v=2',
      'GET /day/admin', 'POST /day/admin/abc', 'POST /day/logout', 'DELETE /day/account'])
    expect(JSON.parse(f.mock.calls[3][1].body as string)).toEqual({kind: 'descent', target: 'abc-1', reason: 'gps_error'})
    expect(JSON.parse(f.mock.calls[6][1].body as string)).toEqual({action: 'restore'})
    expect(new Headers(f.mock.calls[3][1].headers).get('Content-Type')).toBe('application/json')
    expect(new Headers(f.mock.calls[4][1].headers).has('Authorization')).toBe(false)
  })
})

describe('owner tools', () => {
  it('routes the build and push calls with the right method and body', async () => {
    const c = await load()
    const f = stub(async () => reply(200, {}))
    await c.buildState('t')
    await c.startBuild('t')
    await c.pushKey('t')
    await c.addPush('https://push.example/abc', 't')
    await c.removePush('https://push.example/abc', 't')
    const seen = f.mock.calls.map(([u, i]) => `${i.method ?? 'GET'} ${u.replace('https://day.example', '')}`)
    expect(seen).toEqual(['GET /day/admin/build', 'POST /day/admin/build', 'GET /day/push/key', 'POST /day/push', 'DELETE /day/push'])
    expect(JSON.parse(f.mock.calls[3][1].body as string)).toEqual({endpoint: 'https://push.example/abc'})
    expect(JSON.parse(f.mock.calls[4][1].body as string)).toEqual({endpoint: 'https://push.example/abc'})
    expect(new Headers(f.mock.calls[0][1].headers).get('Authorization')).toBe('Bearer t')
  })
})

describe('the priority list', () => {
  it('reads and writes the whole list with the bearer token', async () => {
    const c = await load()
    const f = stub(async (_u, init) => init.method === 'POST' ? reply(204) : reply(200, {areas: ['a', 'b']}))
    expect(await c.getPriority('tok')).toEqual({ok: true, data: {areas: ['a', 'b']}})
    expect(await c.setPriority(['b', 'a'], 'tok')).toEqual({ok: true, data: undefined})
    const seen = f.mock.calls.map(([u, i]) => `${i.method ?? 'GET'} ${u.replace('https://day.example', '')}`)
    expect(seen).toEqual(['GET /day/admin/priority', 'POST /day/admin/priority'])
    expect(JSON.parse(f.mock.calls[1][1].body as string)).toEqual({areas: ['b', 'a']})
    for (const call of f.mock.calls) expect(new Headers(call[1].headers).get('Authorization')).toBe('Bearer tok')
  })
  it('carries the error code of a refused list', async () => {
    const c = await load()
    stub(async () => reply(400, {error: 'bad_priority'}))
    expect(await c.setPriority(['x'], 't')).toEqual({ok: false, status: 400, code: 'bad_priority'})
  })
})

describe('hideUpload', () => {
  it('posts {hidden} to the upload with the bearer token', async () => {
    const calls: [string, RequestInit][] = []
    stub(async (u, init) => { calls.push([u, init]); return reply(200, {ok: true}) })
    const {hideUpload} = await load()
    const r = await hideUpload('tok', 'a/b', true)
    expect(r.ok).toBe(true)
    expect(calls[0][0]).toBe('https://day.example/day/uploads/a%2Fb/hide')
    expect(calls[0][1].method).toBe('POST')
    expect(calls[0][1].body).toBe('{"hidden":true}')
    expect(new Headers(calls[0][1].headers).get('Authorization')).toBe('Bearer tok')
  })
})
