import {afterEach, describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {LangProvider} from '../i18n'
import type {Limits} from '../day/client'
import {fill, LimitsView} from './Limits'

afterEach(() => { vi.unstubAllGlobals() })
const resets = Date.UTC(2026, 11, 28) / 1000
const person: Limits = {
  resets, account: [{what: 'days', used: 34, max: 100}, {what: 'reports', used: 16, max: 20}, {what: 'names', used: 5, max: 5}],
  network: [{what: 'days', used: 41, max: 150}, {what: 'names', used: 0, max: 10}],
}
const html = (limits: Limits, lang = 'en') => {
  vi.stubGlobal('navigator', {language: lang})
  return renderToStaticMarkup(<LangProvider><LimitsView limits={limits}/></LangProvider>)
}

describe('how full a bar is', () => {
  it('turns orange at 80% and red at the limit', () => {
    expect([0, 79, 80, 99, 100, 130].map(n => fill(n, 100).state)).toEqual(['fine', 'fine', 'near', 'near', 'full', 'full'])
    expect(fill(4, 5).state).toBe('near')
    expect(fill(130, 100).percent).toBe(100)
  })
})

describe('the limits in Account', () => {
  it('shows a bar with its count for each limit, and when they start again', () => {
    const h = html(person)
    for (const x of ['Your account', '34 of 100', '16 of 20', '5 of 5', 'This network today', '41 of 150', '0 of 10', 'same Wi-Fi']) expect(h).toContain(x)
    expect(h.match(/role="progressbar"/g)).toHaveLength(5)
    expect(h.match(/data-state="(\w+)"/g)).toEqual(['fine', 'near', 'full', 'fine', 'fine'].map(s => `data-state="${s}"`))
    const time = new Date(resets * 1000).toLocaleTimeString('en-GB', {hour: '2-digit', minute: '2-digit'})
    expect(h).toContain(`Resets at ${time}`)
    expect(html(person, 'hu')).toContain('Ez a hálózat ma')
  })
  it('says "No limit" without a bar where nothing stops staff', () => {
    const h = html({resets, account: [{what: 'days', used: 3, max: null}, {what: 'shortcut', used: 3, max: 100}, {what: 'names', used: 0, max: null}],
      network: [{what: 'shortcut', used: 3, max: 150}]})
    expect(h.match(/No limit/g)).toHaveLength(2)
    expect(h.match(/role="progressbar"/g)).toHaveLength(2)
    expect(h).toContain('With the iPhone shortcut')
  })
  it('leaves out a limit it does not know', () => {
    expect(html({...person, network: [{what: 'new', used: 1, max: 2}]})).not.toContain('1 of 2')
  })
})
