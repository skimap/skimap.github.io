import {afterEach, describe, expect, it, vi} from 'vitest'
import {pushSupport} from './push'

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36'

describe('pushSupport', () => {
  it('is unsupported without PushManager', () => {
    expect(pushSupport({userAgent: ANDROID}, {})).toBe('unsupported')
  })
  it('asks for the Home Screen app on an iPhone that is not standalone', () => {
    expect(pushSupport({userAgent: IPHONE, standalone: false}, {})).toBe('install')
    expect(pushSupport({userAgent: IPHONE, standalone: false}, {PushManager: class {}})).toBe('install')
  })
  it('is ok on an iPhone running as the Home Screen app', () => {
    expect(pushSupport({userAgent: IPHONE, standalone: true}, {PushManager: class {}, Notification: class {}})).toBe('ok')
  })
  it('is ok where the browser has push', () => {
    expect(pushSupport({userAgent: ANDROID, serviceWorker: {}}, {PushManager: class {}, Notification: class {}})).toBe('ok')
  })
})

describe('enablePush', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.resetModules() })
  it('returns denied when permission is refused, and sends nothing', async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    vi.stubGlobal('Notification', {requestPermission: async () => 'denied'})
    vi.stubGlobal('navigator', {userAgent: ANDROID, serviceWorker: {getRegistration: async () => undefined}})
    const {enablePush} = await import('./push')
    expect(await enablePush('t', 'owner')).toBe('denied')
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})

describe('resyncPush and the sign-out cleanup', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules() })
  const setup = async (sub: {endpoint: string; unsubscribe: () => Promise<boolean>} | null) => {
    vi.stubEnv('VITE_DAY_URL', 'https://day.example')
    const fetchSpy = vi.fn(async (_url?: unknown, _init?: RequestInit) => new Response(null, {status: 204}))
    vi.stubGlobal('fetch', fetchSpy)
    vi.stubGlobal('navigator', {userAgent: ANDROID, serviceWorker: {getRegistration: async () => ({pushManager: {getSubscription: async () => sub}})}})
    vi.resetModules()
    return {fetchSpy, push: await import('./push')}
  }
  it('resyncPush posts the endpoint of the phone\'s subscription again', async () => {
    const {fetchSpy, push} = await setup({endpoint: 'https://fcm.googleapis.com/x', unsubscribe: async () => true})
    await push.resyncPush('tok')
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('https://day.example/day/push')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body as string)).toEqual({endpoint: 'https://fcm.googleapis.com/x'})
  })
  it('resyncPush sends nothing without a subscription', async () => {
    const {fetchSpy, push} = await setup(null)
    await push.resyncPush('tok')
    expect(fetchSpy).not.toHaveBeenCalled()
  })
  it('pushOffOnSignOut drops an owner\'s subscription (server first, then the phone) and leaves others alone', async () => {
    const unsubscribe = vi.fn(async () => true)
    const {fetchSpy, push} = await setup({endpoint: 'https://fcm.googleapis.com/x', unsubscribe})
    const owner = await import('./owner')
    fetchSpy.mockImplementation(async (url: unknown, init?: RequestInit) =>
      String(url).endsWith('/day/admin')
        ? new Response(JSON.stringify({reported: [], recent: []}), {status: new Headers(init?.headers).get('Authorization') === 'Bearer owner-token' ? 200 : 403})
        : String(url).endsWith('/uses') ? new Response('{"uses":[]}') : new Response(null, {status: 204}))
    expect(await owner.checkOwner('plain-token')).toBe('not_owner')
    const pushCalls = () => fetchSpy.mock.calls.filter(c => String(c[0]).endsWith('/day/push')) as [string, RequestInit][]
    await push.pushOffOnSignOut('plain-token')
    expect(pushCalls()).toEqual([])
    expect(await owner.checkOwner('owner-token')).toBe('owner')  // the module keeps one answer: the latest token's
    await push.pushOffOnSignOut('owner-token')
    expect(pushCalls().map(c => c[1].method)).toEqual(['DELETE'])
    expect(unsubscribe).toHaveBeenCalledTimes(2)
  })
})

/** A phone with its push subscription and a day server that keeps the uses, as day/server.py does. */
const phone = async (o: {uses?: string[]; subscribed?: boolean; fail?: string[]; key?: number} = {}) => {
  vi.stubEnv('VITE_DAY_URL', 'https://day.example')
  const store = new Map<string, string>()
  vi.stubGlobal('localStorage', {getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v) }, removeItem: (k: string) => { store.delete(k) }})
  const uses = new Set(o.uses ?? [])
  const state = {subscribed: o.subscribed ?? (o.uses?.length ?? 0) > 0}
  const calls: string[] = []
  const sub = {endpoint: 'https://fcm.googleapis.com/x', unsubscribe: async () => { state.subscribed = false; calls.push('unsubscribe'); return true }}
  vi.stubGlobal('fetch', vi.fn(async (url: unknown, init?: RequestInit) => {
    const call = `${init?.method ?? 'GET'} ${String(url).replace('https://day.example', '')}`
    calls.push(call)
    if (o.fail?.includes(call)) return new Response('{"error":"nope"}', {status: 500})
    if (call === 'POST /day/push/uses') return new Response(JSON.stringify({uses: [...uses]}))
    if (call === 'GET /day/push/key') return o.key ? new Response('{"error":"no_push"}', {status: o.key}) : new Response('{"key":"AAAA"}')
    const use = call.endsWith('/day/push/day') ? 'day' : 'owner'
    if (call.startsWith('DELETE')) uses.delete(use); else uses.add(use)
    return new Response(null, {status: 204})
  }))
  vi.stubGlobal('Notification', {requestPermission: async () => 'granted'})
  vi.stubGlobal('navigator', {userAgent: ANDROID, serviceWorker: {getRegistration: async () => ({pushManager: {
    getSubscription: async () => state.subscribed ? sub : null,
    subscribe: async () => { state.subscribed = true; return sub },
  }})}})
  vi.resetModules()
  return {calls, uses, state, store, push: await import('./push')}
}
const WIN = {PushManager: class {}, Notification: class {}}

