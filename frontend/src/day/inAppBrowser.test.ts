import {describe, expect, it} from 'vitest'
import {inAppBrowser} from './inAppBrowser'

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)'
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; SM-S921B Build/AP3A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36'

describe('inAppBrowser', () => {
  it.each([
    ['Facebook on an iPhone', `${IPHONE} Mobile/22B83 [FBAN/FBIOS;FBAV/450.0.0.38.108]`, 'facebook'],
    ['Facebook on Android', `${ANDROID} [FB_IAB/FB4A;FBAV/450.0.0.42.110;]`, 'facebook'],
    ['Instagram', `${IPHONE} Mobile/22B83 Instagram 300.0.0.29.110 (iPhone15,2; iOS 18_1)`, 'instagram'],
    ['Safari', `${IPHONE} Version/18.1 Mobile/15E148 Safari/604.1`, null],
    ['Chrome', 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36', null],
    ['nothing', '', null],
  ])('%s', (_, agent, app) => {
    expect(inAppBrowser(agent)).toBe(app)
  })
})
