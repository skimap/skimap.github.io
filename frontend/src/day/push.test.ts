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
