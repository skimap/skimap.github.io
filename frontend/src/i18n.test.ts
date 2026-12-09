import {describe, expect, it} from 'vitest'
import {STRINGS} from './i18n'

const KEYS = ['here', 'send', 'label', 'set', 'routeMe', 'clear', 'setBy', 'banner', 'moved', 'everyone', 'there', 'away', 'chip', 'untitled'].map(k => `meet.${k}`)
const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',')

describe('meet strings', () => {
  it.each(KEYS)('%s exists in both languages with the same placeholders', k => {
    const hu = (STRINGS.hu as Record<string, string>)[k], en = (STRINGS.en as Record<string, string>)[k]
    expect(hu).toBeTruthy()
    expect(en).toBeTruthy()
    expect(holes(hu)).toBe(holes(en))
  })
  it('spot checks', () => {
    expect(STRINGS.en['meet.routeMe']).toBe('Route me there')
    expect(STRINGS.hu['meet.everyone']).toBe('Mindenki ott lesz kb. {min} perc múlva')
    expect(STRINGS.en['meet.chip']).toBe('Meet · {min} min')
    expect(STRINGS.hu['meet.setBy']).toBe('{name} állította be · {ago}')
  })
})
