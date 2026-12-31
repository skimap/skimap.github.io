import {afterEach, describe, expect, it, vi} from 'vitest'
import {clearShared, parseShared, shareLink, shareText, sharedUrl} from './share'
import type {SharedLink} from './share'

const BASE = 'https://siterkep.hu/'
const search = (url: string) => new URL(url).search

describe('share links', () => {
  it('round-trips a pin with label and time', () => {
    const link: SharedLink = {kind: 'pin', at: [47.12345, 12.54321], label: 'Meet here', time: '14:30'}
    const url = sharedUrl(BASE, link, '#14/47.1/12.5')
    expect(url.endsWith('#14/47.1/12.5')).toBe(true)
    expect(url.indexOf('?')).toBeLessThan(url.indexOf('#'))
    expect(parseShared(search(url))).toEqual(link)
  })

  it('round-trips a route for every grade, with and without lifts', () => {
    for (const mode of ['fastest', 'blue', 'red'] as const) {
      for (const noLifts of [false, true]) {
        const link: SharedLink = {kind: 'route', from: [47.1, 12.1], to: [47.2, 12.2], mode, noLifts}
        const url = sharedUrl(BASE, link, '')
        expect(url).toContain(`mode=${mode}`)
        expect(url.includes('nolifts=1')).toBe(noLifts)
        expect(parseShared(search(url))).toEqual(link)
      }
    }
  })

  it('round-trips the stops and the avoided places of a route', () => {
    const link: SharedLink = {kind: 'route', from: [47.1, 12.1], to: [47.2, 12.2], mode: 'red', noLifts: false, stops: [[47.12, 12.13], [47.14, 12.15]],
      avoided: [{at: [47.16, 12.17], kind: 'slope'}, {at: [47.18, 12.19], kind: 'lift'}, {at: [47.11, 12.11], kind: 'run'}]}
    expect(parseShared(search(sharedUrl(BASE, link, '')))).toEqual(link)
  })

  it('leaves out a broken stop or avoided place, and more than five', () => {
    const base = '?from=47.1,12.1&to=47.2,12.2&mode=fastest'
    const plain = {kind: 'route', from: [47.1, 12.1], to: [47.2, 12.2], mode: 'fastest', noLifts: false}
    expect(parseShared(`${base}&via=47.12,12.13;x;999,1&avoid=47.1,12.1;47.1,12.1,q;47.3,12.3,l`))
      .toEqual({...plain, stops: [[47.12, 12.13]], avoided: [{at: [47.3, 12.3], kind: 'lift'}]})
    expect(parseShared(`${base}&via=&avoid=nonsense`)).toEqual(plain)
    expect((parseShared(`${base}&via=${Array(9).fill('47.1,12.1').join(';')}`) as {stops: unknown[]}).stops).toHaveLength(5)
  })

  it('round-trips the breaks at the stops, and writes none when there are none', () => {
    const link: SharedLink = {kind: 'route', from: [47.1, 12.1], to: [47.2, 12.2], mode: 'red', noLifts: false, stops: [[47.12, 12.13], [47.14, 12.15]]}
    const url = sharedUrl(BASE, {...link, pauses: [0, 45]}, '')
    expect(new URL(url).searchParams.get('break')).toBe('0;45')
    expect(parseShared(search(url))).toEqual({...link, pauses: [0, 45]})
    expect(sharedUrl(BASE, {...link, pauses: [0, 0]}, '')).toBe(sharedUrl(BASE, link, ''))
  })

  it('keeps each break with its stop when another stop is broken, and takes only the breaks one can choose', () => {
    const base = '?from=47.1,12.1&to=47.2,12.2&mode=fastest&via=47.12,12.13;x;47.14,12.15'
    expect(parseShared(`${base}&break=15;30;90`)).toMatchObject({stops: [[47.12, 12.13], [47.14, 12.15]], pauses: [15, 90]})
    expect(parseShared(`${base}&break=17;0;lunch`)).not.toHaveProperty('pauses')
    expect(parseShared(`${base}&break=60`)).toMatchObject({pauses: [60, 0]})
    expect(parseShared('?from=47.1,12.1&to=47.2,12.2&mode=fastest&break=60')).not.toHaveProperty('pauses')
  })

  it('reads an old mode=nolifts link as fastest without lifts', () => {
    expect(parseShared('?from=47.1,12.1&to=47.2,12.2&mode=nolifts'))
      .toEqual({kind: 'route', from: [47.1, 12.1], to: [47.2, 12.2], mode: 'fastest', noLifts: true})
  })

  it('writes coordinates with 5 decimals', () => {
    const url = sharedUrl(BASE, {kind: 'pin', at: [47.123456789, 12.5], label: null, time: null}, '')
    expect(url).toContain('pin=47.12346%2C12.50000')
  })

  it('rejects invalid coordinates', () => {
    expect(parseShared('?pin=999,abc')).toBeNull()
    expect(parseShared('?pin=91,10')).toBeNull()
    expect(parseShared('?pin=10,181')).toBeNull()
    expect(parseShared('?pin=10')).toBeNull()
    expect(parseShared('?from=47,12&to=abc,1&mode=fastest')).toBeNull()
  })

  it('keeps the pin but drops a bad time', () => {
    expect(parseShared('?pin=47.2,12.6&at=25:99')).toEqual({kind: 'pin', at: [47.2, 12.6], label: null, time: null})
    expect(parseShared('?pin=47.2,12.6&at=12:60')).toMatchObject({time: null})
    expect(parseShared('?pin=47.2,12.6&at=09:05')).toMatchObject({time: '09:05'})
  })

  it('truncates the label to 60 characters and treats empty as null', () => {
    const p = parseShared('?pin=47.2,12.6&label=' + 'x'.repeat(5000)) as {label: string}
    expect(p.label).toHaveLength(60)
    expect(parseShared('?pin=47.2,12.6&label=')).toMatchObject({label: null})
  })

  it('returns a label with markup verbatim as text', () => {
    const p = parseShared('?pin=47.2,12.6&label=' + encodeURIComponent('<script>alert(1)</script>'))
    expect(p).toMatchObject({label: '<script>alert(1)</script>'})
  })

  it('rejects an unknown mode and ignores unknown parameters', () => {
    expect(parseShared('?from=47,12&to=47.1,12.1&mode=xyz')).toBeNull()
    expect(parseShared('?foo=1&pin=47.2,12.6&bar=2')).toMatchObject({kind: 'pin'})
    expect(parseShared('')).toBeNull()
  })

  it('prefers the pin when both are present', () => {
    expect(parseShared('?pin=47.2,12.6&from=47,12&to=47.1,12.1&mode=red')).toMatchObject({kind: 'pin'})
  })
})

