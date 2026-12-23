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
})

/** A phone with its push subscription and a day server that keeps the uses, as day/server.py does. */
const phone = async (o: {uses?: string[]; subscribed?: boolean; fail?: string[]; key?: number; down?: 'offline' | 401 | 500
  /** the server before "your day is on the map": its push routes are the owners' only */ old?: 'visitor' | 'owner'} = {}) => {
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
    if (o.down === 'offline') throw new TypeError('offline')
    if (o.down) return new Response('{"error":"nope"}', {status: o.down})
    if (o.fail?.includes(call)) return new Response('{"error":"nope"}', {status: 500})
    if (o.old) {
      if (call.endsWith('/day/push/uses') || call.endsWith('/day/push/day')) return new Response('{"error":"not_found"}', {status: 404})
      if (o.old === 'visitor') return new Response('{"error":"forbidden"}', {status: 403})
    }
    if (call === 'POST /day/push/uses') return new Response(JSON.stringify({uses: [...uses]}))
    if (call === 'GET /day/push/key') return o.key ? new Response('{"error":"no_push"}', {status: o.key}) : new Response('{"key":"AAAA"}')
    const use = call.endsWith('/day/push/day') ? 'day' : 'owner'
    if (call.startsWith('DELETE')) uses.delete(use); else uses.add(use)
    return new Response(null, {status: 204})
  }))
  const ask = vi.fn(async () => { calls.push('ask'); return 'granted' })
  vi.stubGlobal('Notification', {requestPermission: ask})
  vi.stubGlobal('navigator', {userAgent: ANDROID, serviceWorker: {getRegistration: async () => ({pushManager: {
    getSubscription: async () => state.subscribed ? sub : null,
    subscribe: async () => { state.subscribed = true; return sub },
  }})}})
  vi.resetModules()
  return {calls, uses, state, store, ask, push: await import('./push')}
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
    expect(p.calls).toEqual(['GET /day/push/key', 'POST /day/push/uses', 'ask', 'GET /day/push/key', 'POST /day/push/day'])
  })
  it('asks for the permission first thing in the tap once the offer is shown', async () => {
    const p = await phone()
    expect(await p.push.dayPushState('t', {userAgent: ANDROID}, WIN)).toBe('off')
    p.calls.length = 0
    expect(await p.push.enablePush('t', 'day')).toBe('on')
    expect(p.calls).toEqual(['ask', 'GET /day/push/key', 'POST /day/push/day'])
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
    const turnedOn = await phone()
    await turnedOn.push.enablePush('t', 'owner')
    turnedOn.uses.clear() // the server lost it
    expect(await turnedOn.push.ownerPushOn('t')).toBe(true)
    await vi.waitFor(() => expect([...turnedOn.uses]).toEqual(['owner']))
    const dayOnly = await phone({uses: ['day']})
    expect(await dayOnly.push.ownerPushOn('t')).toBe(false)
    expect(dayOnly.calls).not.toContain('POST /day/push')
  })
  it('sign-out removes both uses and then ends the subscription, whoever is signed in', async () => {
    const p = await phone({uses: ['owner', 'day']})
    p.store.set('skimap.push.owner', '1')
    await p.push.pushOffOnSignOut('t')
    expect(p.calls).toEqual(['DELETE /day/push/day', 'DELETE /day/push', 'unsubscribe'])
    expect([...p.store]).toEqual([])
  })
  it.each(['offline', 401, 500] as const)('sign-out ends the subscription when the server answers %s', async down => {
    const p = await phone({uses: ['day'], down})
    await p.push.pushOffOnSignOut('t')
    expect(p.state.subscribed).toBe(false)
    expect(p.calls[p.calls.length - 1]).toBe('unsubscribe')
  })
  it('sign-out ignores the refusal of the team use to anyone else', async () => {
    const p = await phone({uses: ['day'], fail: ['DELETE /day/push']})
    await p.push.pushOffOnSignOut('t')
    expect(p.state.subscribed).toBe(false)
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

describe('a day server from before this app', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules() })
  const nav = {userAgent: ANDROID}

  it.each(['visitor', 'owner'] as const)('offers a %s nothing and asks no permission', async old => {
    const p = await phone({old})
    expect(await p.push.dayPushState('t', nav, WIN)).toBe('hidden')
    expect(await p.push.dayPushState('t', {userAgent: IPHONE, standalone: false}, {})).toBe('hidden')
    expect(await p.push.enablePush('t', 'day')).toBe('failed')
    expect(p.ask).not.toHaveBeenCalled()
    expect(p.state.subscribed).toBe(false)
  })
  it('leaves the owner switch working: on, off and on again', async () => {
    const p = await phone({old: 'owner', subscribed: true}) // turned on by the old app: nothing remembered
    expect(await p.push.dayPushState('t', nav, WIN)).toBe('hidden')
    expect(await p.push.ownerPushOn('t')).toBe(true)
    expect(await p.push.disablePush('t', 'owner')).toBe(true)
    expect(p.state.subscribed).toBe(false)
    expect(await p.push.ownerPushOn('t')).toBe(false)
    expect(await p.push.enablePush('t', 'owner')).toBe('on')
  })
})

describe('a server that does not answer', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules() })
  const nav = {userAgent: ANDROID}
  const USES = 'POST /day/push/uses'

  it('hides the day offer and switch, subscribed or not', async () => {
    for (const o of [{fail: [USES]}, {uses: ['day'], fail: [USES]}, {uses: ['day'], key: 500}, {down: 'offline' as const}])
      expect(await (await phone(o)).push.dayPushState('t', nav, WIN)).toBe('hidden')
  })
  it('does not call a switch off when it cannot know', async () => {
    const p = await phone({uses: ['day'], fail: [USES]})
    expect(await p.push.pushOn('t', 'day')).toBeNull()
    expect(await p.push.ownerPushOn('t')).toBeNull()
    p.store.set('skimap.push.owner', '1')
    expect(await p.push.ownerPushOn('t')).toBe(true)
  })
})
