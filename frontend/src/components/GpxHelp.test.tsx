import {afterEach, describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {GPX_APPS} from '../day/gpxApps'
import {LangProvider} from '../i18n'
import {GpxHelpRow} from './GpxHelp'

afterEach(() => vi.unstubAllGlobals())
const html = (open: boolean, lang = 'hu', menu: 'android' | 'ios' | null = null) => {
  vi.stubGlobal('navigator', {language: lang})
  return renderToStaticMarkup(<LangProvider><GpxHelpRow open={open} onOpen={() => {}} menu={menu}/></LangProvider>)
}

describe('GpxHelpRow', () => {
  it('closed: only the question', () => {
    const h = html(false)
    expect(h).toContain('Honnan lesz fájlom a síelésről?')
    expect(h).toContain('aria-expanded="false"')
    for (const a of GPX_APPS) expect(h).not.toContain(a.name)
  })
  it('open: first what the file must have, then every app with a link to its maker\'s page', () => {
    const h = html(true)
    expect(h).toContain('aria-expanded="true"')
    const need = h.indexOf('GPX- vagy FIT-fájl kell, amelyben az időpontok is benne vannak.')
    expect(need).toBeGreaterThan(0)
    for (const a of GPX_APPS) {
      expect(h.indexOf(a.name)).toBeGreaterThan(need)
      expect(h).toContain(`href="${a.help}"`)
    }
    expect(h).toMatch(/<a [^>]*target="_blank"[^>]*rel="noreferrer"|<a [^>]*rel="noreferrer"[^>]*target="_blank"/)
  })
  it('tells about the Share menu of the phone it is on', () => {
    expect(html(true, 'en', 'android')).toContain('From Android&#x27;s Share menu')
    expect(html(true, 'en', 'ios')).toContain('From the iPhone&#x27;s Share menu')
    expect(html(true, 'en')).not.toContain('Share menu')
  })
  it('speaks English', () => {
    const h = html(true, 'en')
    expect(h).toContain('Where do I get a file of my ski day?')
    expect(h).toContain('It has to be a GPX or FIT file with the times in it.')
  })
})