describe('shareText', () => {
  const T: Record<string, string> = {
    'share.pinDefault': "I'll be here",
    'share.pinAt': '{label} at {time}',
    'share.route': 'My route on siterkep.hu',
  }
  const t = (k: string) => T[k]
  it('builds pin and route texts', () => {
    expect(shareText({kind: 'pin', at: [1, 1], label: 'Meet here', time: '14:30'}, t)).toBe('Meet here at 14:30 — siterkep.hu')
    expect(shareText({kind: 'pin', at: [1, 1], label: null, time: null}, t)).toBe("I'll be here — siterkep.hu")
    expect(shareText({kind: 'pin', at: [1, 1], label: 'Lunch', time: null}, t)).toBe('Lunch — siterkep.hu')
    expect(shareText({kind: 'route', from: [1, 1], to: [2, 2], mode: 'fastest', noLifts: false}, t)).toBe('My route on siterkep.hu')
  })
})

describe('shareLink', () => {
  afterEach(() => vi.unstubAllGlobals())
  const stub = (nav: object) => vi.stubGlobal('navigator', nav)

  it('uses navigator.share when present', async () => {
    const share = vi.fn().mockResolvedValue(undefined)
    const writeText = vi.fn()
    stub({share, clipboard: {writeText}})
    expect(await shareLink('u', 'txt')).toBe('shared')
    expect(share).toHaveBeenCalledWith({url: 'u', text: 'txt'})
    expect(writeText).not.toHaveBeenCalled()
  })

  it('falls back to the clipboard without share or when share fails', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    stub({clipboard: {writeText}})
    expect(await shareLink('u', 't')).toBe('copied')
    stub({share: vi.fn().mockRejectedValue(new Error('boom')), clipboard: {writeText}})
    expect(await shareLink('u2', 't')).toBe('copied')
    expect(writeText).toHaveBeenLastCalledWith('u2')
  })

  it('reports failed when both throw', async () => {
    stub({share: vi.fn().mockRejectedValue(new Error('x')), clipboard: {writeText: vi.fn().mockRejectedValue(new Error('y'))}})
    expect(await shareLink('u', 't')).toBe('failed')
  })

  it('returns failed without copying on AbortError', async () => {
    const writeText = vi.fn()
    stub({share: vi.fn().mockRejectedValue(new DOMException('closed', 'AbortError')), clipboard: {writeText}})
    expect(await shareLink('u', 't')).toBe('failed')
    expect(writeText).not.toHaveBeenCalled()
  })
})

describe('clearShared', () => {
  it('removes the query and keeps the hash', () => {
    const replaceState = vi.fn()
    vi.stubGlobal('location', {pathname: '/x', search: '?pin=1,2', hash: '#14/1/2'})
    vi.stubGlobal('history', {replaceState, state: null})
    clearShared()
    expect(replaceState).toHaveBeenCalledWith(null, '', '/x#14/1/2')
    vi.unstubAllGlobals()
  })
})

describe('a route that prefers sunny slopes', () => {
  const link: SharedLink = {kind: 'route', from: [47.1, 12.1], to: [47.2, 12.2], mode: 'red', noLifts: false, sunny: true}
  it('travels as sun=1', () => {
    const url = sharedUrl('https://x/', link, '')
    expect(url).toContain('sun=1')
    expect(parseShared(new URL(url).search)).toEqual(link)
  })
  it('is not in a link without it', () => {
    const {sunny: _, ...plain} = link
    const url = sharedUrl('https://x/', plain, '')
    expect(url).not.toContain('sun')
    expect(parseShared(new URL(url).search)).toStrictEqual(plain)
  })
})