describe('two uses of one push address', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules() })

  it('each switch says on only for its own use', async () => {
    const p = await phone({uses: ['day']})
    expect(await p.push.pushOn('t', 'day')).toBe(true)
    expect(await p.push.pushOn('t', 'owner')).toBe(false)
  })
  it('turning one off keeps the subscription while the other is on', async () => {
    for (const [off, kept] of [['day', 'owner'], ['owner', 'day']] as const) {
      const p = await phone({uses: ['owner', 'day']})
      expect(await p.push.disablePush('t', off)).toBe(true)
      expect([...p.uses]).toEqual([kept])
      expect(p.state.subscribed).toBe(true)
    }
  })
  it('turning the last use off ends the browser subscription', async () => {
    const p = await phone({uses: ['day']})
    await p.push.disablePush('t', 'day')
    expect(p.calls).toEqual(['DELETE /day/push/day', 'POST /day/push/uses', 'unsubscribe'])
  })
  it('keeps the subscription when the server cannot say what else uses it', async () => {
    const p = await phone({uses: ['day'], fail: ['POST /day/push/uses']})
    await p.push.disablePush('t', 'day')
    expect(p.state.subscribed).toBe(true)
  })
  it('says the switch did not go off when the server could not be told', async () => {
    const p = await phone({uses: ['day'], fail: ['DELETE /day/push/day']})
    expect(await p.push.disablePush('t', 'day')).toBe(false)
    expect(p.state.subscribed).toBe(true)
  })
  it('turns the day use on through its own route', async () => {
    const p = await phone()
    expect(await p.push.enablePush('t', 'day')).toBe('on')
    expect(p.calls).toEqual(['GET /day/push/key', 'POST /day/push/day'])
  })
  it('a failed turn-on drops only a subscription it made itself', async () => {
    const fresh = await phone({fail: ['POST /day/push/day']})
    expect(await fresh.push.enablePush('t', 'day')).toBe('failed')
    expect(fresh.state.subscribed).toBe(false)
    const shared = await phone({uses: ['owner'], fail: ['POST /day/push/day']})
    expect(await shared.push.enablePush('t', 'day')).toBe('failed')
    expect(shared.state.subscribed).toBe(true)
  })
  it('keeps resending the owner use only on a phone that turned it on', async () => {
    const p = await phone({uses: ['owner']})
    expect(await p.push.pushOn('t', 'owner')).toBe(true)
    p.uses.clear() // the server lost it
    expect(await p.push.pushOn('t', 'owner')).toBe(true)
  })
  it('sign-out takes the day use off this phone before the subscription', async () => {
    const p = await phone({uses: ['day']})
    await p.push.pushOffOnSignOut('plain-token')
    expect(p.calls).toEqual(['DELETE /day/push/day', 'POST /day/push/uses', 'unsubscribe'])
  })
  it('sign-out keeps the subscription while the server still has another use for it', async () => {
    const p = await phone({uses: ['owner', 'day']})
    await p.push.pushOffOnSignOut('token-not-yet-known-as-owner')
    expect(p.state.subscribed).toBe(true)
  })
  it('sign-out without a subscription asks nothing', async () => {
    const p = await phone()
    await p.push.pushOffOnSignOut('t')
    expect(p.calls).toEqual([])
  })
})

describe('dayPushState', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules() })
  const nav = {userAgent: ANDROID}

  it('is on, off, install or hidden', async () => {
    expect(await (await phone({uses: ['day']})).push.dayPushState('t', nav, WIN)).toBe('on')
    expect(await (await phone({uses: ['owner']})).push.dayPushState('t', nav, WIN)).toBe('off')
    const p = await phone()
    expect(await p.push.dayPushState('t', {userAgent: IPHONE, standalone: false}, {})).toBe('install')
    expect(await p.push.dayPushState('t', nav, {})).toBe('hidden')
    expect(await (await phone({key: 503})).push.dayPushState('t', nav, WIN)).toBe('hidden')
  })
})

describe('every sign-out', () => {
  it('takes this device off the notifications before logging out, in the studio too', async () => {
    const {readProjectFile} = await import('../testSupport')
    expect(readProjectFile('src/studio/StudioApp.tsx')).toMatch(/await pushOffOnSignOut\(t0\)[^\n]*\n[^\n]*await logout\(t0\)/)
  })
})
