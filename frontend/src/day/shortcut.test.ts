import {describe, expect, it} from 'vitest'
import {shortcutUrl, showsShortcut} from './shortcut'

const URL_OK = 'https://www.icloud.com/shortcuts/0123456789abcdef0123456789abcdef'

describe('shortcutUrl', () => {
  it('takes Apple\'s own address and no other: people paste their key into what opens there', () => {
    expect(shortcutUrl(URL_OK)).toBe(URL_OK)
    expect(shortcutUrl(` ${URL_OK}\n`)).toBe(URL_OK)
    for (const bad of ['', 'http://www.icloud.com/shortcuts/0123456789abcdef0123456789abcdef', 'https://www.icloud.com.evil.example/shortcuts/0123456789abcdef0123456789abcdef',
      'https://evil.example/?https://www.icloud.com/shortcuts/0123456789abcdef0123456789abcdef', 'javascript:alert(1)', `${URL_OK}/../../x`]) expect(shortcutUrl(bad)).toBe('')
  })
})

describe('showsShortcut', () => {
  const key = {made: '2026-12-26', used: null, days: 0}
  it('on an iPhone once the shortcut exists', () => {
    expect(showsShortcut({ios: true, owner: false, url: URL_OK, key: null})).toBe(true)
    expect(showsShortcut({ios: true, owner: false, url: '', key: null})).toBe(false)
    expect(showsShortcut({ios: false, owner: false, url: URL_OK, key: null})).toBe(false)
  })
  it('anywhere while there is a key to switch off, and to an owner', () => {
    expect(showsShortcut({ios: false, owner: false, url: '', key})).toBe(true)
    expect(showsShortcut({ios: false, owner: true, url: '', key: null})).toBe(true)
  })
})
