import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {fileKey, rememberSent, wasSent} from './sentMemory'

const store = new Map<string, string>()
beforeEach(() => {
  store.clear()
  vi.stubGlobal('localStorage', {getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v) }, removeItem: (k: string) => { store.delete(k) }})
})
afterEach(() => vi.unstubAllGlobals())
const f = (name: string, size = 1, lastModified = 5) => new File(['x'.repeat(size)], name, {lastModified})

describe('sentMemory', () => {
  it('keys a file by name, size and last-modified', () => {
    expect(fileKey(f('a.gpx', 3, 7))).toBe('a.gpx|3|7')
  })
  it('remembers per account', () => {
    rememberSent('acc1', f('a.gpx'))
    expect(wasSent('acc1', f('a.gpx'))).toBe(true)
    expect(wasSent('acc2', f('a.gpx'))).toBe(false)
    expect(wasSent('acc1', f('a.gpx', 2))).toBe(false)
    expect(wasSent(null, f('a.gpx'))).toBe(false)
  })
  it('keeps only the last 500', () => {
    for (let i = 0; i < 505; i++) rememberSent('acc', f(`f${i}.gpx`))
    expect(wasSent('acc', f('f0.gpx'))).toBe(false)
    expect(wasSent('acc', f('f4.gpx'))).toBe(false)
    expect(wasSent('acc', f('f5.gpx'))).toBe(true)
    expect(wasSent('acc', f('f504.gpx'))).toBe(true)
  })
  it('survives broken storage', () => {
    store.set('skimap.day.sent.acc', 'not json')
    expect(wasSent('acc', f('a.gpx'))).toBe(false)
    vi.stubGlobal('localStorage', {getItem: () => { throw new Error('no') }, setItem: () => { throw new Error('no') }})
    expect(() => rememberSent('acc', f('a.gpx'))).not.toThrow()
    expect(wasSent('acc', f('a.gpx'))).toBe(false)
  })
})
