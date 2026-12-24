import {afterEach, describe, expect, it, vi} from 'vitest'
import {markWelcomed, seenWelcome, shouldWelcome, WELCOMED_KEY} from './welcome'

const plain = {search: '', hash: ''}
afterEach(() => { vi.unstubAllGlobals() })

describe('shouldWelcome', () => {
  it('greets a first visit to the plain address', () => {
    expect(shouldWelcome(null, plain)).toBe(true)
  })
  it('greets somebody who came from a post: the marks other sites add to an address open nothing', () => {
    expect(shouldWelcome(null, {search: '?fbclid=IwAR0x', hash: ''})).toBe(true)
    expect(shouldWelcome(null, {search: '?utm_source=facebook', hash: ''})).toBe(true)
  })
  it('greets once', () => {
    expect(shouldWelcome('1', plain)).toBe(false)
  })
  it('never greets somebody who opened a link', () => {
    expect(shouldWelcome(null, {search: '?pin=47.2,12.69', hash: ''})).toBe(false)
    for (const search of ['?from=47.2,12.6&to=47.1,12.7', '?group=abc', '?day=u1', '?days=1', '?add=1', '?add=1&fbclid=x', '?review=1', '?terep=hochkar', '?fbclid=x&pin=47.2,12.69'])
      expect(shouldWelcome(null, {search, hash: ''}), search).toBe(false)
    expect(shouldWelcome(null, {search: '', hash: '#14/47.2/12.69'})).toBe(false)
  })
})

describe('the memory of the greeting', () => {
  it('is kept in the storage', () => {
    const kept = new Map<string, string>()
    vi.stubGlobal('localStorage', {getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v) }})
    expect(seenWelcome()).toBeNull()
    markWelcomed()
    expect(kept.get(WELCOMED_KEY)).toBe('1')
    expect(seenWelcome()).toBe('1')
  })
  it('does without a storage that refuses', () => {
    const refuse = () => { throw new Error('denied') }
    vi.stubGlobal('localStorage', {getItem: refuse, setItem: refuse})
    expect(markWelcomed).not.toThrow()
    expect(seenWelcome()).toBeNull()
  })
})
