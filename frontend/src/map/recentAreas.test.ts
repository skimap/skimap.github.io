// @vitest-environment jsdom
import {afterEach, expect, it, vi} from 'vitest'
import {addRecent, readRecent, RECENT_KEY} from './recentAreas'

afterEach(() => { localStorage.clear(); vi.restoreAllMocks() })

it('keeps the last five, the latest first, each once', () => {
    for (const v of ['a', 'b', 'c', 'a', 'd', 'e', 'f']) addRecent(v)
    expect(readRecent()).toEqual(['f', 'e', 'd', 'a', 'c'])
})
it('is empty for a broken or foreign entry', () => {
    localStorage.setItem(RECENT_KEY, '{"a":1}')
    expect(readRecent()).toEqual([])
    localStorage.setItem(RECENT_KEY, '[1,"a"')
    expect(readRecent()).toEqual([])
    localStorage.setItem(RECENT_KEY, '[1,"a"]')
    expect(readRecent()).toEqual(['a'])
})
it('works without storage', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full') })
    expect(() => addRecent('a')).not.toThrow()
})
