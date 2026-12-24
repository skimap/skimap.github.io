import {describe, expect, it} from 'vitest'
import {STRINGS} from '../i18n'
import {GPX_APPS} from './gpxApps'

describe('GPX_APPS', () => {
  it('names each app once', () => {
    expect(GPX_APPS.length).toBeGreaterThan(0)
    expect(new Set(GPX_APPS.map(a => a.name)).size).toBe(GPX_APPS.length)
  })
  it.each(GPX_APPS)('$name has its maker\'s help page and steps in both languages', ({steps, help}) => {
    expect(new URL(help).protocol).toBe('https:')
    expect(STRINGS.hu[steps]).toBeTruthy()
    expect(STRINGS.en[steps]).toBeTruthy()
    expect(STRINGS.hu[steps]).not.toBe(STRINGS.en[steps])
  })
})
