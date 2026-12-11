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
    expect(await enablePush('t')).toBe('denied')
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
        : new Response(null, {status: 204}))
    expect(await owner.checkOwner('plain-token')).toBe('not_owner')
    const pushCalls = () => fetchSpy.mock.calls.filter(c => String(c[0]).endsWith('/day/push')) as [string, RequestInit][]
    await push.pushOffOnSignOut('plain-token')
    expect(pushCalls()).toEqual([])
    expect(await owner.checkOwner('owner-token')).toBe('owner')  // the module keeps one answer: the latest token's
    await push.pushOffOnSignOut('owner-token')
    expect(pushCalls().map(c => c[1].method)).toEqual(['DELETE'])
    expect(unsubscribe).toHaveBeenCalledTimes(1)
  })
})
