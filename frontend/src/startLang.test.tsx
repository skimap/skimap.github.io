import {renderToStaticMarkup} from 'react-dom/server'
import {afterEach, expect, it, vi} from 'vitest'
import {LangProvider, useLang} from './i18n'

const Shown = () => <>{useLang().lang}</>
/** The language the app opens in, on a phone set to `phone`, after the person picked `picked` in the menu. */
const opensIn = (phone: string | undefined, picked: string | null = null) => {
  vi.stubGlobal('navigator', {language: phone})
  vi.stubGlobal('localStorage', {getItem: (k: string) => k === 'skimap.lang' ? picked : null})
  return renderToStaticMarkup(<LangProvider><Shown/></LangProvider>)
}
afterEach(() => { vi.unstubAllGlobals() })

it.each(['en', 'en-US', 'en-GB', 'EN-us'])('opens in English on a phone set to %s', phone => {
  expect(opensIn(phone)).toBe('en')
})
it.each(['hu', 'hu-HU', 'de-AT', 'sk', 'it-IT', '', undefined])('opens in Hungarian on a phone set to %s', phone => {
  expect(opensIn(phone)).toBe('hu')
})
it('keeps the language the person picked, whatever the phone is set to', () => {
  expect(opensIn('en-US', 'hu')).toBe('hu')
  expect(opensIn('hu-HU', 'en')).toBe('en')
  expect(opensIn('de-AT', 'en')).toBe('en')
})
