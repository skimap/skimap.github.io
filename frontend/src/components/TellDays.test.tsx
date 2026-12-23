import {afterEach, describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {LangProvider} from '../i18n'
import {TellOfferView, TellSwitchView, type Tell} from './TellDays'

afterEach(() => vi.unstubAllGlobals())
const tell = (o: Partial<Tell> = {}): Tell => ({status: 'off', problem: null, busy: false, turned: false, turn: () => {}, ...o})
const wrap = (el: React.ReactElement, lang = 'en') => {
  vi.stubGlobal('navigator', {language: lang})
  return renderToStaticMarkup(<LangProvider>{el}</LangProvider>)
}
const offer = (o: Partial<Tell> = {}, lang = 'en') => wrap(<TellOfferView tell={tell(o)}/>, lang)

describe('the offer', () => {
  it('is a secondary button in both languages', () => {
    expect(offer()).toContain('Tell me when it is on the map')
    expect(offer({}, 'hu')).toContain('Szólj, ha a térképen van')
  })
  it('is not there when already on, unknown or impossible', () => {
    expect(offer({status: 'on'})).toBe('')
    expect(offer({status: 'hidden'})).toBe('')
  })
  it('says so once it has been turned on', () => {
    const h = offer({status: 'on', turned: true})
    expect(h).toContain('We will tell you when your ski day is on the map.')
    expect(h).not.toContain('<button')
  })
  it('tells an iPhone to add the site first, with no button', () => {
    const h = offer({status: 'install'})
    expect(h).toContain('add the site to the Home Screen first')
    expect(h).not.toContain('<button')
  })
  it('says why it did not turn on', () => {
    expect(offer({problem: 'denied'})).toContain('Notifications are off for this site.')
    expect(offer({problem: 'failed'})).toContain('Could not turn it on. Try again.')
  })
})

describe('the account switch', () => {
  const row = (o: Partial<Tell> = {}, lang = 'en') => wrap(<TellSwitchView tell={tell(o)}/>, lang)
  it('says a failed turn-off in both languages, and stays on', () => {
    const h = row({status: 'on', problem: 'stillOn'})
    expect(h).toContain('Could not turn it off. Try again.')
    expect(h).toContain('aria-checked="true"')
    expect(row({status: 'on', problem: 'stillOn'}, 'hu')).toContain('Most nem sikerült kikapcsolni.')
  })
  it('is checked when on', () => {
    expect(row({status: 'on'})).toContain('aria-checked="true"')
    expect(row()).toContain('aria-checked="false"')
    expect(row()).toContain('Notify me when a ski day of mine is on the map')
  })
  it('is disabled with the reason on an iPhone tab, and absent where push cannot work', () => {
    expect(row({status: 'install'})).toContain('disabled=""')
    expect(row({status: 'install'})).toContain('Home Screen')
    expect(row({status: 'hidden'})).toBe('')
  })
})
